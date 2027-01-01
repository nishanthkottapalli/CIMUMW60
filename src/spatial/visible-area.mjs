/** Project a camera footprint onto a horizontal geographic reference plane.
 * This is a geographic view footprint, not a line-of-sight/occlusion query.
 * A reviewed terrain model still uses the camera target's reference elevation.
 */
export function referencePlaneFootprint(T,camera,projection,elevation=0) {
    camera.updateMatrixWorld(true);
    const ring=[];
    for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
        const near=new T.Vector3(x,y,-1).unproject(camera);
        const far=new T.Vector3(x,y,1).unproject(camera);
        const dy=far.y-near.y;
        if(Math.abs(dy)<1e-8)return null;
        const t=(elevation-near.y)/dy;
        if(t<0||t>1)return null;
        const p=near.lerp(far,t);
        const geo=projection.toGeo([p.x,p.z]);
        if(!geo.every(Number.isFinite)||Math.abs(geo[0])>180||Math.abs(geo[1])>90)return null;
        ring.push(geo);
    }
    ring.push(ring[0].slice());
    return {type:"Polygon",coordinates:[ring]};
}
export function rectangleFootprint(west,south,east,north){
    if(![west,south,east,north].every(Number.isFinite)||west>=east||south>=north)return null;
    return {type:"Polygon",coordinates:[[[west,south],[east,south],[east,north],[west,north],[west,south]]]};
}
