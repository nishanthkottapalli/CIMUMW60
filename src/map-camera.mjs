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


// Screenshot-matched presets, measured from the displayed compass and tilt.
// Bearings follow the existing camera's north-up convention.
export const MAP_PRESETS=Object.freeze({
    public:Object.freeze({bearing:36,elevation:40}),
    report:Object.freeze({bearing:68,elevation:40})
});
export function mapPreset(reportPicker=false){return MAP_PRESETS[reportPicker?"report":"public"];}

/** Fit the actual projected ward vertices, not the axis-aligned bbox corners.
 * The vertical padding accounts for buildings and the boundary curtain.
 * Metre scale changes with viewport dimensions, never with CSS/device pixels.
 */
export function fitWardCamera(vertices,viewportWidth,viewportHeight,preset,verticalPadding=90){
    const theta=preset.bearing*radians,s=Math.sin(theta),c=Math.cos(theta);
    let left=Infinity,right=-Infinity,near=Infinity,far=-Infinity;
    for(const [x,z] of vertices){
        const u=x*c-z*s,v=x*s+z*c;
        left=Math.min(left,u);right=Math.max(right,u);
        near=Math.min(near,v);far=Math.max(far,v);
    }
    if(![left,right,near,far].every(Number.isFinite))throw Error("Missing ward fit geometry");
    const altitude=preset.elevation*radians,aspect=Math.max(.1,viewportWidth/Math.max(1,viewportHeight));
    // Lift the projected centre half the reserved building/wall height.
    const midU=(left+right)/2,midV=(near+far)/2-verticalPadding*Math.cos(altitude)/(2*Math.max(.35,Math.sin(altitude)));
    const target=[midU*c+midV*s,-midU*s+midV*c];
    const width=right-left,depth=(far-near)*Math.sin(altitude)+verticalPadding*Math.cos(altitude);
    return {target,span:Math.max(40,width/aspect,depth)*1.19,bearing:preset.bearing,elevation:preset.elevation};
}


/** Keep the geographic point under the two-finger midpoint fixed as the
 * pinch, pan and rotation are applied together on the reference plane.
 */
export function anchorGesture(target,oldOffset,newOffset,oldResolution,newResolution,oldHeading,newHeading,elevation){
    const before=panTarget([0,0],oldOffset[0],oldOffset[1],oldResolution,oldHeading,elevation);
    const after=panTarget([0,0],newOffset[0],newOffset[1],newResolution,newHeading,elevation);
    return [target[0]-before[0]+after[0],target[1]-before[1]+after[1]];
}
