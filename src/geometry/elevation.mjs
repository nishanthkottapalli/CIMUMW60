/** WGS84 north-to-south node grid. Pure maths shared by all scene geometry. */
export function covers(outer,inner) {
    const epsilon=1e-9;
    return outer[0]<=inner[0]+epsilon && outer[1]<=inner[1]+epsilon &&
        outer[2]>=inner[2]-epsilon && outer[3]>=inner[3]-epsilon;
}

export function sampleElevation(grid,lon,lat) {
    const [west,south,east,north]=grid.bbox;
    const epsilon=1e-9;
    if(lon<west-epsilon||lon>east+epsilon||lat<south-epsilon||lat>north+epsilon)return null;
    const u=Math.max(0,Math.min(grid.width-1,(lon-west)/(east-west)*(grid.width-1)));
    const v=Math.max(0,Math.min(grid.height-1,(north-lat)/(north-south)*(grid.height-1)));
    const x=Math.floor(u),y=Math.floor(v);
    const x1=Math.min(x+1,grid.width-1),y1=Math.min(y+1,grid.height-1);
    const a=u-x,b=v-y;
    const h=(col,row)=>grid.heights[row*grid.width+col];
    return (1-a)*(1-b)*h(x,y)+a*(1-b)*h(x1,y)+(1-a)*b*h(x,y1)+a*b*h(x1,y1);
}

export function makeElevationSampler(world,grid) {
    const extent=world.contextBounds||world.bounds;
    // Fail closed for partial DTM coverage: a zero-height seam would look
    // like a real cliff. The scene stays consistently flat until covered.
    const active=!!grid&&covers(grid.bbox,extent);
    const project=world.projection;
    const sample=(x,z)=>{
        if(!active)return 0;
        const [lon,lat]=project.toGeo([x,z]);
        return sampleElevation(grid,lon,lat)??0;
    };
    const [minX,minZ]=project.toWorld([extent[0],extent[3]]);
    const [maxX,maxZ]=project.toWorld([extent[2],extent[1]]);
    return {active,sample,extent:[minX,minZ,maxX,maxZ],source:active?grid.source:null,
        reason:active?"reviewed-ground":grid?"incomplete-coverage":"no-reviewed-terrain",
        spacing:active?Math.max(10,grid.source.resolution_m):Infinity};
}
