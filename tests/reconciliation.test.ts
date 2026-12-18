import assert from 'node:assert/strict';
import test from 'node:test';
import { runDeterministicReconciliation } from '../server/reconciliation/engine.ts';
import { validateFileBuffer, sanitizeSensitiveText } from '../server/ocr/documentProcessor.ts';
import { parsePubSubPushPayload } from '../server/integrations/gmailService.ts';

const baseInvoices = [
  {
    id: 'inv_1',
    invoiceNumber: 'INV-2026-1001',
    partyName: 'Apex Logistics Pvt Ltd',
    partyType: 'CUSTOMER' as const,
    department: 'Sales',
    totalAmount: 25000,
    paidAmount: 0,
    outstandingAmount: 25000,
    currency: 'INR',
    status: 'OPEN' as const,
    dueDate: '2026-12-30',
    version: 1,
    ownerUid: 'u1',
  },
];

const baseBank = [
  {
    id: 'tx_1',
    transactionId: 'TXN-991042',
    utrNumber: 'UTR991042',
    payerName: 'Apex Logistics Pvt Ltd',
    bankName: 'HDFC Bank',
    amount: 25000,
    currency: 'INR',
    valueDate: '2026-12-18',
    status: 'SETTLED' as const,
    sourceFeed: 'HDFC_FEED',
    ownerUid: 'u1',
  },
];

test('Exact invoice match + bank settlement verifies payment and clears balance', () => {
  const res = runDeterministicReconciliation({
    extracted: {
      document_id: 'doc_1',
      document_type: 'NEFT_RECEIPT',
      payer_name: 'Apex Logistics Pvt Ltd',
      payee_name: 'Org',
      payer_account_masked: 'XXXX1234',
      payee_account_masked: 'XXXX9999',
      bank_name: 'HDFC Bank',
      payment_method: 'NEFT',
      transaction_id: 'TXN-991042',
      utr_number: 'UTR991042',
      upi_reference: null,
      invoice_number: 'INV-2026-1001',
      payment_date: '2026-12-18',
      payment_time: null,
      amount: 25000,
      currency: 'INR',
      payment_description: null,
      ocr_confidence: 0.95,
      extraction_confidence: 0.94,
      raw_text: 'NEFT 25000 UTR991042',
      missing_fields: [],
      validation_errors: [],
      provenance: [],
    },
    documentSha256: 'abc123def4567890',
    existingPayments: [],
    existingDocumentHashes: [],
    invoices: baseInvoices,
    bankTransactions: baseBank,
    orgPolicy: { tier1Limit: 10000, tier2Limit: 100000 },
  });

  assert.equal(res.verifiedByBankFeed, true);
  assert.equal(res.recommendedStatus, 'VERIFIED');
  assert.equal(res.invoiceNewOutstanding, 0);
  assert.equal(res.invoiceNewStatus, 'PAID');
  assert.equal(res.requiredApprovalRole, 'FINANCE_MANAGER');
});

test('Uploaded slip without matching bank transaction never self-verifies', () => {
  const res = runDeterministicReconciliation({
    extracted: {
      document_id: 'doc_2',
      document_type: 'UPI_SCREENSHOT',
      payer_name: 'Apex Logistics Pvt Ltd',
      payee_name: null,
      payer_account_masked: null,
      payee_account_masked: null,
      bank_name: 'SBI',
      payment_method: 'UPI',
      transaction_id: 'TXN-UNSETTLED',
      utr_number: 'UTRUNSETTLED',
      upi_reference: null,
      invoice_number: 'INV-2026-1001',
      payment_date: '2026-12-18',
      payment_time: null,
      amount: 10000,
      currency: 'INR',
      payment_description: null,
      ocr_confidence: 0.9,
      extraction_confidence: 0.9,
      raw_text: 'UPI 10000',
      missing_fields: [],
      validation_errors: [],
      provenance: [],
    },
    documentSha256: 'xyz123def4567890',
    existingPayments: [],
    existingDocumentHashes: [],
    invoices: baseInvoices,
    bankTransactions: baseBank,
    orgPolicy: { tier1Limit: 10000, tier2Limit: 100000 },
  });

  assert.equal(res.verifiedByBankFeed, false);
  assert.equal(res.recommendedStatus, 'PENDING_APPROVAL');
  assert.equal(res.invoiceNewStatus, 'PARTIALLY_PAID');
  assert.equal(res.invoiceNewOutstanding, 15000);
});

