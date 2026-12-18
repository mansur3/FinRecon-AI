import crypto from 'node:crypto';
import { processUniversalDocument, computeSha256 } from '../ocr/documentProcessor.ts';
import { runDeterministicReconciliation, type ReconciliationResult } from '../reconciliation/engine.ts';
import type {
  BankTransactionRecord,
  ExtractedPaymentData,
  InvoiceRecord,
  PaymentRecord,
  WorkflowNodeEvent,
  WorkflowStatus,
} from '../../src/types/finrecon.ts';

export interface WorkflowCheckpointState {
  workflowId: string;
  threadId: string;
  documentId: string;
  sha256: string;
  currentNode: string;
  status: WorkflowStatus;
  retryCount: number;
  maxRetries: number;
  humanApprovalStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  extracted: ExtractedPaymentData | null;
  reconciliation: ReconciliationResult | null;
  nodeHistory: WorkflowNodeEvent[];
  errorDetails?: string;
}

export async function executeDocumentWorkflow(params: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  existingPayments: PaymentRecord[];
  existingDocumentHashes: string[];
  invoices: InvoiceRecord[];
  bankTransactions: BankTransactionRecord[];
  orgPolicy: { tier1Limit: number; tier2Limit: number };
  emailContext?: { subject?: string; body?: string; sender?: string };
}): Promise<WorkflowCheckpointState> {
  const workflowId = `wf_${crypto.randomBytes(6).toString('hex')}`;
  const threadId = `thr_${crypto.randomBytes(6).toString('hex')}`;
  const documentId = `doc_${crypto.randomBytes(6).toString('hex')}`;
  const sha256 = computeSha256(params.buffer);
  const nodeHistory: WorkflowNodeEvent[] = [];

  const recordStep = (
    node: string,
    status: WorkflowNodeEvent['status'],
    detail: string,
    startTime: number,
  ) => {
    nodeHistory.push({
      node,
      status,
      timestamp: new Date().toISOString(),
      detail,
      durationMs: Date.now() - startTime,
    });
  };

  let extracted: ExtractedPaymentData | null = null;
  let retryCount = 0;
  const maxRetries = 2;

  // Node 1-4: DocumentClassification -> OCRProcessing -> AIDataExtraction -> SchemaValidation (bounded retry loop)
  while (retryCount <= maxRetries) {
    const t0 = Date.now();
    try {
      recordStep('DocumentClassification', 'COMPLETED', `Validated ${params.filename} (${params.mimeType})`, t0);
      const tOcr = Date.now();
      extracted = await processUniversalDocument({
        buffer: params.buffer,
        filename: params.filename,
        mimeType: params.mimeType,
        documentId,
        emailContext: params.emailContext,
      });
      recordStep(
        'OCRProcessing',
        'COMPLETED',
        `OCR confidence ${(extracted.ocr_confidence * 100).toFixed(0)}%`,
        tOcr,
      );
      recordStep(
        'AIDataExtraction',
        'COMPLETED',
        `Extracted ${extracted.currency} ${extracted.amount.toFixed(2)} (${extracted.document_type})`,
        tOcr,
      );
      recordStep(
        'SchemaValidation',
        'COMPLETED',
        extracted.missing_fields.length
          ? `Validated with missing fields: ${extracted.missing_fields.join(', ')}`
          : 'All required payment fields validated.',
        tOcr,
      );
      break;
    } catch (err) {
      retryCount += 1;
      const msg = err instanceof Error ? err.message : String(err);
      recordStep('AIDataExtraction', 'RETRIED', `Attempt ${retryCount} failed: ${msg}`, t0);
      if (retryCount > maxRetries) {
        return {
          workflowId,
          threadId,
          documentId,
          sha256,
          currentNode: 'DeadLetterQueue',
          status: 'DEAD_LETTER',
          retryCount,
          maxRetries,
          humanApprovalStatus: 'NONE',
          extracted: null,
          reconciliation: null,
          nodeHistory,
          errorDetails: msg,
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * retryCount));
    }
  }

  if (!extracted) {
    return {
      workflowId,
      threadId,
      documentId,
      sha256,
      currentNode: 'DeadLetterQueue',
      status: 'FAILED',
      retryCount,
      maxRetries,
      humanApprovalStatus: 'NONE',
      extracted: null,
      reconciliation: null,
      nodeHistory,
      errorDetails: 'Extraction failed without structured payload.',
    };
  }

  // Node 5-8: DuplicateDetection -> InvoiceMatching -> PaymentVerification -> FinancialReconciliation
  const tRecon = Date.now();
  const recon = runDeterministicReconciliation({
    extracted,
    documentSha256: sha256,
    existingPayments: params.existingPayments,
    existingDocumentHashes: params.existingDocumentHashes,
    invoices: params.invoices,
    bankTransactions: params.bankTransactions,
    orgPolicy: params.orgPolicy,
  });

  recordStep(
    'DuplicateDetection',
    recon.isDuplicate ? 'INTERRUPTED' : 'COMPLETED',
    recon.isDuplicate ? recon.duplicateReason || 'Duplicate detected' : 'No duplicate UTR, TxID, or checksum.',
    tRecon,
  );
  recordStep(
    'InvoiceMatching',
    'COMPLETED',
    recon.matchedInvoice
      ? `Matched invoice ${recon.matchedInvoice.invoiceNumber} (${recon.matchedInvoice.partyName})`
      : 'No open invoice matched automatically.',
    tRecon,
  );
  recordStep(
    'PaymentVerification',
    'COMPLETED',
    recon.verifiedByBankFeed
      ? `Verified against settled bank transaction ${recon.matchedBankTx?.transactionId}`
      : 'Not yet verified against bank feed — requires human/bank verification.',
    tRecon,
  );
  recordStep('FinancialReconciliation', 'COMPLETED', recon.note, tRecon);

  // Node 9: Human-in-the-loop Interrupt
  const status: WorkflowStatus = recon.requiresHumanReview ? 'INTERRUPTED_REVIEW' : 'INTERRUPTED_APPROVAL';
  recordStep(
    'HumanApproval',
    'INTERRUPTED',
    `Paused at HumanApproval (${recon.requiredApprovalRole}) awaiting authorized finance sign-off.`,
    Date.now(),
  );

  return {
    workflowId,
    threadId,
    documentId,
    sha256,
    currentNode: 'HumanApproval',
    status,
    retryCount,
    maxRetries,
    humanApprovalStatus: 'PENDING',
    extracted,
    reconciliation: recon,
    nodeHistory,
  };
}
