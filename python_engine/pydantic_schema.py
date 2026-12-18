"""Strict Python financial schema validator, PII redactor, and field-conflict detector."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

SENSITIVE_SECRET_RE = re.compile(
    r"\b(?:cvv|cvc|pin|upi\s*pin|mpin|password|otp)\s*[:=\-]?\s*\d{3,8}\b",
    re.IGNORECASE,
)
LONG_ACCOUNT_RE = re.compile(r"\b(\d{10,18})\b")
DATE_ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
UNREADABLE_REF_RE = re.compile(r"(?:\?{2,}|X{5,}|\[unreadable\]|N/?A)", re.IGNORECASE)

ALLOWED_PROVENANCE_SOURCES = {
    "EMAIL_SUBJECT",
    "EMAIL_BODY",
    "PDF_TEXT",
    "OCR_PAGE",
    "EXCEL_CELL",
    "CSV_ROW",
    "DOCX_TABLE",
    "HUMAN_CORRECTION",
    "EXTERNAL_BANK_VERIFICATION",
}


def sanitize_sensitive_text(text: str) -> str:
    redacted = SENSITIVE_SECRET_RE.sub("[REDACTED_SECRET]", text or "")
    return LONG_ACCOUNT_RE.sub(lambda m: f"XXXX{m.group(1)[-4:]}", redacted)


def mask_account(acc: Any) -> str | None:
    if acc is None:
        return None
    s = str(acc).strip()
    if not s or s.lower() == "null":
        return None
    digits = re.sub(r"\D", "", s)
    if len(digits) >= 4:
        return f"XXXX{digits[-4:]}"
    return s[:60]


def normalize_nullable_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() in {"null", "none", "n/a", "na"}:
        return None
    return s


def clamp_confidence(val: Any) -> float:
    try:
        num = float(val)
    except (TypeError, ValueError):
        return 0.0
    if num > 1.0 and num <= 100.0:
        num = num / 100.0
    return round(min(1.0, max(0.0, num)), 4)


def validate_and_normalize_extraction(payload: dict[str, Any]) -> dict[str, Any]:
    raw = dict(payload.get("raw") or {})
    document_id = str(payload.get("documentId") or raw.get("document_id") or "")
    email_context = payload.get("emailContext") or {}

    validation_errors: list[str] = [
        str(e) for e in (raw.get("validation_errors") or []) if str(e).strip()
    ]
    missing_fields: list[str] = [
        str(f) for f in (raw.get("missing_fields") or []) if str(f).strip()
    ]

    for key in (
        "payer_name",
        "payee_name",
        "bank_name",
        "payment_method",
        "transaction_id",
        "utr_number",
        "upi_reference",
        "invoice_number",
        "payment_date",
        "payment_time",
        "payment_description",
    ):
        raw[key] = normalize_nullable_str(raw.get(key))

    raw["payer_account_masked"] = mask_account(raw.get("payer_account_masked"))
    raw["payee_account_masked"] = mask_account(raw.get("payee_account_masked"))

    # Exact Decimal monetary validation
    raw_amount = raw.get("amount")
    try:
        dec_amt = Decimal(str(raw_amount if raw_amount is not None else "0").replace(",", "").strip())
        if dec_amt < Decimal("0"):
            validation_errors.append("Negative payment amount detected.")
            dec_amt = Decimal("0.00")
        else:
            dec_amt = dec_amt.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        validation_errors.append("Unparseable payment amount.")
        dec_amt = Decimal("0.00")

    if dec_amt == Decimal("0.00") and "amount" not in missing_fields:
        missing_fields.append("amount")

    # Currency validation (3-letter ISO)
    currency = str(raw.get("currency") or "INR").strip().upper()
    if len(currency) != 3 or not currency.isalpha():
        validation_errors.append(f"Invalid currency code '{currency}'; defaulted to INR.")
        currency = "INR"

    # Unreadable Transaction ID / UTR check
    tx_id = raw.get("transaction_id")
    utr = raw.get("utr_number")
    if not tx_id and not utr and not raw.get("upi_reference"):
        if "transaction_reference" not in missing_fields:
            missing_fields.append("transaction_reference")
    for label, ref_val in (("transaction_id", tx_id), ("utr_number", utr)):
        if ref_val and (UNREADABLE_REF_RE.search(ref_val) or len(ref_val) < 4):
            validation_errors.append(f"Unreadable or truncated {label}: '{ref_val}'.")

    # Date format validation
    p_date = raw.get("payment_date")
    if p_date and not DATE_ISO_RE.match(p_date):
        validation_errors.append(f"Non-ISO payment_date format '{p_date}'.")

    # Check email context vs attachment amount conflict if email context supplied
    body_and_subj = f"{email_context.get('subject') or ''} {email_context.get('body') or ''}"
    if body_and_subj.strip() and dec_amt > Decimal("0.00"):
        money_matches = re.findall(r"(?:INR|Rs\.?|₹|\$|USD)\s*([\d,]+(?:\.\d{1,2})?)", body_and_subj, re.IGNORECASE)
        for m in money_matches:
            try:
                email_amt = Decimal(m.replace(",", "")).quantize(Decimal("0.01"))
                if email_amt > Decimal("0.00") and email_amt != dec_amt:
                    validation_errors.append(
                        f"Conflicting amount: Email text mentions {currency} {email_amt} while document states {currency} {dec_amt}."
                    )
                    break
            except (InvalidOperation, ValueError):
                pass

    ocr_conf = clamp_confidence(raw.get("ocr_confidence"))
    ext_conf = clamp_confidence(raw.get("extraction_confidence"))
    raw_text = sanitize_sensitive_text(str(raw.get("raw_text") or ""))

    normalized_prov: list[dict[str, Any]] = []
    for p in (raw.get("provenance") or []):
        if not isinstance(p, dict):
            continue
        src = str(p.get("source") or "OCR_PAGE").upper()
        if src not in ALLOWED_PROVENANCE_SOURCES:
            src = "OCR_PAGE"
        val = p.get("value")
        if val is not None and not isinstance(val, (str, int, float)):
            val = str(val)
        entry: dict[str, Any] = {
            "field": str(p.get("field") or "unknown"),
            "value": val,
            "source": src,
            "confidence": clamp_confidence(p.get("confidence")),
        }
        if p.get("pageOrRow") is not None:
            entry["pageOrRow"] = str(p.get("pageOrRow"))
        normalized_prov.append(entry)

    add_txs: list[dict[str, Any]] | None = None
    if isinstance(raw.get("additional_transactions"), list) and raw["additional_transactions"]:
        add_txs = []
        for idx, row in enumerate(raw["additional_transactions"]):
            if not isinstance(row, dict):
                continue
            try:
                r_amt = Decimal(str(row.get("amount") or "0").replace(",", "")).quantize(Decimal("0.01"))
            except (InvalidOperation, ValueError):
                r_amt = Decimal("0.00")
            add_txs.append(
                {
                    "payer_name": normalize_nullable_str(row.get("payer_name")),
                    "transaction_id": normalize_nullable_str(row.get("transaction_id")),
                    "utr_number": normalize_nullable_str(row.get("utr_number")),
                    "invoice_number": normalize_nullable_str(row.get("invoice_number")),
                    "payment_date": normalize_nullable_str(row.get("payment_date")),
                    "amount": float(max(Decimal("0.00"), r_amt)),
                    "currency": (str(row.get("currency") or currency).strip().upper()[:3] or "INR"),
                    "row_ref": str(row.get("row_ref") or f"row_{idx + 1}"),
                }
            )

    result: dict[str, Any] = {
        "document_id": document_id,
        "document_type": str(raw.get("document_type") or "UNSUPPORTED"),
        "payer_name": raw["payer_name"],
        "payee_name": raw["payee_name"],
        "payer_account_masked": raw["payer_account_masked"],
        "payee_account_masked": raw["payee_account_masked"],
        "bank_name": raw["bank_name"],
        "payment_method": raw["payment_method"],
        "transaction_id": tx_id,
        "utr_number": utr,
        "upi_reference": raw["upi_reference"],
        "invoice_number": raw["invoice_number"],
        "payment_date": p_date,
        "payment_time": raw["payment_time"],
        "amount": float(dec_amt),
        "currency": currency,
        "payment_description": raw["payment_description"],
        "ocr_confidence": ocr_conf,
        "extraction_confidence": ext_conf,
        "raw_text": raw_text,
        "missing_fields": list(dict.fromkeys(missing_fields)),
        "validation_errors": list(dict.fromkeys(validation_errors)),
        "provenance": normalized_prov,
    }
    if add_txs is not None:
        result["additional_transactions"] = add_txs
    return result
