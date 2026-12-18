export type RbacRole =
  | 'SUPER_ADMIN'
  | 'ORG_ADMIN'
  | 'FINANCE_MANAGER'
  | 'ACCOUNTANT'
  | 'AP_OFFICER'
  | 'AR_OFFICER'
  | 'PAYMENT_VERIFIER'
  | 'DEPT_MANAGER'
  | 'AUDITOR'
  | 'READ_ONLY';

export type PaymentStatus =
  | 'UPLOADED'
  | 'PROCESSING'
  | 'EXTRACTION_FAILED'
  | 'PENDING_VERIFICATION'
  | 'PENDING_REVIEW'
  | 'PENDING_APPROVAL'
  | 'VERIFIED'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'OVERPAID'
  | 'FAILED'
  | 'REJECTED'
  | 'DISPUTED'
  | 'REFUNDED'
  | 'CANCELLED';

export type ProvenanceSource =
  | 'EMAIL_SUBJECT'
  | 'EMAIL_BODY'
  | 'PDF_TEXT'
  | 'OCR_PAGE'
  | 'EXCEL_CELL'
  | 'CSV_ROW'
  | 'DOCX_TABLE'
  | 'HUMAN_CORRECTION'
  | 'EXTERNAL_BANK_VERIFICATION';

export type EmailClassification =
  | 'PAYMENT_CONFIRMATION'
  | 'PAYMENT_RECEIPT'
  | 'INVOICE_SUBMISSION'
  | 'REFUND_REQUEST'
  | 'BANK_STATEMENT'
  | 'PAYMENT_DISPUTE'
  | 'GENERAL_FINANCIAL'
  | 'UNRELATED';

export type WorkflowStatus =
  | 'RUNNING'
  | 'INTERRUPTED_REVIEW'
  | 'INTERRUPTED_APPROVAL'
  | 'COMPLETED'
  | 'FAILED'
  | 'DEAD_LETTER';

export interface FieldProvenance {
  field: string;
  value: string | number | null;
  source: ProvenanceSource;
  pageOrRow?: string;
  confidence: number;
}

export interface CorrectionEntry {
  field: string;
  originalValue: string | number | null;
  newValue: string | number | null;
  correctedBy: string;
  correctedAt: string;
  reason: string;
}

export interface ExtractedPaymentData {
  document_id: string;
  document_type: string;
  payer_name: string | null;
  payee_name: string | null;
  payer_account_masked: string | null;
  payee_account_masked: string | null;
  bank_name: string | null;
  payment_method: string | null;
  transaction_id: string | null;
  utr_number: string | null;
  upi_reference: string | null;
  invoice_number: string | null;
  payment_date: string | null;
  payment_time: string | null;
  amount: number;
  currency: string;
  payment_description: string | null;
  ocr_confidence: number;
  extraction_confidence: number;
  raw_text: string;
  missing_fields: string[];
  validation_errors: string[];
  provenance: FieldProvenance[];
  additional_transactions?: Array<{
    payer_name: string | null;
    transaction_id: string | null;
    utr_number: string | null;
    invoice_number: string | null;
    payment_date: string | null;
    amount: number;
    currency: string;
    row_ref: string;
  }>;
}

