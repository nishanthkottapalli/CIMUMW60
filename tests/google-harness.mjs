/** In-memory Apps Script adapter. Only synthetic data enters this test. */
import vm from "node:vm";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { TAXONOMY } from "../src/taxonomy.mjs";

export const hash = bytes => createHash("sha256").update(Buffer.from(bytes)).digest("hex");
export const testBoundary = {
    type:"FeatureCollection",features:[{
        type:"Feature",
        properties:{ward_no:"60",dataset_id:"mumbai_electoral_2025_pdf",
            boundary_vintage:"2025-10-03",geometry_valid:true},
        geometry:{type:"Polygon",coordinates:[[
            [72.82,19.129],[72.83,19.129],[72.83,19.153],[72.82,19.153],[72.82,19.129]
        ]]}
    }]
};

export async function harness() {
    const contract=JSON.parse(await fs.readFile("google/contract.json","utf8"));
    const tables=Object.fromEntries(Object.entries(contract.sheets).map(([key,cols])=>[key,[cols]]));
    const objects=new Map();
    let next=0,failImage=false;
    function blob(value,mime,name) {
        const bytes=Buffer.from(value);
        return {getBytes:()=>Array.from(bytes),getDataAsString:()=>bytes.toString("utf8"),
            bytes,mime,name};
    }
    function object(id,data) {return {getId:()=>id,getBlob:()=>data};}
    const boundary=blob(JSON.stringify(testBoundary),"application/json","ward.json");
    const properties={REGISTER_ID:"test-register-id",INTAKE_FOLDER_ID:"test-folder-id",
        BOUNDARY_FILE_ID:"test-boundary-id",BOUNDARY_SHA256:hash(boundary.bytes),INTAKE_OPEN:"true",DAILY_LIMIT:"50"};
    objects.set(properties.BOUNDARY_FILE_ID,object(properties.BOUNDARY_FILE_ID,boundary));
    const folder={
        getFilesByName(name) {
            const matches=[...objects.values()].filter(file=>file.getBlob().name===name);
            return {hasNext:()=>!!matches.length,next:()=>matches.shift()};
        },
        createFile(data) {
            if(failImage&&data.mime==="image/png"){failImage=false;throw Error("Synthetic interrupted write");}
            const id="file-test-"+(++next);
            const file=object(id,data);objects.set(id,file);return file;
        }
    };
    const context=vm.createContext({
        CATEGORIES_:TAXONOMY,SHEET_HEADERS_:contract.sheets,
        Utilities:{
            DigestAlgorithm:{SHA_256:"sha256"},
            computeDigest:(_,bytes)=>Array.from(createHash("sha256").update(Buffer.from(bytes)).digest()),
            newBlob:blob,base64Decode:text=>Array.from(Buffer.from(text,"base64")),
            formatDate:(date)=>date.toISOString().slice(0,10)
        },
        PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties[key]??null})},
        DriveApp:{getFileById:id=>objects.get(id),getFolderById:()=>folder},
        SpreadsheetApp:{
            flush(){},
            openById:()=>({getSheetByName:name=>({
                getDataRange:()=>({getDisplayValues:()=>structuredClone(tables[name])}),
                getRange:(row)=>({setValues:values=>{tables[name][row-1]=structuredClone(values[0]);}})
            })})
        },
        LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})}
    });
    for(const name of ["Policy.gs","Intake.gs"])vm.runInContext(await fs.readFile("google/server/"+name,"utf8"),context,{filename:name});
    return {
        tables,properties,objects,
        interruptImage(){failImage=true;},
        call(method,value){
            if(!["getConfig","submitReport","getReceipt","getPublicBoard"].includes(method))throw Error("Private RPC");
            // JSON roundtrip matches Apps Script's serialisable RPC values.
            return JSON.parse(JSON.stringify(context[method](value)));
        }
    };
}
