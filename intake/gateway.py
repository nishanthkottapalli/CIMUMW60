"""Minimal WSGI JSON API. Serve behind HTTPS and an abuse-limiting proxy.

There are deliberately no remote administrative endpoints.
"""
import json
import os
from http import HTTPStatus

from .policy import MAX_BODY, canonical, load_boundary, report_id, require, validate_submission
from .store import CapacityError, ConflictError, Store


class Gateway:
    def __init__(self, store, ward, origin):
        self.store = store
        self.ward = ward
        self.origin = origin

    def __call__(self, env, start_response):
        origin = env.get("HTTP_ORIGIN")
        method = env["REQUEST_METHOD"]
        path = env.get("PATH_INFO", "")
        headers = [("Content-Type", "application/json; charset=utf-8"),
                   ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"),
                   ("Vary", "Origin")]
        if origin == self.origin:
            headers += [("Access-Control-Allow-Origin", self.origin),
                        ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
                        ("Access-Control-Allow-Headers", "Content-Type"),
                        ("Access-Control-Max-Age", "300")]

        def reply(code, value=None):
            body = canonical(value) if value is not None else b""
            start_response(f"{code} {HTTPStatus(code).phrase}",
                           headers + [("Content-Length", str(len(body)))])
            return [body]

        if path not in {"/v1/health", "/v1/reports", "/v1/status"}:
            return reply(404, {"error": "Not found"})
        if origin is not None and origin != self.origin:
            return reply(403, {"error": "Origin not allowed"})
        if method == "OPTIONS":
            return reply(204) if origin == self.origin else reply(403, {"error": "Origin required"})
        if path == "/v1/health" and method == "GET":
            return reply(200, {"schema": "cimumw60.intake-health.v1", "accepting": True})
        if method != "POST" or path == "/v1/health":
            return reply(405, {"error": "Method not allowed"})

        # Origin checking is not authentication or spam prevention. The proxy
        # must enforce request/concurrency limits; the disk store also has caps.
        if origin != self.origin:
            return reply(403, {"error": "Origin required"})
        if env.get("CONTENT_TYPE", "").split(";")[0].lower() != "application/json":
            return reply(415, {"error": "JSON required"})
        try:
            length = int(env.get("CONTENT_LENGTH") or "0")
            if not 0 < length <= MAX_BODY:
                return reply(413, {"error": "Report exceeds the permitted size"})
            raw = env["wsgi.input"].read(length)
            require(len(raw) == length, "Incomplete request")
            value = json.loads(raw)
            if path == "/v1/reports":
                report = validate_submission(value, self.ward)
                receipt, created = self.store.submit(report, value["receipt_secret"])
                return reply(201 if created else 200, receipt)
            require(isinstance(value, dict) and set(value) == {"report_id", "receipt_secret"},
                    "Invalid tracking request")
            receipt = self.store.status(report_id(value["report_id"]), value["receipt_secret"])
            return reply(200, receipt) if receipt else reply(404, {"error": "Report or tracking code not found"})
        except CapacityError:
            return reply(503, {"error": "Intake is temporarily full. Try again later."})
        except ConflictError:
            return reply(409, {"error": "Report reference conflict"})
        except (ValueError, TypeError, KeyError, UnicodeError, OverflowError, RecursionError):
            return reply(400, {"error": "Invalid report or tracking request. Check category, ward location, time and evidence."})
        except Exception:
            # Never log body, token, coordinates or untrusted exception text.
            return reply(500, {"error": "Intake unavailable"})


def create_app():
    return Gateway(
        Store(os.environ["CIMUMW60_DATA_DIR"]),
        load_boundary(os.environ["CIMUMW60_BOUNDARY_FILE"]),
        os.environ["CIMUMW60_PUBLIC_ORIGIN"],
    )
