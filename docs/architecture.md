# FinRecon AI — Enterprise Architecture

## 1. Python 3.11 Precision Core (`python_engine/`)
All accuracy-critical calculations and validations execute deterministically in Python 3.11 without floating-point arithmetic:
- `decimal_recon.py`: `decimal.Decimal` (`ROUND_HALF_UP`) exact reconciliation supporting single-invoice allocation, multi-invoice `splitTargets` allocation, advance/partial/overpayment rules, trusted bank feed evidence matching, SHA-256 & UTR duplicate guards, non-settled bank reversal flags, and tiered RBAC policy routing (`TIER1` Accountant, `TIER2` Finance Manager, above `ORG_ADMIN`).
- `doc_validator.py`: Magic-byte verification, PE/ELF/Mach-O quarantine, ZIP bomb & VBA macro inspection, Ghostscript PDF page inspection, ImageMagick `-auto-orient -deskew` preprocessing, CSV delimiter sniffing, and OOXML `.docx` paragraph/table extraction.
- `pydantic_schema.py`: Monetary sanitization, ISO 4217 currency validation, unreadable UTR flagging, CVV/PIN/OTP/password redaction, account masking, and email vs attachment contradiction detection.
- `email_correlator.py`: Deterministic financial email screening and multi-attachment deduplication across repeated slips or combined payment schedules.

## 2. Checkpointed Workflows & Enterprise Multi-Tenancy
- **Live Cloud Runtime**: React 19 SPA + Express TypeScript API bridging synchronous/asynchronous Python 3.11 execution (`server/pythonBridge.ts`) + Firebase Auth + Multi-tenant Firestore ledger (`orgs/{orgId}/...`) with optimistic version concurrency (`version`).
- **Self-Hosted Enterprise Stack (`backend/`)**: FastAPI + SQLAlchemy 2.0 `Numeric(18,2)` PostgreSQL models + Alembic migrations + LangGraph `PostgresSaver` checkpointing + Celery/Redis workers + Prometheus `/metrics`.
