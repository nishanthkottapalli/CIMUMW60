import fs from "node:fs/promises";
import path from "node:path";
import {createHash} from "node:crypto";
import {validateRelease,toLayerFiles} from "../src/geographic-release.mjs";
export async function buildGeography(output){
    const source="geography/current.json",info=await fs.lstat(source);
    if(!info.isFile()||info.isSymbolicLink()||info.size>8*1024*1024)throw Error("Unsafe geographic release");
    const release=validateRelease(JSON.parse(await fs.readFile(source,"utf8")));
    const dir=path.join(output,"data/geography/ward60");await fs.mkdir(dir,{recursive:true});
    const layers={};
    for(const [file,data] of Object.entries(toLayerFiles(release))){
        const bytes=JSON.stringify(data)+"\n";await fs.writeFile(path.join(dir,file),bytes);
        layers[file]={sha256:createHash("sha256").update(bytes).digest("hex"),count:data.features.length};
    }
    const {assets,...header}=release;
    await fs.writeFile(path.join(dir,"manifest.json"),JSON.stringify({...header,layers},null,2)+"\n");
    console.log("Geographic release: "+release.state+"; "+assets.length+" reviewed assets");
}
