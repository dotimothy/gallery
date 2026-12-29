// Collection names and folder names used by the portfolio. Explicit settings win.
const icons = new Map([
    ['astronomy', '🌌'], ['landscape', '🏔️'], ['landscapes', '🏔️'],
    ['planes', '✈️'], ['aviation', '✈️'], ['food', '🍽️'], ['wildlife', '🦉']
]);

export function galleryIcon({override, shape, name, path, fallback = '🪐'}) {
    for (const value of [override, fallback !== '🪐' && fallback, shape]) {
        if (typeof value === 'string' && /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(value)) {
            return value.trim();
        }
    }
    const folder = path?.replace(/(?:\/index\.html)?\/*$/i, '').split('/').pop();
    for (const value of [name, folder]) {
        const icon = icons.get(value?.trim().toLowerCase());
        if (icon) return icon;
    }
    return '🪐';
}

export function setGalleryIcon() {
    const label = document.querySelector('.gallery-emoji');
    const emoji = galleryIcon({
        override: document.querySelector('meta[name="gallery-emoji"]')?.content,
        shape: document.querySelector('meta[name="gallery-shape-emoji"]')?.content,
        name: document.querySelector('.gallery-name')?.textContent,
        path: location.pathname,
        fallback: label.textContent.trim()
    });
    label.textContent = emoji;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    const glyph = document.createElementNS(svg.namespaceURI, 'text');
    glyph.setAttribute('y', '80');
    glyph.setAttribute('font-size', '80');
    glyph.textContent = emoji;
    svg.append(glyph);
    document.querySelector('link[rel="icon"]').href =
        'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}