export interface WorkflowNodeEvent {
  node: string;
  status: 'COMPLETED' | 'INTERRUPTED' | 'SKIPPED' | 'FAILED' | 'RETRIED';
  timestamp: string;
  detail: string;
  durationMs?: number;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  ownerUid: string;
  currency: string;
  tier1Limit: number;
  tier2Limit: number;
  gmailConnected: boolean;
  gmailEmail?: string;
  gmailHistoryId?: string;
  gmailWatchExpiration?: string;
  lastSyncAt?: string;
  retentionDays: number;
  allowedSenders?: string;
  autoReplyEnabled: boolean;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  partyName: string;
  partyType: 'CUSTOMER' | 'VENDOR';
  department: string;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  currency: string;
  status: 'OPEN' | 'PARTIALLY_PAID' | 'PAID' | 'OVERPAID' | 'DISPUTED' | 'CANCELLED';
  dueDate: string;
  version: number;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BankTransactionRecord {
  id: string;
  transactionId: string;
  utrNumber: string;
  payerName: string;
  bankName: string;
  amount: number;
  currency: string;
  valueDate: string;
  status: 'SETTLED' | 'PENDING' | 'REVERSED' | 'FAILED';
  sourceFeed: string;
  ownerUid: string;
}

export interface DocumentRecord {
  id: string;
  documentId: string;
  filename: string;
  mimeType: string;
  sha256: string;
  fileSize: number;
  documentType: string;
  sourceChannel: 'WEB_UPLOAD' | 'GMAIL_WEBHOOK' | 'GMAIL_SYNC';
  emailId?: string;
  ocrConfidence: number;
  extractionConfidence: number;
  rawText: string;
  previewDataUrl?: string;
  status: string;
  version: number;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentAllocationItem {
  invoiceId: string;
  invoiceNumber: string;
  allocatedAmount: number;
  newOutstanding: number;
}

export interface PaymentRecord {
  id: string;
  documentId: string;
  invoiceId?: string;
  emailId?: string;
  payerName: string;
  payeeName: string;
  payerAccountMasked?: string;
  payeeAccountMasked?: string;
  bankName: string;
  paymentMethod: string;
  transactionId: string;
  utrNumber: string;
  upiReference?: string;
  invoiceNumber: string;
  paymentDate: string;
  paymentTime?: string;
  amount: number;
  allocatedAmount: number;
  currency: string;
  paymentDescription?: string;
  ocrConfidence: number;
  extractionConfidence: number;
  status: PaymentStatus;
  verificationEvidence?: string;
  reconciliationNote?: string;
  approvalStatus: 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED';
  workflowId: string;
  confirmationId?: string;
  provenanceJson?: string;
  correctionsJson?: string;
  allocationsJson?: string;
  version: number;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CounterpartyRecord {
  id: string;
  name: string;
  partyType: 'CUSTOMER' | 'VENDOR';
  gstin?: string;
  email?: string;
  phone?: string;
  department: string;
  currency: string;
  paymentTermsDays: number;
  creditLimit: number;
  status: 'ACTIVE' | 'INACTIVE';
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WorkflowExecutionRecord {
  id: string;
  workflowId: string;
  threadId: string;
  documentId: string;
  paymentId?: string;
  currentNode: string;
  status: WorkflowStatus;
  retryCount: number;
  humanApprovalStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  errorDetails?: string;
  nodeHistoryJson: string;
  checkpointJson?: string;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ApprovalRequestRecord {
  id: string;
  paymentId: string;
  workflowId: string;
  documentId: string;
  invoiceNumber?: string;
  payerName?: string;
  amount: number;
  currency: string;
  requiredRole: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedByUid: string;
  delegatedToEmail?: string;
  decidedByUid?: string;
  decidedByEmail?: string;
  decisionComment?: string;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface IngestedEmailRecord {
  id: string;
  gmailMessageId: string;
  gmailThreadId: string;
  sender: string;
  recipient?: string;
  subject: string;
  bodyPreview?: string;
  classification: EmailClassification;
  receivedAt: string;
  attachmentCount: number;
  matchedPaymentCount: number;
  processingStatus: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'NEEDS_REVIEW' | 'FAILED';
  correlationSummary?: string;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConfirmationSlipRecord {
  id: string;
  slipNumber: string;
  paymentId: string;
  invoiceNumber?: string;
  transactionId?: string;
  payerName?: string;
  amount: number;
  allocatedAmount: number;
  remainingBalance: number;
  currency: string;
  verificationToken: string;
  approvedByEmail: string;
  ownerUid: string;
  createdAt?: unknown;
}

export interface NotificationLogRecord {
  id: string;
  idempotencyKey: string;
  channel: 'GMAIL_REPLY' | 'EMAIL' | 'IN_APP';
  eventType: string;
  recipient: string;
  subject: string;
  status: 'PENDING' | 'SENT' | 'FAILED';
  paymentId?: string;
  ownerUid: string;
  createdAt?: unknown;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  correlationId: string;
  summary: string;
  ownerUid: string;
  createdAt?: unknown;
}
