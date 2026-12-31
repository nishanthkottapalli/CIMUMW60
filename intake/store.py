"""Single-server private JSON spool. All writes use an advisory file lock."""
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hmac
import json
import os
from pathlib import Path
import tempfile

from .policy import canonical, digest, report_id, receipt_secret, require

TRANSITIONS = {
    "received": {"under_review", "not_actionable"},
    "under_review": {"recorded", "not_actionable"},
    "recorded": {"closed"},
    "not_actionable": set(),
    "closed": set(),
}


def now():
    return datetime.now(timezone.utc).isoformat()


class CapacityError(Exception):
    pass


class ConflictError(Exception):
    pass


class Store:
    def __init__(self, directory, max_reports=5000, max_bytes=2 * 1024**3):
        self.directory = Path(directory).resolve()
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        if self.directory.stat().st_mode & 0o077:
            raise ValueError("Intake directory must be private (0700)")
        self.max_reports = max_reports
        self.max_bytes = max_bytes

    @contextmanager
    def lock(self):
        with (self.directory / ".lock").open("a+") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(lock, fcntl.LOCK_UN)

    def path(self, identifier):
        return self.directory / (report_id(identifier) + ".json")

    def read(self, identifier):
        path = self.path(identifier)
        if not path.is_file() or path.is_symlink():
            return None
        return json.loads(path.read_text(encoding="utf-8"))

    def write(self, path, record):
        fd, temporary = tempfile.mkstemp(prefix=".report-", dir=self.directory)
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(canonical(record))
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary, path)
            dirfd = os.open(self.directory, os.O_DIRECTORY)
            try:
                os.fsync(dirfd)
            finally:
                os.close(dirfd)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)

    @staticmethod
    def receipt(record):
        return {"report_id": record["report"]["report_id"],
                "status": record["history"][-1]["status"],
                "received_at": record["received_at"]}

    def submit(self, report, secret):
        identifier = report["report_id"]
        secret_hash = digest(bytes.fromhex(receipt_secret(secret)))
        content_hash = digest(canonical(report))
        with self.lock():
            existing = self.read(identifier)
            if existing:
                if not hmac.compare_digest(existing["receipt_sha256"], secret_hash):
                    raise ConflictError()
                if not hmac.compare_digest(existing["report_sha256"], content_hash):
                    raise ConflictError()
                return self.receipt(existing), False
            received = now()
            record = {
                "report": report, "receipt_sha256": secret_hash,
                "report_sha256": content_hash, "received_at": received,
                "history": [{"status": "received", "at": received}]
            }
            paths = list(self.directory.glob("*.json"))
            if (len(paths) >= self.max_reports or
                    sum(p.stat().st_size for p in paths) + len(canonical(record)) > self.max_bytes):
                raise CapacityError()
            self.write(self.path(identifier), record)
            return self.receipt(record), True

    def status(self, identifier, secret):
        secret_hash = digest(bytes.fromhex(receipt_secret(secret)))
        with self.lock():
            record = self.read(identifier)
            if not record or not hmac.compare_digest(record["receipt_sha256"], secret_hash):
                return None
            return self.receipt(record)

    def export(self, limit):
        require(1 <= limit <= 100, "Export 1–100 reports")
        with self.lock():
            reports = []
            total = 0
            for path in sorted(self.directory.glob("*.json"), key=lambda p: p.stat().st_mtime):
                record = self.read(path.stem)
                if not record or record["history"][-1]["status"] not in {"received", "under_review"}:
                    continue
                item = {"report": record["report"], "received_at": record["received_at"]}
                size = len(canonical(item))
                if total + size > 100 * 1024**2:
                    break
                reports.append(item)
                total += size
                if len(reports) >= limit:
                    break
            return {"schema": "cimumw60.admin-intake.v1", "reports": reports}

    def transition(self, identifier, status, reason):
        require(isinstance(reason, str) and 1 <= len(reason.strip()) <= 500,
                "A private operator reason is required")
        with self.lock():
            record = self.read(identifier)
            require(record is not None, "Report not found")
            previous = record["history"][-1]["status"]
            require(status in TRANSITIONS[previous], "Illegal receipt transition")
            record["history"].append({"status": status, "at": now(), "reason": reason})
            self.write(self.path(identifier), record)
            return self.receipt(record)
