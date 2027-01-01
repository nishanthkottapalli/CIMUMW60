/** Geolocated OSM/reviewed trees; illustrative trunk/canopy geometry. */
import {treeDimensions} from "../map-style.mjs";
export function treeMeshes(T,tags,x,z,terrain){
    const d=treeDimensions(tags),base=terrain.sample(x,z),trunkHeight=d.height*.42;
    const trunk=new T.CylinderGeometry(Math.max(.10,d.crown*.035),Math.max(.13,d.crown*.05),trunkHeight,6);
    trunk.translate(x,base+trunkHeight/2,z);
    const canopy=d.conifer?new T.ConeGeometry(d.crown/2,d.height*.78,8):
        new T.SphereGeometry(1,8,6).scale(d.crown/2,d.height*.35,d.crown/2);
    canopy.translate(x,base+(d.conifer?d.height*.61:d.height*.65),z);
    return [{geometry:trunk,material:"tree-trunk"},{geometry:canopy,material:"tree"}];
}
