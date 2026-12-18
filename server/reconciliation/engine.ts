import { metricsStore, runPythonTaskSync } from '../pythonBridge.ts';
import type {
  BankTransactionRecord,
  ExtractedPaymentData,
  InvoiceRecord,
  PaymentRecord,
  PaymentStatus,
} from '../../src/types/finrecon.ts';

export function toMinorUnits(amount: number): number {
  return Math.round((Number(amount) || 0) * 100);
}

export function fromMinorUnits(minor: number): number {
  return Math.round(minor) / 100;
}

export interface AllocationTarget {
  invoiceId: string;
  amount?: number;
}

export interface InvoiceAllocationResult {
  invoiceId: string;
  invoiceNumber: string;
  allocatedAmount: number;
  newOutstanding: number;
}

export interface ReconciliationResult {
  engine?: string;
  isDuplicate: boolean;
  duplicateReason?: string;
  matchedInvoice?: InvoiceRecord;
  matchedBankTx?: BankTransactionRecord;
  verifiedByBankFeed: boolean;
  recommendedStatus: PaymentStatus;
  allocatedAmount: number;
  invoiceNewPaidAmount: number;
  invoiceNewOutstanding: number;
  invoiceNewStatus: InvoiceRecord['status'];
  allocations?: InvoiceAllocationResult[];
  requiresHumanReview: boolean;
  requiresApproval: boolean;
  requiredApprovalRole: string;
  reasons: string[];
  note: string;
}

export function runDeterministicReconciliation(params: {
  extracted: ExtractedPaymentData;
  documentSha256: string;
  existingPayments: PaymentRecord[];
  existingDocumentHashes: string[];
  invoices: InvoiceRecord[];
  bankTransactions: BankTransactionRecord[];
  orgPolicy: {
    tier1Limit: number;
    tier2Limit: number;
  };
  splitTargets?: AllocationTarget[];
}): ReconciliationResult {
  metricsStore.reconciliationRuns += 1;
  const result = runPythonTaskSync<ReconciliationResult>('reconcile', params);
  if (
    result.isDuplicate ||
    result.requiresHumanReview ||
    ['DISPUTED', 'OVERPAID', 'FAILED', 'REJECTED'].includes(result.recommendedStatus)
  ) {
    metricsStore.reconciliationExceptions += 1;
  }
  return result;
}
