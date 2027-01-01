import test from "node:test";
import assert from "node:assert/strict";
import {validatePublication, metrics} from "../src/publication.mjs";
const base={schema:"cimumw60.evaluation-publication.v1",state:"published",scope:"evaluation",updated_at:"2027-01-01T09:00:00Z",hotspots:[],observations:[]};
const row={case_id:"CW-000001",category:"R01",place:"Test landmark",office:"Not assigned",status:"reported",reported_on:"2027-01-01",updated_on:"2027-01-01",sent_on:null,verified_on:null,resolution_days:null,closure_reason:null};
test("allowlisted publication with real-state counts, no private fields",()=>{
    const snapshot={...base,observations:[row,{...row,case_id:"CW-000002",status:"resolved",sent_on:"2027-01-01",verified_on:"2027-01-01",resolution_days:.5}]};
    assert.equal(validatePublication(snapshot),snapshot);
    assert.deepEqual(metrics(snapshot),[2,1,1,"0.5 days"]);
    assert.throws(()=>validatePublication({...snapshot,observations:[{...row,report_id:"private"}]}));
    assert.throws(()=>validatePublication({...snapshot,observations:[{...row,place:"19.141234"}]}));
    assert.throws(()=>validatePublication({...snapshot,synthetic:true}));
});
test("hotspot must be an 80 metre grid centre and contain at least three open cases",()=>{
    const snapshot={...base,observations:[row,{...row,case_id:"CW-000002"},{...row,case_id:"CW-000003"}],hotspots:[{id:"cell-0-0",location:[72.8254,19.1414],count:3}]};
    assert.equal(validatePublication(snapshot),snapshot);
    assert.throws(()=>validatePublication({...snapshot,hotspots:[{...snapshot.hotspots[0],location:[72.8253,19.1414]}]}));
    assert.throws(()=>validatePublication({...snapshot,hotspots:[{...snapshot.hotspots[0],count:2}]}));
});
