"""CLI JSON router invoked by server.ts via python3 -m python_engine.cli <command>."""

from __future__ import annotations

import json
import sys

from python_engine.decimal_recon import run_deterministic_reconciliation
from python_engine.doc_validator import validate_file_command
from python_engine.email_correlator import correlate_email_documents, prescreen_email_deterministic
from python_engine.pydantic_schema import validate_and_normalize_extraction


COMMANDS = {
    "reconcile": run_deterministic_reconciliation,
    "validate_doc": validate_file_command,
    "validate_extraction": validate_and_normalize_extraction,
    "prescreen_email": prescreen_email_deterministic,
    "correlate_email": correlate_email_documents,
}


def main() -> int:
    if len(sys.argv) < 2 or sys.argv[1] not in COMMANDS:
        sys.stderr.write(f"Unknown command. Available: {', '.join(COMMANDS.keys())}\n")
        return 2

    cmd = sys.argv[1]
    raw_input = sys.stdin.read()
    payload = json.loads(raw_input) if raw_input.strip() else {}
    result = COMMANDS[cmd](payload)
    sys.stdout.write(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
