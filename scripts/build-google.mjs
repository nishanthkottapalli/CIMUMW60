/** Generate a self-contained Apps Script project; no credentials are included. */
import fs from "node:fs/promises";
import path from "node:path";
import { TAXONOMY } from "../src/taxonomy.mjs";
import { CATEGORY_HELP } from "../src/category-guide.mjs";
import {applyBrand} from "./brand.mjs";

const out = "build/google";
const contract = JSON.parse(await fs.readFile("google/contract.json","utf8"));
await fs.rm(out,{recursive:true,force:true});await fs.mkdir(out,{recursive:true});
for(const name of ["Policy.gs","Intake.gs","appsscript.json"]){
    await fs.copyFile(path.join("google/server",name),path.join(out,name));
}
await fs.writeFile(path.join(out,"Contract.gs"),
    "const CATEGORIES_ = "+JSON.stringify(TAXONOMY,null,2)+";\n"+
    "const SHEET_HEADERS_ = "+JSON.stringify(contract.sheets,null,2)+";\n");
const read = file=>fs.readFile(file,"utf8");
const escapeScript = source=>source.replace(/<\/script/gi,"<\\/script");
const css=await read("google/client/styles.css");
const brandCSS=await read("styles/brand.css");
const leafletCSS=(await read("node_modules/leaflet/dist/leaflet.css")).replace(/url\([^)]*images\/[^)]+\)/g,"none");
const leaflet=await read("node_modules/leaflet/dist/leaflet.js");
const editor=(await read("src/image-editor.mjs")).replace(/^import .*;\s*$/gm,"").replace(/^export /gm,"");
const helper="function requireThat(condition,message){if(!condition)throw Error(message);}\n";
const names=Object.fromEntries(TAXONOMY.map(item=>[item.id,item.name]));
const sprite = (await read("assets/category-icons.svg")).replace("<svg ","<svg width=\"0\" height=\"0\" style=\"position:absolute;overflow:hidden\" ");
const reportClient="const CATEGORY_HELP = "+JSON.stringify(CATEGORY_HELP)+";\n"+await read("google/client/report.js");
const boardClient=await read("google/client/board.js");
let index=applyBrand(await read("google/client/Index.template.html"));
index=index.replace("<!-- CIVIC_ICONS -->",()=>sprite).replace("/* LEAFLET_CSS */",()=>leafletCSS).replace("/* CLIENT_CSS */",()=>css).replace("/* BRAND_CSS */",()=>brandCSS)
    .replace("/* LEAFLET_JS */",()=>escapeScript(leaflet)).replace("/* SHARED_EDITOR_JS */",()=>escapeScript(helper+editor))
    .replace("/* REPORT_CLIENT_JS */",()=>escapeScript(reportClient));
const board=applyBrand(await read("google/client/Board.template.html")).replace("/* CLIENT_CSS */",()=>css).replace("/* BRAND_CSS */",()=>brandCSS)
    .replace("/* BOARD_CLIENT_JS */",()=>escapeScript("const CATEGORY_NAMES="+JSON.stringify(names)+";\n"+boardClient));
await fs.writeFile(path.join(out,"Index.html"),index);
await fs.writeFile(path.join(out,"Board.html"),board);
await fs.copyFile("node_modules/leaflet/LICENSE",path.join(out,"LEAFLET-LICENSE.txt"));
console.log("Google Apps Script source generated in "+out);
