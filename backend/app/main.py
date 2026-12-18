"""FinRecon AI — Production FastAPI Application Entrypoint."""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, generate_latest
from pydantic import BaseModel

from backend.app.integrations.gmail.pipeline import GmailWebhookHandler
from backend.app.workers.celery_app import sync_gmail_history_task
from python_engine.decimal_recon import reconcile_payment
from python_engine.doc_validator import validate_and_preprocess_bytes
from python_engine.pydantic_schema import validate_extracted_payload

REQUEST_COUNTER = Counter("finrecon_api_requests_total", "Total FinRecon FastAPI requests", ["endpoint"])

app = FastAPI(title="FinRecon AI Enterprise API", version="1.0.0")


class ReconRequest(BaseModel):
    extracted: Dict[str, Any]
    documentSha256: str = ""
    existingPayments: List[Dict[str, Any]] = []
    existingDocumentHashes: List[str] = []
    invoices: List[Dict[str, Any]] = []
    bankTransactions: List[Dict[str, Any]] = []
    orgPolicy: Dict[str, Any] = {"tier1Limit": 10000, "tier2Limit": 100000}
    splitTargets: Optional[List[Dict[str, Any]]] = None


@app.get("/api/v1/health")
def health() -> Dict[str, str]:
    return {"status": "ok", "service": "FinRecon AI FastAPI"}


@app.get("/metrics")
def prometheus_metrics() -> Response:
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


@app.post("/api/v1/documents/validate")
async def validate_uploaded_document(file: UploadFile = File(...)) -> Dict[str, Any]:
    REQUEST_COUNTER.labels(endpoint="validate_document").inc()
    raw = await file.read()
    return validate_and_preprocess_bytes(raw, file.filename or "document", file.content_type or "application/octet-stream")


@app.post("/api/v1/reconciliation/run")
def run_reconciliation(req: ReconRequest) -> Dict[str, Any]:
    REQUEST_COUNTER.labels(endpoint="reconciliation_run").inc()
    validated = validate_extracted_payload(req.extracted)
    recon = reconcile_payment(
        extracted=validated,
        doc_sha256=req.documentSha256,
        existing_payments=req.existingPayments,
        existing_hashes=req.existingDocumentHashes,
        invoices=req.invoices,
        bank_transactions=req.bankTransactions,
        org_policy=req.orgPolicy,
        split_targets=req.splitTargets,
    )
    return {"reconciliation": recon}


@app.post("/api/v1/integrations/gmail/webhook", status_code=202)
def gmail_pubsub_webhook(payload: Dict[str, Any]) -> Dict[str, Any]:
    REQUEST_COUNTER.labels(endpoint="gmail_webhook").inc()
    try:
        parsed = GmailWebhookHandler.parse_pubsub_push(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    org_id = os.getenv("DEFAULT_ORG_ID", "default_org")
    sync_gmail_history_task.delay(org_id, parsed["emailAddress"], parsed["historyId"])
    return {"accepted": True, **parsed, "status": "ENQUEUED_HISTORY_SYNC"}
