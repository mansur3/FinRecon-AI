"""Automated unit & failure-mode tests for FinRecon AI Python precision modules."""

from __future__ import annotations

import base64
import unittest

from python_engine.decimal_recon import run_deterministic_reconciliation
from python_engine.doc_validator import validate_document_bytes, validate_file_command
from python_engine.email_correlator import correlate_email_documents, prescreen_email_deterministic
from python_engine.pydantic_schema import sanitize_sensitive_text, validate_and_normalize_extraction


class TestFinReconPythonEngine(unittest.TestCase):
    def test_exact_decimal_partial_and_split_invoice_allocation(self) -> None:
        invoices = [
            {
                "id": "inv_1",
                "invoiceNumber": "INV-2026-1001",
                "partyName": "Apex Logistics",
                "totalAmount": 100.10,
                "paidAmount": 0.0,
                "outstandingAmount": 100.10,
                "currency": "INR",
                "status": "OPEN",
            },
            {
                "id": "inv_2",
                "invoiceNumber": "INV-2026-1002",
                "partyName": "Apex Logistics",
                "totalAmount": 50.20,
                "paidAmount": 0.0,
                "outstandingAmount": 50.20,
                "currency": "INR",
                "status": "OPEN",
            },
        ]
        bank_txs = [
            {
                "id": "btx_1",
                "transactionId": "TXN-150",
                "utrNumber": "UTR15030",
                "amount": 150.30,
                "currency": "INR",
                "status": "SETTLED",
                "sourceFeed": "HDFC_FEED",
            }
        ]
        res = run_deterministic_reconciliation(
            {
                "extracted": {
                    "document_type": "NEFT_RECEIPT",
                    "payer_name": "Apex Logistics",
                    "amount": 150.30,
                    "currency": "INR",
                    "utr_number": "UTR15030",
                    "transaction_id": "TXN-150",
                    "ocr_confidence": 0.95,
                    "extraction_confidence": 0.94,
                    "validation_errors": [],
                },
                "documentSha256": "abc123",
                "existingPayments": [],
                "existingDocumentHashes": [],
                "invoices": invoices,
                "bankTransactions": bank_txs,
                "splitTargets": [
                    {"invoiceId": "inv_1", "amount": 100.10},
                    {"invoiceId": "inv_2", "amount": 50.20},
                ],
                "orgPolicy": {"tier1Limit": 10000, "tier2Limit": 100000},
            }
        )
        self.assertTrue(res["verifiedByBankFeed"])
        self.assertEqual(res["recommendedStatus"], "PAID")
        self.assertEqual(res["allocatedAmount"], 150.30)
        self.assertEqual(len(res["allocations"]), 2)

    def test_refund_tracked_independently_and_no_self_verification(self) -> None:
        res = run_deterministic_reconciliation(
            {
                "extracted": {
                    "document_type": "REFUND_RECEIPT",
                    "payer_name": "Acme",
                    "amount": 120000,
                    "currency": "INR",
                    "utr_number": "UTR_REFUND_1",
                    "ocr_confidence": 0.96,
                    "extraction_confidence": 0.95,
                    "validation_errors": [],
                },
                "documentSha256": "hash_refund",
                "existingPayments": [],
                "existingDocumentHashes": [],
                "invoices": [],
                "bankTransactions": [],
                "orgPolicy": {"tier1Limit": 10000, "tier2Limit": 100000},
            }
        )
        self.assertFalse(res["verifiedByBankFeed"])
        self.assertEqual(res["recommendedStatus"], "PENDING_APPROVAL")
        self.assertEqual(res["requiredApprovalRole"], "FINANCE_MANAGER + ORG_ADMIN")

    def test_pii_redaction_and_email_amount_conflict_detection(self) -> None:
        cleaned = sanitize_sensitive_text("Account 12345678901234 UPI PIN: 4512 CVV 991")
        self.assertNotIn("4512", cleaned)
        self.assertNotIn("991", cleaned)
        self.assertIn("XXXX1234", cleaned)

        validated = validate_and_normalize_extraction(
            {
                "documentId": "doc_1",
                "raw": {
                    "document_type": "UPI_SCREENSHOT",
                    "amount": 25000,
                    "currency": "INR",
                    "transaction_id": "TXN998811",
                    "payment_date": "2026-12-18",
                    "ocr_confidence": 92,
                    "extraction_confidence": 0.91,
                },
                "emailContext": {
                    "subject": "Payment of INR 24,000 for INV-1001",
                    "body": "Attached screenshot.",
                },
            }
        )
        self.assertEqual(validated["ocr_confidence"], 0.92)
        self.assertTrue(
            any("Conflicting amount" in err for err in validated["validation_errors"])
        )

    def test_malicious_executable_corrupted_pdf_and_csv_parsing(self) -> None:
        exe_check = validate_document_bytes(b"MZ\x90\x00evil", "slip.pdf", "application/pdf")
        self.assertFalse(exe_check["valid"])

        corrupt_pdf = validate_document_bytes(b"NOT_A_PDF_HEADER", "bad.pdf", "application/pdf")
        self.assertFalse(corrupt_pdf["valid"])

        csv_b64 = base64.b64encode(b"Date;UTR;Amount\n2026-12-18;HDFC991;25000.00\n").decode("ascii")
        csv_res = validate_file_command(
            {"base64": csv_b64, "filename": "stmt.csv", "mimeType": "text/csv"}
        )
        self.assertTrue(csv_res["valid"])
        self.assertEqual(csv_res["csvRows"][0]["cells"]["UTR"], "HDFC991")

    def test_email_correlator_prevents_double_counting_repeated_utr(self) -> None:
        pre = prescreen_email_deterministic({"subject": "Lunch tomorrow?", "body": "Hi", "attachmentNames": []})
        self.assertTrue(pre["skipLlm"])

        corr = correlate_email_documents(
            {
                "classification": "PAYMENT_RECEIPT",
                "attachments": [
                    {
                        "filename": "bank_slip.pdf",
                        "workflow": {
                            "extracted": {
                                "utr_number": "HDFCR520261218",
                                "invoice_number": "INV-1001",
                                "amount": 25000,
                            }
                        },
                    },
                    {
                        "filename": "upi_screenshot_duplicate.png",
                        "workflow": {
                            "extracted": {
                                "utr_number": "HDFCR520261218",
                                "invoice_number": "INV-1001",
                                "amount": 25000,
                            }
                        },
                    },
                ],
            }
        )
        self.assertEqual(corr["distinctPaymentCount"], 1)
        self.assertEqual(corr["dedupedTotalAmount"], 25000.0)
        self.assertEqual(corr["contradictions"], [])


if __name__ == "__main__":
    unittest.main()
