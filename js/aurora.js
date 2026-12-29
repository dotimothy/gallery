// Animate the sky independently so moving light never forces a redraw of the 3D photos.
export function addAurora(container) {
    if (container.querySelector('.aurora')) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'aurora';
    canvas.setAttribute('aria-hidden', 'true');
    // The sky is softly blurred. Keep its pixel budget independent of the photo resolution.
    const scale = 0.4;
    canvas.width = 1600 * scale;
    canvas.height = 660 * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { sin, cos } = Math;
    function gradient(color) {
        const ray = ctx.createLinearGradient(0, 0, 0, 1);
        ray.addColorStop(0, 'transparent');
        ray.addColorStop(0.11, '#23bf8d2d');
        ray.addColorStop(0.19, color);
        ray.addColorStop(0.31, '#43efb0ab');
        ray.addColorStop(0.48, '#42c5bd47');
        ray.addColorStop(0.68, '#b151ff73');
        ray.addColorStop(1, 'transparent');
        return ray;
    }
    const blue = gradient('#60ddff');
    const green = gradient('#58ff9c');

    // Each curtain has a sweeping lower edge, faster folds and a traveling glow.
    // Sample in sky coordinates so the wave speed is independent of resolution.
    function curtain(ray, phase, time, strength) {
        ctx.fillStyle = ray;
        const step = 1 / scale;
        for (let i = -160; i < 1760; i += step) {
            const t = i / 1600;
            const wave = 8.6 * t + phase - time;
            const edge = 330 + 90 * cos(wave) + 45 * sin(15 * t - 1.35 * time + phase);
            const fold = 37 * t + 1.4 * sin(16 * t - time) + phase - 2.6 * time;
            const x = i + 19 * sin(fold) + 4 * sin(2.7 * fold);
            const y = edge + 23 * cos(fold) + 6 * cos(3.1 * fold);
            const height = 345 + 76 * sin(17 * t - 2 * time) + 23 * cos(fold * 3) + 38 * sin(i * 1.73);
            const glow = 0.62 + 0.29 * sin(18 * t + phase - 3.4 * time) + 0.11 * sin(1.8 * fold);
            const wisp = 0.78 + 0.22 * sin(i * 0.16 - time * 3) + 0.18 * cos(i * 0.42 - time * 5);
            const tilt = 0.4 - 0.62 * t + 0.06 * sin(wave);
            ctx.globalAlpha = strength * glow * wisp * step;
            ctx.setTransform(scale, 0, scale * height * tilt, -scale * height, scale * x, scale * y);
            ctx.fillRect(0, 0, 7.5, 1);
        }
    }

    let seconds = 0;
    let previous = 0;
    let frame = null;
    function draw() {
        ctx.resetTransform();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        curtain(blue, 3.8, -seconds * 1.05, 0.084);
        curtain(green, 1, seconds * 1.8, 0.188);
    }

    function tick(now) {
        if (previous) seconds += Math.min(now - previous, 100) / 1000;
        previous = now;
        draw();
        frame = requestAnimationFrame(tick);
    }

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    function sync() {
        const active = !reduced.matches && !document.hidden &&
            !container.classList.contains('inspecting') && canvas.clientWidth > 0;
        if (active && frame === null) {
            previous = 0;
            frame = requestAnimationFrame(tick);
        } else if (!active && frame !== null) {
            cancelAnimationFrame(frame);
            frame = null;
        }
    }

    draw();
    container.append(canvas);
    // Theme changes hide the canvas. Inspection fades it in place.
    new ResizeObserver(sync).observe(canvas);
    new MutationObserver(sync).observe(container, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
}
