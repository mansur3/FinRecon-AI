"""Deterministic financial reconciliation engine using exact Decimal arithmetic."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any


TWO_PLACES = Decimal("0.01")


def to_decimal(value: Any, default: str = "0.00") -> Decimal:
    if value is None or value == "":
        return Decimal(default)
    try:
        cleaned = str(value).replace(",", "").strip()
        return Decimal(cleaned).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        return Decimal(default)


def to_float(dec: Decimal) -> float:
    return float(dec.quantize(TWO_PLACES, rounding=ROUND_HALF_UP))


def run_deterministic_reconciliation(payload: dict[str, Any]) -> dict[str, Any]:
    extracted = payload.get("extracted") or {}
    document_sha256 = str(payload.get("documentSha256") or "")
    existing_payments = payload.get("existingPayments") or []
    existing_hashes = set(str(h) for h in (payload.get("existingDocumentHashes") or []))
    invoices = payload.get("invoices") or []
    bank_transactions = payload.get("bankTransactions") or []
    org_policy = payload.get("orgPolicy") or {}
    tier1_limit = to_decimal(org_policy.get("tier1Limit", 10000), "10000.00")
    tier2_limit = to_decimal(org_policy.get("tier2Limit", 100000), "100000.00")
    split_targets = payload.get("splitTargets") or []

    reasons: list[str] = []
    amount = to_decimal(extracted.get("amount"), "0.00")
    currency = str(extracted.get("currency") or "INR").strip().upper()[:3] or "INR"
    utr = (extracted.get("utr_number") or "").strip()
    tx_id = (extracted.get("transaction_id") or "").strip()
    inv_num = (extracted.get("invoice_number") or "").strip()
    payer_name = (extracted.get("payer_name") or "").strip()
    doc_type = str(extracted.get("document_type") or "").upper()
    ocr_conf = float(extracted.get("ocr_confidence") or 0.0)
    ext_conf = float(extracted.get("extraction_confidence") or 0.0)
    validation_errors = extracted.get("validation_errors") or []

    # 1. Duplicate Detection (SHA-256, UTR, Transaction ID)
    is_duplicate = False
    duplicate_reason: str | None = None

    if document_sha256 and document_sha256 in existing_hashes:
        is_duplicate = True
        duplicate_reason = (
            f"Exact file checksum (SHA-256: {document_sha256[:12]}...) already ingested."
        )
    elif utr:
        utr_lower = utr.lower()
        for p in existing_payments:
            if (
                str(p.get("utrNumber") or "").strip().lower() == utr_lower
                and str(p.get("status") or "") not in {"REJECTED", "CANCELLED"}
            ):
                is_duplicate = True
                duplicate_reason = f"Duplicate UTR reference detected: {utr}."
                break
    if not is_duplicate and tx_id:
        tx_lower = tx_id.lower()
        for p in existing_payments:
            if (
                str(p.get("transactionId") or "").strip().lower() == tx_lower
                and str(p.get("status") or "") not in {"REJECTED", "CANCELLED"}
            ):
                is_duplicate = True
                duplicate_reason = f"Duplicate Transaction ID detected: {tx_id}."
                break

    if is_duplicate and duplicate_reason:
        reasons.append(duplicate_reason)

    # 2. Invoice Matching (explicit invoice_number first, then open payer fuzzy match)
    matched_invoice: dict[str, Any] | None = None
    if inv_num:
        target = inv_num.lower()
        for inv in invoices:
            if str(inv.get("invoiceNumber") or "").strip().lower() == target:
                matched_invoice = inv
                break

    if matched_invoice is None and payer_name:
        payer_lower = payer_name.lower()
        for inv in invoices:
            inv_status = str(inv.get("status") or "OPEN")
            party = str(inv.get("partyName") or "").lower()
            if inv_status not in {"PAID", "CANCELLED"} and party and (
                party in payer_lower or payer_lower in party
            ):
                matched_invoice = inv
                break

    if matched_invoice is None and not split_targets:
        reasons.append("No matching open invoice found for invoice number or payer identity.")

    # 3. Trusted Bank Settlement Verification (Slip alone NEVER self-verifies)
    matched_bank_tx: dict[str, Any] | None = None
    for tx in bank_transactions:
        tx_status = str(tx.get("status") or "")
        tx_utr = str(tx.get("utrNumber") or "").strip().lower()
        tx_ref = str(tx.get("transactionId") or "").strip().lower()
        utr_match = bool(utr and tx_utr and tx_utr == utr.lower())
        ref_match = bool(tx_id and tx_ref and tx_ref == tx_id.lower())
        if utr_match or ref_match:
            if tx_status == "SETTLED":
                matched_bank_tx = tx
                break
            elif tx_status in {"REVERSED", "FAILED"}:
                matched_bank_tx = tx
                reasons.append(
                    f"Bank feed reports transaction {tx.get('transactionId')} is {tx_status}."
                )
                break

    verified_by_bank_feed = False
    if matched_bank_tx and str(matched_bank_tx.get("status")) == "SETTLED":
        bank_amt = to_decimal(matched_bank_tx.get("amount"), "0.00")
        bank_cur = str(matched_bank_tx.get("currency") or "INR").strip().upper()
        if bank_amt == amount and bank_cur == currency:
            verified_by_bank_feed = True
        else:
            reasons.append(
                f"Amount/currency discrepancy: Slip reports {currency} {amount} vs Bank feed {bank_cur} {bank_amt}."
            )
    elif not matched_bank_tx:
        reasons.append(
            "Awaiting trusted bank statement or payment gateway settlement confirmation."
        )

    # 4. Confidence & Required Field Checks
    low_confidence = ocr_conf < 0.78 or ext_conf < 0.78
    if low_confidence:
        reasons.append(
            f"Low extraction confidence (OCR {round(ocr_conf * 100)}%, AI {round(ext_conf * 100)}%)."
        )
    if validation_errors or amount <= Decimal("0.00"):
        reasons.append("Missing or invalid required payment fields.")

    # 5. Exact Decimal Financial Allocation (Formula: Outstanding = Invoice - Allocated Verified Payments)
    allocated_amount = Decimal("0.00")
    inv_new_paid = to_decimal(matched_invoice.get("paidAmount") if matched_invoice else 0)
    inv_new_outstanding = to_decimal(
        matched_invoice.get("outstandingAmount") if matched_invoice else 0
    )
    inv_new_status = str(matched_invoice.get("status") if matched_invoice else "OPEN")
    recommended_status = "PENDING_VERIFICATION"
    allocations: list[dict[str, Any]] = []

    is_refund_doc = "REFUND" in doc_type or "CREDIT_NOTE" in doc_type

    if matched_bank_tx and str(matched_bank_tx.get("status")) in {"REVERSED", "FAILED"}:
        recommended_status = (
            "FAILED" if matched_bank_tx.get("status") == "FAILED" else "DISPUTED"
        )
    elif is_duplicate:
        recommended_status = "DISPUTED"
    elif low_confidence or amount <= Decimal("0.00"):
        recommended_status = "PENDING_REVIEW"
    elif is_refund_doc:
        recommended_status = "REFUNDED" if verified_by_bank_feed else "PENDING_APPROVAL"
        reasons.append("Refund/Credit Note tracked independently from positive collections.")
    elif split_targets:
        remaining_payment = amount
        for target in split_targets:
            if remaining_payment <= Decimal("0.00"):
                break
            inv_obj = next(
                (i for i in invoices if i.get("id") == target.get("invoiceId")), None
            )
            if not inv_obj:
                continue
            requested = to_decimal(target.get("amount"), "0.00")
            open_bal = max(Decimal("0.00"), to_decimal(inv_obj.get("outstandingAmount")))
            alloc = min(remaining_payment, requested if requested > Decimal("0.00") else open_bal, open_bal)
            if alloc > Decimal("0.00"):
                allocations.append(
                    {
                        "invoiceId": inv_obj.get("id"),
                        "invoiceNumber": inv_obj.get("invoiceNumber"),
                        "allocatedAmount": to_float(alloc),
                        "newOutstanding": to_float(open_bal - alloc),
                    }
                )
                allocated_amount += alloc
                remaining_payment -= alloc
        if remaining_payment > Decimal("0.00"):
            recommended_status = "OVERPAID"
            reasons.append(
                f"Unallocated advance/overpayment surplus of {currency} {remaining_payment}."
            )
        else:
            recommended_status = "PAID" if verified_by_bank_feed else "PENDING_APPROVAL"
    elif matched_invoice is not None:
        total_amt = to_decimal(matched_invoice.get("totalAmount"), "0.00")
        already_paid = to_decimal(matched_invoice.get("paidAmount"), "0.00")
        outstanding = to_decimal(matched_invoice.get("outstandingAmount"), "0.00")

        if amount < outstanding:
            allocated_amount = amount
            inv_new_paid = already_paid + amount
            inv_new_outstanding = total_amt - inv_new_paid
            inv_new_status = "PARTIALLY_PAID"
            recommended_status = "PARTIALLY_PAID" if verified_by_bank_feed else "PENDING_APPROVAL"
            reasons.append(
                f"Partial payment: {currency} {allocated_amount} allocated; remaining balance {currency} {inv_new_outstanding}."
            )
        elif amount == outstanding:
            allocated_amount = amount
            inv_new_paid = already_paid + amount
            inv_new_outstanding = Decimal("0.00")
            inv_new_status = "PAID"
            recommended_status = "VERIFIED" if verified_by_bank_feed else "PENDING_APPROVAL"
        else:
            allocated_amount = max(Decimal("0.00"), outstanding)
            excess = amount - allocated_amount
            inv_new_paid = already_paid + amount
            inv_new_outstanding = total_amt - inv_new_paid
            inv_new_status = "OVERPAID"
            recommended_status = "OVERPAID"
            reasons.append(
                f"Overpayment detected: excess of {currency} {excess} above outstanding balance."
            )

        allocations.append(
            {
                "invoiceId": matched_invoice.get("id"),
                "invoiceNumber": matched_invoice.get("invoiceNumber"),
                "allocatedAmount": to_float(allocated_amount),
                "newOutstanding": to_float(inv_new_outstanding),
            }
        )
    else:
        # Unmatched / Advance payment
        recommended_status = "PENDING_APPROVAL" if verified_by_bank_feed else "PENDING_VERIFICATION"

    # 6. Configurable Multi-Tier RBAC Approval Policy
    if amount > tier2_limit:
        required_role = "FINANCE_MANAGER + ORG_ADMIN"
    elif amount > tier1_limit:
        required_role = "FINANCE_MANAGER"
    else:
        required_role = "ACCOUNTANT"

    requires_human_review = low_confidence or is_duplicate or amount <= Decimal("0.00")
    requires_approval = (
        not verified_by_bank_feed
        or is_duplicate
        or (matched_invoice is None and not split_targets)
        or recommended_status in {"OVERPAID", "PARTIALLY_PAID", "FAILED", "DISPUTED"}
        or amount > Decimal("0.00")
    )

    note = (
        " ".join(reasons)
        if reasons
        else f"Matched {matched_invoice.get('invoiceNumber')} and verified against bank feed ({matched_bank_tx.get('transactionId')})."
    )

    return {
        "engine": "python-3.11-decimal",
        "isDuplicate": is_duplicate,
        "duplicateReason": duplicate_reason,
        "matchedInvoice": matched_invoice,
        "matchedBankTx": matched_bank_tx,
        "verifiedByBankFeed": verified_by_bank_feed,
        "recommendedStatus": recommended_status,
        "allocatedAmount": to_float(allocated_amount),
        "invoiceNewPaidAmount": to_float(inv_new_paid),
        "invoiceNewOutstanding": to_float(inv_new_outstanding),
        "invoiceNewStatus": inv_new_status,
        "allocations": allocations,
        "requiresHumanReview": requires_human_review,
        "requiresApproval": requires_approval,
        "requiredApprovalRole": required_role,
        "reasons": reasons,
        "note": note,
    }
