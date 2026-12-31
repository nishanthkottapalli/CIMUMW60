import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { harness, hash } from "./google-harness.mjs";

function report() {
    return {schema:"cimumw60.public-report.v2",report_id:randomUUID(),receipt_secret:randomBytes(32).toString("hex"),
        category:"R01",location:[72.825,19.141],observed_at:new Date().toISOString(),
        condition:"present",note:"Generated test observation",fields:{"Road segment":"Test street"},
        image:null,privacy_confirmed:true};
}

test("anonymous receipt, idempotent retries and private storage",async()=>{
    const app=await harness(),data=report();
    assert.equal(app.call("getConfig").value.categories.length,21);
    const first=app.call("submitReport",data);
    assert.equal(first.ok,true);
    assert.equal(first.value.status,"received");
    assert.equal(app.call("submitReport",data).ok,true);
    assert.equal(app.tables.Reports.length,2);
    assert.equal(app.call("submitReport",{...data,note:"Different evidence"}).ok,false);
    const row=app.tables.Reports[1];
    assert.equal(row[4],"ready");
    assert.equal(row[2],hash(data.receipt_secret));
    const stored=JSON.parse(app.objects.get(row[5]).getBlob().getDataAsString());
    assert.equal(stored.receipt_secret,undefined);
    assert.equal(stored.fields["Road segment"],"Test street");
    assert.equal(app.call("getReceipt",{report_id:data.report_id,receipt_secret:"b".repeat(64)}).ok,false);
    assert.equal(app.call("getReceipt",{report_id:data.report_id,receipt_secret:data.receipt_secret}).value.status,"received");
    app.tables.ReceiptEvents.push(["test",data.report_id,"under_review",new Date().toISOString()]);
    assert.equal(app.call("getReceipt",{report_id:data.report_id,receipt_secret:data.receipt_secret}).value.status,"under_review");
});

test("reject malformed, identifying, out-of-ward and unapproved inputs",async()=>{
    const app=await harness(),data=report();
    for(const value of [{...data,location:[0,0]},{...data,email:"x@example.invalid"},
        {...data,note:"Call 9876543210"},{...data,privacy_confirmed:false},
        {...data,fields:{"Name":"Test"}},{...data,category:"constructor"},
        {...data,category:"S01",image:{mime:"image/png",approved:true,data:"a",sha256:"a".repeat(64)}}]){
        assert.equal(app.call("submitReport",value).ok,false);
    }
    assert.equal(app.tables.Reports.length,1);
    app.properties.INTAKE_OPEN="false";
    assert.equal(app.call("submitReport",data).ok,false);
});

test("daily quota and allowlisted publication",async()=>{
    const app=await harness();
    app.properties.DAILY_LIMIT="1";
    assert.equal(app.call("submitReport",report()).ok,true);
    assert.equal(app.call("submitReport",report()).ok,false);
    assert.deepEqual(app.call("getPublicBoard").value.observations,[]);
    const entry={case_id:"SS-000001",category:"R01",place:"Test road",office:"Ward roads",
        status:"reported",reported_on:"2026-12-31",updated_on:"2026-12-31"};
    const snapshot={schema:"cimumw60.publication.v2",state:"published",updated_at:"2026-12-31T00:00:00Z",observations:[entry]};
    app.tables.Publication.push([JSON.stringify(snapshot)]);
    assert.deepEqual(app.call("getPublicBoard").value,snapshot);
    app.tables.Publication[1]=[JSON.stringify({...snapshot,observations:[{...entry,exact_pin:[72.825,19.141]}]})];
    assert.equal(app.call("getPublicBoard").ok,false);
});
