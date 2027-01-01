/**
 * Browser-only supervised evaluation transport. Deliberately no GitHub API,
 * token, account, background upload or fake server acknowledgement.
 */
const EVALUATION_TRANSPORT = true;
const EVALUATION_CATEGORIES = /* CATEGORY_CATALOGUE */ [];
function saveEvaluationPackage(report) {
    if (!document.getElementById("evaluation-consent").checked) {
        throw Error("Confirm supervised evaluation storage before exporting.");
    }
    // Do not include the temporary online receipt secret. Supervised packages
    // use their random report reference, not a claim of online delivery.
    const {receipt_secret, ...minimised} = report;
    const permission = !!minimised.image && document.getElementById("training-permission").checked;
    const value = {
        schema: "cimumw60.evaluation-report.v1",
        report: minimised,
        synthetic: false,
        evaluation_consent: true,
        training_permission: permission
    };
    const bytes = JSON.stringify(value);
    if (new Blob([bytes]).size > 2 * 1024 * 1024) throw Error("Report package is too large.");
    const url = URL.createObjectURL(new Blob([bytes], {type:"application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "cimumw60-evaluation-" + minimised.report_id + ".json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return {report_id:minimised.report_id,status:"exported"};
}
