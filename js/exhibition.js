// Return a signed displacement on a loop, even after several revolutions.
export function distanceOnRing(index, position, count) {
    const delta = index - position;
    return count ? delta - Math.round(delta / count) * count : 0;
}

export function photoSize(aspect, maxWidth, maxHeight) {
    const width = Math.min(maxWidth, maxHeight * aspect);
    return [width, width / aspect];
}

// Use a diameter large enough to keep the two neighboring photographs in view.
// Very small collections still have a gently curved path.
export function galleryPath(count, aspect, spacing) {
    const angle = 2 * Math.PI / Math.max(8, count);
    const step = Math.min(6.5, aspect * (3.1 + angle * 0.54)) * (1 + (spacing - 2) * 0.025);
    return { angle, radius: step / Math.sin(angle) };
}
