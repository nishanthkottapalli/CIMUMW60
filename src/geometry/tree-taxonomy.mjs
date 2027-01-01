/** A representative model family is not a botanical identification.
 * Use only mapped taxonomy, never a satellite pixel or nearby tree.
 */
export const TREE_GROUPS=Object.freeze(["broadleaf","palm","fan-palm","flowering","conifer","unclassified"]);
export const TREE_LABELS=Object.freeze({broadleaf:"Broadleaf",palm:"Feather palm","fan-palm":"Fan palm",flowering:"Flowering type",conifer:"Conifer",unclassified:"Unclassified"});
export function treeClassification(tags={}){
    const name=[tags.genus,tags.species,tags["species:en"]].filter(Boolean).join(" ").toLowerCase();
    if(/\b(washingtonia|borassus|sabal|livistona|licuala|trachycarpus|fan palm|palmyra)\b/.test(name))return "fan-palm";
    if(/\b(cocos|phoenix|areca|roystonea|coconut|palm|arecaceae)\b/.test(name))return "palm";
    if(tags.leaf_type==="needleleaved"||/\b(pinus|cedrus|cupressus|araucaria)\b/.test(name))return "conifer";
    // These are illustrative flowering-tree forms, not observed bloom dates.
    if(/\b(lagerstroemia|tabebuia|handroanthus|jacaranda|delonix|plumeria)\b/.test(name))return "flowering";
    if(tags.leaf_type==="broadleaved"||/\b(ficus|azadirachta|mangifera|terminalia|quercus|syzygium|albizia|samanea|banyan|neem|mango)\b/.test(name))return "broadleaf";
    return "unclassified";
}
export function treeFamily(tags){const group=treeClassification(tags);return group==="unclassified"?"broadleaf":group;}
