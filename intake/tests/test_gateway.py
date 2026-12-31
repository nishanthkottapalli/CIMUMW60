import base64
import io
import json
import tempfile
import unittest
import uuid
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, PngImagePlugin
from intake.gateway import Gateway
from intake.policy import digest
from intake.store import Store

ORIGIN = "https://nishanthkottapalli.github.io"
WARD = {"geometry": {"type": "Polygon", "coordinates": [[
    [72.82, 19.13], [72.83, 19.13], [72.83, 19.15],
    [72.82, 19.15], [72.82, 19.13]
]]}}


class GatewayTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.store = Store(Path(self.folder.name) / "private", max_reports=3)
        self.app = Gateway(self.store, WARD, ORIGIN)
        self.report = {
            "schema": "cimumw60.public-report.v1", "report_id": str(uuid.uuid4()),
            "receipt_secret": "a" * 64, "category": "R01", "location": [72.825, 19.14],
            "observed_at": datetime.now(timezone.utc).isoformat(),
            "condition": "present", "note": "Synthetic unit test, not a real issue",
            "image": None, "privacy_confirmed": True
        }

    def tearDown(self):
        self.folder.cleanup()

    def call(self, path, data=None, origin=ORIGIN, method="POST"):
        raw = json.dumps(data).encode() if data is not None else b""
        env = {"REQUEST_METHOD": method, "PATH_INFO": path, "HTTP_ORIGIN": origin,
               "CONTENT_TYPE": "application/json", "CONTENT_LENGTH": str(len(raw)),
               "wsgi.input": io.BytesIO(raw)}
        result = {}
        def start(status, headers):
            result.update(code=int(status.split()[0]), headers=dict(headers))
        body = b"".join(self.app(env, start))
        return result["code"], json.loads(body) if body else None, result["headers"]

    def test_anonymous_receipt_retry_and_admin_status(self):
        code, receipt, headers = self.call("/v1/reports", self.report)
        self.assertEqual(code, 201)
        self.assertEqual(headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertEqual(self.call("/v1/reports", self.report)[0], 200)
        self.assertEqual(self.call("/v1/reports", {**self.report, "note": "Different report"})[0], 409)
        stored = self.store.read(receipt["report_id"])
        self.assertNotIn("receipt_secret", stored["report"])
        tracking = {key: self.report[key] for key in ("report_id", "receipt_secret")}
        self.assertEqual(self.call("/v1/status", tracking)[1]["status"], "received")
        self.assertEqual(self.call("/v1/status", {**tracking, "receipt_secret": "b" * 64})[0], 404)
        self.assertNotIn("note", self.call("/v1/status", tracking)[1])
        self.assertNotIn("receipt_sha256", self.store.export(3)["reports"][0])
        self.store.transition(receipt["report_id"], "under_review", "Test triage")
        self.assertEqual(self.call("/v1/status", tracking)[1]["status"], "under_review")
        self.assertEqual(self.call("/v1/admin/reports", None, method="GET")[0], 404)

    def test_reject_outside_identity_and_origin(self):
        for report in ({**self.report, "location": [0, 0]},
                       {**self.report, "name": "not allowed"},
                       {**self.report, "privacy_confirmed": False}):
            self.assertEqual(self.call("/v1/reports", report)[0], 400)
        self.assertEqual(self.call("/v1/reports", self.report, "https://unrelated.example")[0], 403)
        self.assertEqual(self.store.export(3)["reports"], [])

    def test_metadata_and_conduct_images(self):
        def image(metadata=False):
            buffer = io.BytesIO()
            pixels = Image.new("RGB", (32, 32), (80, 80, 80))
            info = PngImagePlugin.PngInfo()
            if metadata:
                info.add_text("GPS", "synthetic metadata")
            pixels.save(buffer, format="PNG", pnginfo=info)
            data = buffer.getvalue()
            return {"mime": "image/png", "sha256": digest(data),
                    "data": base64.b64encode(data).decode(), "approved": True}
        self.assertEqual(self.call("/v1/reports", {**self.report, "image": image(True)})[0], 400)
        self.assertEqual(self.call("/v1/reports", {**self.report, "category": "S01", "image": image()})[0], 400)
        self.assertEqual(self.call("/v1/reports", {**self.report, "image": image()})[0], 201)

    def test_quota(self):
        for _ in range(3):
            self.assertEqual(self.call("/v1/reports", {**self.report, "report_id": str(uuid.uuid4())})[0], 201)
        self.assertEqual(self.call("/v1/reports", {**self.report, "report_id": str(uuid.uuid4())})[0], 503)


if __name__ == "__main__":
    unittest.main()
