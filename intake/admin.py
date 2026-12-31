"""Run on the private intake host over authenticated SSH, never on Pages."""
import argparse
import json
import os
from pathlib import Path
from .store import Store


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", default=os.environ.get("CIMUMW60_DATA_DIR"))
    actions = parser.add_subparsers(dest="action", required=True)
    export = actions.add_parser("export")
    export.add_argument("--out", required=True)
    export.add_argument("--limit", type=int, default=50)
    status = actions.add_parser("status")
    status.add_argument("report_id")
    status.add_argument("state")
    status.add_argument("--reason", required=True)
    args = parser.parse_args()
    if not args.directory:
        parser.error("Set the private intake directory")
    store = Store(args.directory)
    if args.action == "export":
        # Exclusive creation and restrictive permissions; download using SFTP.
        value = store.export(args.limit)
        fd = os.open(Path(args.out), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(value, handle, ensure_ascii=False, separators=(",", ":"))
        print("Exported", len(value["reports"]), "unreviewed submissions")
    else:
        print(store.transition(args.report_id, args.state, args.reason)["status"])


if __name__ == "__main__":
    main()
