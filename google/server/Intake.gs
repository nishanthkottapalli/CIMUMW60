/** Only these four public RPCs and doGet are exposed to anonymous browsers.
 * Admin operations live in the PRIVATE CIMUMW60-MLOps repository.
 */

function doGet(event) {
    // Do not interpolate arbitrary URL parameters or expose Drive/Sheet IDs.
    const view = event && event.parameter && event.parameter.view === "board" ? "Board" : "Index";
    return HtmlService.createHtmlOutputFromFile(view)
        .setTitle("CIMUMW60 — Report a civic issue")
        .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function config_() {
    const props = PropertiesService.getScriptProperties();
    const result = {
        sheetId:props.getProperty("REGISTER_ID"),
        folderId:props.getProperty("INTAKE_FOLDER_ID"),
        boundaryId:props.getProperty("BOUNDARY_FILE_ID"),
        boundaryHash:props.getProperty("BOUNDARY_SHA256"),
        open:props.getProperty("INTAKE_OPEN") === "true",
        daily:Number(props.getProperty("DAILY_LIMIT") || "50")
    };
    insist_([result.sheetId,result.folderId,result.boundaryId].every(value =>
        typeof value === "string" && /^[A-Za-z0-9_-]{10,}$/.test(value)) &&
        HASH_.test(result.boundaryHash || "") &&
        Number.isInteger(result.daily) && result.daily >= 1 && result.daily <= 100,
        "Intake configuration incomplete");
    return result;
}

function sheet_(config, name) {
    const sheet = SpreadsheetApp.openById(config.sheetId).getSheetByName(name);
    insist_(sheet, "Register unavailable");
    return sheet;
}

function rows_(config, name) {
    const sheet = sheet_(config,name);
    const values = sheet.getDataRange().getDisplayValues();
    insist_(values.length <= MAX_ROWS_ + 10001, "Register capacity exceeded");
    insist_(canonical_(values[0]) === canonical_(SHEET_HEADERS_[name]), "Register schema mismatch");
    return {sheet,rows:values.slice(1)};
}

function boundary_(config) {
    const blob = DriveApp.getFileById(config.boundaryId).getBlob();
    insist_(digest_(blob.getBytes()) === config.boundaryHash, "Electoral file checksum mismatch");
    return ward_(JSON.parse(blob.getDataAsString()));
}

function runPublic_(operation) {
    try { return {ok:true,value:operation()}; }
    catch (_) {
        // Do not reveal internal IDs, Google exception text, paths or payloads.
        return {ok:false,error:"Request could not be completed. Check the form or retry with the same tracking reference."};
    }
}

function getConfig() {
    return runPublic_(function() {
        const config = config_();
        return {
            accepting:config.open,
            categories:CATEGORIES_.map(c => ({id:c.id,name:c.name,group:c.group,fields:c.fields,media:c.media})),
            boundary_ready:!!boundary_(config),
            max_image_bytes:MAX_IMAGE_
        };
    });
}

function findOrCreate_(folder, name, bytes, mime, expectedHash) {
    const matches = folder.getFilesByName(name);
    if (matches.hasNext()) {
        const file = matches.next();
        insist_(!matches.hasNext() && digest_(file.getBlob().getBytes()) === expectedHash,
            "Conflicting private intake object");
        return file.getId();
    }
    return folder.createFile(Utilities.newBlob(bytes,mime,name)).getId();
}

function receipt_(config, row) {
    let status = "received";
    for (const event of rows_(config,"ReceiptEvents").rows) {
        if (event[1] === row[0] && RECEIPT_STATES_.includes(event[2])) status = event[2];
    }
    return {report_id:row[0],received_at:row[1],status};
}

function submitReport(value) {
    return runPublic_(function() {
        const config = config_();
        insist_(config.open, "Intake closed");
        const {report,bytes,secretHash,contentHash} = validateReport_(value,boundary_(config));
        const lock = LockService.getScriptLock();
        insist_(lock.tryLock(10000),"Intake busy");
        try {
            const register = rows_(config,"Reports");
            const index = register.rows.findIndex(row => row[0] === report.report_id);
            let row;
            let rowNumber;
            if (index >= 0) {
                row = register.rows[index];
                rowNumber = index + 2;
                insist_(constantEqual_(row[2],secretHash) && constantEqual_(row[3],contentHash),
                    "Conflicting receipt");
                if (row[4] === "ready") return receipt_(config,row);
                insist_(row[4] === "pending","Invalid report state");
            } else {
                insist_(register.rows.length < MAX_ROWS_,"Intake capacity");
                const day = Utilities.formatDate(new Date(),"Asia/Kolkata","yyyy-MM-dd");
                const count = register.rows.filter(item =>
                    Utilities.formatDate(new Date(item[1]),"Asia/Kolkata","yyyy-MM-dd") === day).length;
                insist_(count < config.daily,"Daily intake capacity reached");
                row = [report.report_id,new Date().toISOString(),secretHash,contentHash,"pending","",""];
                rowNumber = register.rows.length + 2;
                // Reserve a durable idempotency record before writing evidence.
                register.sheet.getRange(rowNumber,1,1,row.length).setValues([row]);
                SpreadsheetApp.flush();
            }
            const folder = DriveApp.getFolderById(config.folderId);
            const jsonBytes = Utilities.newBlob(canonical_(report)).getBytes();
            const reportFile = findOrCreate_(folder,report.report_id+".json",jsonBytes,
                "application/json",contentHash);
            const imageFile = bytes ? findOrCreate_(folder,report.report_id+".png",bytes,
                "image/png",report.image.sha256) : "";
            row[4] = "ready";
            row[5] = reportFile;
            row[6] = imageFile;
            register.sheet.getRange(rowNumber,1,1,row.length).setValues([row]);
            SpreadsheetApp.flush();
            return receipt_(config,row);
        } finally { lock.releaseLock(); }
    });
}

function getReceipt(request) {
    return runPublic_(function() {
        insist_(exactKeys_(request,["report_id","receipt_secret"]) &&
            UUID_.test(request.report_id) && HASH_.test(request.receipt_secret),"Invalid receipt");
        const config = config_();
        const row = rows_(config,"Reports").rows.find(item => item[0] === request.report_id);
        insist_(row && row[4] === "ready" && constantEqual_(row[2],textDigest_(request.receipt_secret)),
            "Receipt not found");
        return receipt_(config,row);
    });
}

function getPublicBoard() {
    return runPublic_(function() {
        const config = config_();
        const published = rows_(config,"Publication").rows;
        if (!published.length) return {schema:"cimumw60.publication.v2",state:"not_published",updated_at:"",observations:[]};
        // Admin writes exactly one reviewed snapshot cell. No arbitrary tab reads.
        insist_(published.length === 1,"Invalid publication");
        return safeBoard_(JSON.parse(published[0][0]));
    });
}
