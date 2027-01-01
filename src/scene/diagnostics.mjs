/** On-demand renderer counters. These are CPU submission timings, not GPU
 * execution times or FPS on an idle event-driven map.
 */
export function createDiagnostics(element,renderer){
    let frames=0;
    return {record(start,quality){
        const info=renderer.info;
        element.dataset.renderFrames=String(++frames);
        element.dataset.drawCalls=String(info.render.calls);
        element.dataset.triangles=String(info.render.triangles);
        element.dataset.geometryCount=String(info.memory.geometries);
        element.dataset.textureCount=String(info.memory.textures);
        element.dataset.renderMs=(performance.now()-start).toFixed(1);
        element.dataset.quality=quality.profile;
        element.dataset.detailLevel=quality.detail;
        element.dataset.shadows=quality.shadows?"on":"off";
        element.dataset.pixelRatio=String(quality.pixelRatio);
    }};
}