test('Duplicate UTR is flagged as DISPUTED', () => {
  const res = runDeterministicReconciliation({
    extracted: {
      document_id: 'doc_3',
      document_type: 'NEFT_RECEIPT',
      payer_name: 'Apex Logistics Pvt Ltd',
      payee_name: null,
      payer_account_masked: null,
      payee_account_masked: null,
      bank_name: 'HDFC Bank',
      payment_method: 'NEFT',
      transaction_id: 'TXN-991042',
      utr_number: 'UTR991042',
      upi_reference: null,
      invoice_number: 'INV-2026-1001',
      payment_date: '2026-12-18',
      payment_time: null,
      amount: 25000,
      currency: 'INR',
      payment_description: null,
      ocr_confidence: 0.92,
      extraction_confidence: 0.92,
      raw_text: 'UTR991042',
      missing_fields: [],
      validation_errors: [],
      provenance: [],
    },
    documentSha256: 'newchecksum123456',
    existingPayments: [
      {
        id: 'pay_prev',
        documentId: 'doc_1',
        payerName: 'Apex Logistics Pvt Ltd',
        payeeName: 'Org',
        bankName: 'HDFC',
        paymentMethod: 'NEFT',
        transactionId: 'TXN-991042',
        utrNumber: 'UTR991042',
        invoiceNumber: 'INV-2026-1001',
        paymentDate: '2026-12-18',
        amount: 25000,
        allocatedAmount: 25000,
        currency: 'INR',
        ocrConfidence: 0.95,
        extractionConfidence: 0.95,
        status: 'VERIFIED',
        approvalStatus: 'APPROVED',
        workflowId: 'wf_1',
        version: 1,
        ownerUid: 'u1',
      },
    ],
    existingDocumentHashes: [],
    invoices: baseInvoices,
    bankTransactions: baseBank,
    orgPolicy: { tier1Limit: 10000, tier2Limit: 100000 },
  });

  assert.equal(res.isDuplicate, true);
  assert.equal(res.recommendedStatus, 'DISPUTED');
});

test('Malicious executable or script upload is rejected and sensitive PINs are redacted', () => {
  const exeCheck = validateFileBuffer(Buffer.from('4d5a9000', 'hex'), 'receipt.pdf', 'application/pdf');
  assert.equal(exeCheck.valid, false);

  const scriptCheck = validateFileBuffer(Buffer.from('<script>alert(1)</script>'), 'slip.png', 'image/png');
  assert.equal(scriptCheck.valid, false);

  const sanitized = sanitizeSensitiveText('Account 1234567890123456 UPI PIN: 4829 CVV 991');
  assert.equal(sanitized.includes('4829'), false);
  assert.equal(sanitized.includes('991'), false);
  assert.equal(sanitized.includes('XXXX3456'), true);
});

test('Pub/Sub push notification Base64URL payload decodes cleanly', () => {
  const encoded = Buffer.from(JSON.stringify({ emailAddress: 'fin@org.com', historyId: '987654' })).toString(
    'base64url',
  );
  const parsed = parsePubSubPushPayload({ message: { data: encoded, messageId: 'm1' } });
  assert.equal(parsed.emailAddress, 'fin@org.com');
  assert.equal(parsed.historyId, '987654');
});

test('Multi-invoice splitTargets allocation reconciles exactly via Python Decimal bridge', () => {
  const multiInvoices = [
    ...baseInvoices,
    {
      id: 'inv_2',
      invoiceNumber: 'INV-2026-1002',
      partyName: 'Apex Logistics Pvt Ltd',
      partyType: 'CUSTOMER' as const,
      department: 'Sales',
      totalAmount: 10000,
      paidAmount: 0,
      outstandingAmount: 10000,
      currency: 'INR',
      status: 'OPEN' as const,
      dueDate: '2026-12-30',
      version: 1,
      ownerUid: 'u1',
    },
  ];

  const multiBank = [
    {
      id: 'tx_split',
      transactionId: 'TXN-SPLIT-35000',
      utrNumber: 'UTRSPLIT35000',
      payerName: 'Apex Logistics Pvt Ltd',
      bankName: 'HDFC Bank',
      amount: 35000,
      currency: 'INR',
      valueDate: '2026-12-18',
      status: 'SETTLED' as const,
      sourceFeed: 'HDFC_FEED',
      ownerUid: 'u1',
    },
  ];

  const res = runDeterministicReconciliation({
    extracted: {
      document_id: 'doc_split',
      document_type: 'NEFT_RECEIPT',
      payer_name: 'Apex Logistics Pvt Ltd',
      payee_name: 'Org',
      payer_account_masked: null,
      payee_account_masked: null,
      bank_name: 'HDFC Bank',
      payment_method: 'NEFT',
      transaction_id: 'TXN-SPLIT-35000',
      utr_number: 'UTRSPLIT35000',
      upi_reference: null,
      invoice_number: null,
      payment_date: '2026-12-18',
      payment_time: null,
      amount: 35000,
      currency: 'INR',
      payment_description: null,
      ocr_confidence: 0.96,
      extraction_confidence: 0.95,
      raw_text: 'NEFT 35000 split',
      missing_fields: [],
      validation_errors: [],
      provenance: [],
    },
    documentSha256: 'splitsha256abcdef',
    existingPayments: [],
    existingDocumentHashes: [],
    invoices: multiInvoices,
    bankTransactions: multiBank,
    orgPolicy: { tier1Limit: 10000, tier2Limit: 100000 },
    splitTargets: [
      { invoiceId: 'inv_1', amount: 25000 },
      { invoiceId: 'inv_2', amount: 10000 },
    ],
  });

  assert.equal(res.verifiedByBankFeed, true);
  assert.equal(res.recommendedStatus, 'PAID');
  assert.equal(res.allocatedAmount, 35000);
  assert.equal(res.allocations?.length, 2);
});

