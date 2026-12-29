// Read the tag names and rational strings produced by prepareSite.py and exifread.
// Keep the original records untouched for downloads and deep links.
function number(raw) {
    const match = /^([+-]?\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/.exec(String(raw).trim());
    if (!match) return null;
    const value = Number(match[1]) / Number(match[2] ?? 1);
    return Number.isFinite(value) ? value : null;
}

function text(value) {
    if (typeof value !== 'string') return '';
    const clean = value.replace(/\0/g, '').trim();
    return /^(?:N\/A|undefined|null|\[\d+,.*\])$/i.test(clean) ? '' : clean;
}

export function captureDate(data, withTime = false) {
    for (const key of ['EXIF DateTimeOriginal', 'Image DateTime', 'EXIF DateTimeDigitized']) {
        const match = /^(\d{4})[:-](\d\d)[:-](\d\d)(?:[ T](\d\d:\d\d)(?::\d\d)?)?/.exec(text(data[key]));
        if (!match) continue;
        const [, year, month, day, time] = match;
        // EXIF timestamps use the photographer's local clock. Do not shift time zones.
        const date = new Date(+year, +month - 1, +day);
        if (date.getFullYear() !== +year || date.getMonth() !== +month - 1 || date.getDate() !== +day) continue;
        const label = date.toLocaleDateString('en-US', {month: 'long', year: 'numeric', day: 'numeric'});
        return withTime && time ? `${label} · ${time}` : label;
    }
    return '';
}

export function cameraSettings(data = {}) {
    const focal = number(data['EXIF FocalLength']);
    const f = number(data['EXIF FNumber']);
    const iso = number(data['EXIF ISOSpeedRatings']) || number(data['EXIF PhotographicSensitivity']);
    const seconds = number(data['EXIF ExposureTime']);
    const rounded = value => Number(value.toFixed(2));
    // Preserve non-reciprocal exposures such as 2/5 s instead of rounding to 1/3 s.
    const reciprocal = 1 / seconds;
    const duration = seconds > 0 && seconds < 0.5 && Math.abs(reciprocal - Math.round(reciprocal)) < 0.001
        ? `1/${Math.round(reciprocal)}` : Number((seconds || 0).toPrecision(4));
    return {
        Camera: text(data['Image Model']) || text(data['Image Make']),
        'Focal Length': focal > 0 ? `${rounded(focal)} mm` : '',
        Aperture: f > 0 ? `f/${rounded(f)}` : '',
        Exposure: seconds > 0 ? `${duration} s` : '',
        ISO: iso > 0 ? `ISO ${iso}` : ''
    };
}

export function exhibitDetails(name, data = {}) {
    const title = text(data.title) || text(data['Image XPTitle']) || text(data['Image ImageDescription']);
    const date = captureDate(data);
    const settings = cameraSettings(data);
    // Give descriptive filenames a readable label, but keep camera IDs intact.
    const descriptive = /[a-z]{2,}/.test(name);
    const readable = descriptive ? name.replace(/[_-]+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2')
        .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\.$/, '') : '';
    const heading = title || readable || date || name;
    let subtitle = text(data.subtitle) || (heading !== date ? date : '');
    if (!subtitle && !Object.values(settings).some(Boolean) && data['Image Width'] && data['Image Height']) {
        subtitle = `${data['Image Width']} × ${data['Image Height']}`;
    }
    return {title: heading, subtitle, settings};
}

export function caption(name, data = {}) {
    const {title, subtitle, settings} = exhibitDetails(name, data);
    return [title, text(data.subtitle) || [subtitle, ...Object.values(settings)].filter(Boolean).join(' · ')];
}

export function renderCameraSettings(strip, settings) {
    strip.replaceChildren();
    for (const [key, value] of Object.entries(settings)) {
        if (!value) continue;
        const reading = document.createElement('span');
        const label = document.createElement('span');
        label.className = 'camera-label';
        label.textContent = key === 'Exposure' ? 'Shutter Speed' : key;
        reading.title = label.textContent;
        reading.append(label, ' ', key === 'ISO' ? value.slice(4) : value);
        strip.append(reading);
    }
}

export function coordinates(data) {
    function degrees(key, refs, limit) {
        const parts = String(data['GPS GPS' + key] || '').replace(/[\[\]]/g, '').split(',').map(number);
        const ref = data['GPS GPS' + key + 'Ref'];
        if (parts.length !== 3 || !refs.includes(ref) || parts.some(v => v === null || v < 0)) return null;
        const [d, m, s] = parts;
        const value = (d * 3600 + m * 60 + s) / 3600;
        if (value > limit || m >= 60 || s >= 60) return null;
        const rounded = Math.round(value * 1e4) / 1e4;
        return (ref === refs[1] ? -rounded : rounded).toFixed(4);
    }
    const lat = degrees('Latitude', ['N', 'S'], 90);
    const lon = degrees('Longitude', ['E', 'W'], 180);
    return lat && lon ? {lat, lon} : null;
}

export function renderPhotoInfo(panel, name, data, openMap) {
    const {title, settings: {Camera, ...settings}} = exhibitDetails(name, data);
    const heading = document.createElement('h2');
    heading.textContent = title;
    panel.replaceChildren(heading);
    function add(label, value, url) {
        if (!value) return;
        const row = document.createElement('div');
        row.className = 'meta-row';
        const key = document.createElement('span');
        key.className = 'meta-label';
        key.textContent = label;
        const item = document.createElement(url ? 'a' : 'span');
        item.textContent = value;
        item.className = 'meta-value';
        if (url) {
            item.classList.add('meta-link');
            item.href = url;
            item.target = '_blank';
            item.rel = 'noopener';
        }
        row.append(key, item);
        panel.append(row);
        return item;
    }
    add('Filename', data.sourceFile || name + '.jpg');
    add('Artist', text(data['Image Artist']));
    add('Capture Date', captureDate(data, true));
    const gps = coordinates(data);
    if (gps) {
        const url = `https://timothydo.me/astronomy/lightpollution/?lat=${gps.lat}&lon=${gps.lon}`;
        const link = add('Coordinates', `${gps.lat}, ${gps.lon}`, url);
        link.onclick = event => {
            event.preventDefault();
            openMap(url);
        };
    }
    add('Camera', Camera);
    add('Lens', text(data['EXIF LensModel']));
    for (const [label, value] of Object.entries(settings)) add(label, value.replace(/^ISO /, ''));
    const w = number(data['Image Width']);
    const h = number(data['Image Height']);
    if (w && h) add('Resolution', `${w} × ${h} (${(w * h / 1e6).toFixed(1)} MP)`);
    const bytes = number(data['File Size']);
    if (bytes) add('File Size', `${(bytes / 1e6).toFixed(2)} MB`);
}
