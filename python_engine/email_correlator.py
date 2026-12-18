"""Deterministic Email Classification pre-screener & Multi-Document Correlation Agent in Python."""

from __future__ import annotations

import re
from decimal import Decimal
from typing import Any


FINANCIAL_KEYWORDS_RE = re.compile(
    r"\b(utr|neft|rtgs|imps|upi|payment|receipt|remittance|invoice|inv[-\s]?\d+|txnid|transaction|bank|refund|statement|credited|debited|paid)\b",
    re.IGNORECASE,
)


def prescreen_email_deterministic(payload: dict[str, Any]) -> dict[str, Any]:
    subject = str(payload.get("subject") or "")
    body = str(payload.get("body") or "")
    attachments = payload.get("attachmentNames") or []
    combined = f"{subject} {body} {' '.join(str(a) for a in attachments)}"

    has_signal = bool(FINANCIAL_KEYWORDS_RE.search(combined))
    if not has_signal and not attachments:
        return {
            "skipLlm": True,
            "classification": "UNRELATED",
            "confidence": 0.94,
            "rationale": "Python deterministic pre-filter: no financial signals or attachments found.",
        }

    # Heuristic hint when obvious
    lower = combined.lower()
    hint = "GENERAL_FINANCIAL"
    if "refund" in lower or "reversal" in lower:
        hint = "REFUND_REQUEST"
    elif "dispute" in lower or "mismatch" in lower:
        hint = "PAYMENT_DISPUTE"
    elif "statement" in lower:
        hint = "BANK_STATEMENT"
    elif "confirmation" in lower:
        hint = "PAYMENT_CONFIRMATION"
    elif "receipt" in lower or "utr" in lower or "neft" in lower or "imps" in lower:
        hint = "PAYMENT_RECEIPT"
    elif "invoice" in lower:
        hint = "INVOICE_SUBMISSION"

    return {
        "skipLlm": False,
        "heuristicHint": hint,
        "hasFinancialSignal": has_signal,
    }


def correlate_email_documents(payload: dict[str, Any]) -> dict[str, Any]:
    """Correlate multiple attachments in one email without double-counting repeated UTRs."""
    attachments = payload.get("attachments") or []
    classification = str(payload.get("classification") or "GENERAL_FINANCIAL")
    rationale = str(payload.get("rationale") or "")

    unique_utrs: dict[str, list[dict[str, Any]]] = {}
    unique_invoices: set[str] = set()
    contradictions: list[str] = []
    deduped_total = Decimal("0.00")
    seen_payment_keys: set[str] = set()

    processed_count = 0
    for att in attachments:
        wf = att.get("workflow") or {}
        ext = wf.get("extracted")
        if not ext:
            continue
        processed_count += 1
        utr = (ext.get("utr_number") or "").strip().upper()
        tx_id = (ext.get("transaction_id") or "").strip().upper()
        inv = (ext.get("invoice_number") or "").strip().upper()
        amt = Decimal(str(ext.get("amount") or "0")).quantize(Decimal("0.01"))

        if inv:
            unique_invoices.add(inv)

        group_key = utr or tx_id or f"DOC_{att.get('filename', processed_count)}_{amt}"
        if utr:
            unique_utrs.setdefault(utr, []).append({"filename": att.get("filename"), "amount": amt, "invoice": inv})

        if group_key in seen_payment_keys:
            # Same UTR/Transaction attached twice across multiple files (e.g. bank slip + screenshot)
            prev_entries = unique_utrs.get(utr, [])
            if prev_entries and any(e["amount"] != amt for e in prev_entries):
                contradictions.append(
                    f"Contradictory amounts across attachments for reference {group_key}."
                )
        else:
            seen_payment_keys.add(group_key)
            deduped_total += amt

    if not attachments:
        summary = f"No attachments. Classified as {classification} ({rationale})."
    else:
        summary = (
            f"Python correlator: {len(attachments)} attachment(s), {len(seen_payment_keys)} distinct payment(s) "
            f"(deduped total {float(deduped_total):.2f}), {len(unique_invoices)} invoice ref(s)."
        )
        if contradictions:
            summary += f" Exceptions: {'; '.join(contradictions)}"

    return {
        "distinctPaymentCount": len(seen_payment_keys),
        "uniqueUtrCount": len(unique_utrs),
        "uniqueInvoiceRefs": sorted(unique_invoices),
        "dedupedTotalAmount": float(deduped_total),
        "contradictions": contradictions,
        "correlationSummary": summary,
    }
