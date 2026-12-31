/** Shared map-camera mathematics. Distances are metres, angles are degrees. */
const radians = Math.PI / 180;

export const clamp = (value, minimum, maximum) =>
    Math.min(maximum, Math.max(minimum, value));

export function bearing(value) {
    return ((value % 360) + 360) % 360;
}

export function zoomSpan(span, steps, maximum = 12000) {
    return clamp(span * 2 ** (-steps / 2), 12, maximum);
}

// North-up has bearing zero. Camera screen-right points east.
export function panTarget(target, dx, dy, metresPerPixel, heading, elevation) {
    const angle = heading * radians;
    const vertical = Math.max(0.35, Math.sin(elevation * radians));
    return [
        target[0] - dx * metresPerPixel * Math.cos(angle)
            - dy * metresPerPixel * Math.sin(angle) / vertical,
        target[1] + dx * metresPerPixel * Math.sin(angle)
            - dy * metresPerPixel * Math.cos(angle) / vertical
    ];
}

export function fitSpan(width, depth, viewportWidth, viewportHeight,
    heading = 0, elevation = 65) {
    const angle = heading * radians;
    const aspect = Math.max(0.1, viewportWidth / Math.max(1, viewportHeight));
    const horizontal = Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * depth;
    const vertical = (Math.abs(Math.sin(angle)) * width + Math.abs(Math.cos(angle)) * depth)
        * Math.sin(elevation * radians);
    return Math.max(40, horizontal / aspect, vertical) * 1.25;
}

// Web Mercator ground resolution at the selected latitude.
export function leafletResolution(latitude, zoom) {
    return 156543.03392804097 * Math.cos(latitude * radians) / 2 ** zoom;
}

export function leafletZoom(latitude, metresPerPixel) {
    return Math.log2(156543.03392804097 * Math.cos(latitude * radians) /
        Math.max(0.01, metresPerPixel));
}

export function scaleBar(metresPerPixel, maxPixels = 92) {
    if (!Number.isFinite(metresPerPixel) || metresPerPixel <= 0) return null;
    const limit = metresPerPixel * maxPixels;
    const power = 10 ** Math.floor(Math.log10(limit));
    const factor = [5, 2, 1].find(value => value * power <= limit) || 1;
    const metres = factor * power;
    return {
        pixels: metres / metresPerPixel,
        label: metres >= 1000 ? (metres / 1000) + " km" :
            Number(metres.toPrecision(2)) + " m"
    };
}
