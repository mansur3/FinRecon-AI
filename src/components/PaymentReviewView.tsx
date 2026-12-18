import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, AlertTriangle, Save, FileText, Split, RotateCcw } from 'lucide-react';
import type {
  BankTransactionRecord,
  CorrectionEntry,
  DocumentRecord,
  FieldProvenance,
  InvoiceRecord,
  PaymentAllocationItem,
  PaymentRecord,
  WorkflowExecutionRecord,
  WorkflowNodeEvent,
} from '../types/finrecon';

interface PaymentReviewViewProps {
  payments: PaymentRecord[];
  documents: DocumentRecord[];
  workflows: WorkflowExecutionRecord[];
  invoices: InvoiceRecord[];
  bankTransactions: BankTransactionRecord[];
  selectedPaymentId: string | null;
  onSelectPayment: (id: string) => void;
  onSaveCorrection: (
    payment: PaymentRecord,
    updates: {
      payerName: string;
      invoiceNumber: string;
      transactionId: string;
      utrNumber: string;
      paymentDate: string;
      amount: number;
      paymentMethod: string;
    },
    reason: string,
  ) => Promise<void>;
  onAllocateSplitInvoices: (
    payment: PaymentRecord,
    allocations: Array<{ invoiceId: string; amount: number }>,
    reason: string,
  ) => Promise<void>;
  onRecordReversalOrRefund: (
    payment: PaymentRecord,
    actionType: 'REFUNDED' | 'CANCELLED',
    reason: string,
  ) => Promise<void>;
}

export const PaymentReviewView: React.FC<PaymentReviewViewProps> = ({
  payments,
  documents,
  workflows,
  invoices,
  bankTransactions,
  selectedPaymentId,
  onSelectPayment,
  onSaveCorrection,
  onAllocateSplitInvoices,
  onRecordReversalOrRefund,
}) => {
  const activePayment = useMemo(
    () => payments.find((p) => p.id === selectedPaymentId) || payments[0] || null,
    [payments, selectedPaymentId],
  );

  const activeDoc = useMemo(
    () => (activePayment ? documents.find((d) => d.documentId === activePayment.documentId) || null : null),
    [activePayment, documents],
  );

  const activeWorkflow = useMemo(
    () => (activePayment ? workflows.find((w) => w.workflowId === activePayment.workflowId) || null : null),
    [activePayment, workflows],
  );

  const [payerName, setPayerName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [utrNumber, setUtrNumber] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [amount, setAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const [splitAmounts, setSplitAmounts] = useState<Record<string, string>>({});
  const [splitReason, setSplitReason] = useState('');
  const [splitPreviewNote, setSplitPreviewNote] = useState<string | null>(null);
  const [isAllocating, setIsAllocating] = useState(false);

  const [reversalReason, setReversalReason] = useState('');
  const [isReversing, setIsReversing] = useState(false);

  useEffect(() => {
    if (!activePayment) return;
    setPayerName(activePayment.payerName || '');
    setInvoiceNumber(activePayment.invoiceNumber || '');
    setTransactionId(activePayment.transactionId || '');
    setUtrNumber(activePayment.utrNumber || '');
    setPaymentDate(activePayment.paymentDate || '');
    setAmount(String(activePayment.amount ?? 0));
    setPaymentMethod(activePayment.paymentMethod || '');
    setReason('');
    setSaveFeedback(null);
    setSplitAmounts({});
    setSplitReason('');
    setSplitPreviewNote(null);
    setReversalReason('');
  }, [activePayment?.id]);

  const provenance: FieldProvenance[] = useMemo(() => {
    try {
      return activePayment?.provenanceJson ? JSON.parse(activePayment.provenanceJson) : [];
    } catch {
      return [];
    }
  }, [activePayment]);

  const corrections: CorrectionEntry[] = useMemo(() => {
    try {
      return activePayment?.correctionsJson ? JSON.parse(activePayment.correctionsJson) : [];
    } catch {
      return [];
    }
  }, [activePayment]);

  const recordedAllocations: PaymentAllocationItem[] = useMemo(() => {
    try {
      return activePayment?.allocationsJson ? JSON.parse(activePayment.allocationsJson) : [];
    } catch {
      return [];
    }
  }, [activePayment]);

  const nodeHistory: WorkflowNodeEvent[] = useMemo(() => {
    try {
      return activeWorkflow?.nodeHistoryJson ? JSON.parse(activeWorkflow.nodeHistoryJson) : [];
    } catch {
      return [];
    }
  }, [activeWorkflow]);

  const openInvoices = useMemo(
    () => invoices.filter((inv) => inv.status !== 'CANCELLED' && inv.outstandingAmount > 0),
    [invoices],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePayment) return;
    if (!reason.trim()) {
      setSaveFeedback('Please provide an audit reason before saving OCR corrections.');
      return;
    }
    setIsSaving(true);
    setSaveFeedback(null);
    try {
      await onSaveCorrection(
        activePayment,
        {
          payerName: payerName.trim(),
          invoiceNumber: invoiceNumber.trim(),
          transactionId: transactionId.trim(),
          utrNumber: utrNumber.trim(),
          paymentDate: paymentDate.trim(),
          amount: Number(amount) || 0,
          paymentMethod: paymentMethod.trim(),
        },
        reason.trim(),
      );
      setReason('');
      setSaveFeedback('Correction saved, original values preserved, and Python reconciliation re-evaluated.');
    } catch (err) {
      setSaveFeedback(err instanceof Error ? err.message : 'Failed to save correction.');
    } finally {
      setIsSaving(false);
    }
  };

  const selectedSplitTargets = useMemo(
    () =>
      Object.entries(splitAmounts)
        .map(([invoiceId, val]) => ({ invoiceId, amount: Number(val) || 0 }))
        .filter((x) => x.amount > 0),
    [splitAmounts],
  );

  const handlePreviewSplit = async () => {
    if (!activePayment || selectedSplitTargets.length === 0) {
      setSplitPreviewNote('Enter positive amounts on at least one open invoice first.');
      return;
    }
    try {
      const res = await fetch('/api/v1/reconciliation/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          extracted: {
            document_id: activePayment.documentId,
            document_type: activeDoc?.documentType || 'PAYMENT_RECEIPT',
            payer_name: payerName,
            payee_name: activePayment.payeeName,
            bank_name: activePayment.bankName,
            payment_method: paymentMethod,
            transaction_id: transactionId,
            utr_number: utrNumber,
            invoice_number: invoiceNumber,
            payment_date: paymentDate,
            amount: Number(amount) || activePayment.amount,
            currency: activePayment.currency,
            ocr_confidence: activePayment.ocrConfidence,
            extraction_confidence: activePayment.extractionConfidence,
            raw_text: activeDoc?.rawText || '',
            missing_fields: [],
            validation_errors: [],
            provenance: [],
          },
          documentSha256: activeDoc?.sha256 || '',
          existingPayments: payments.filter((p) => p.id !== activePayment.id),
          existingDocumentHashes: [],
          invoices,
          bankTransactions,
          splitTargets: selectedSplitTargets,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Preview failed');
      setSplitPreviewNote(
        `Python Decimal Engine: ${data.reconciliation.recommendedStatus} — ${data.reconciliation.note}`,
      );
    } catch (err) {
      setSplitPreviewNote(err instanceof Error ? err.message : 'Unable to preview split.');
    }
  };

  const handleCommitSplit = async () => {
    if (!activePayment || selectedSplitTargets.length === 0) {
      setSplitPreviewNote('Allocate at least one open invoice before committing.');
      return;
    }
    if (!splitReason.trim()) {
      setSplitPreviewNote('Provide an audit reason for multi-invoice allocation.');
      return;
    }
    setIsAllocating(true);
    setSplitPreviewNote(null);
    try {
      await onAllocateSplitInvoices(activePayment, selectedSplitTargets, splitReason.trim());
      setSplitAmounts({});
      setSplitReason('');
      setSplitPreviewNote('Multi-invoice split allocation committed transactionally.');
    } catch (err) {
      setSplitPreviewNote(err instanceof Error ? err.message : 'Split allocation failed.');
    } finally {
      setIsAllocating(false);
    }
  };

  const handleReversal = async (actionType: 'REFUNDED' | 'CANCELLED') => {
    if (!activePayment) return;
    if (!reversalReason.trim()) {
      setSaveFeedback(`Audit reason is mandatory to record ${actionType}.`);
      return;
    }
    setIsReversing(true);
    try {
      await onRecordReversalOrRefund(activePayment, actionType, reversalReason.trim());
      setReversalReason('');
      setSaveFeedback(`Non-destructive ${actionType} recorded and invoice balance restored.`);
    } finally {
      setIsReversing(false);
    }
  };

  if (payments.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center dark:bg-slate-900 dark:border-slate-800 space-y-2">
        <FileText className="w-8 h-8 text-slate-400 mx-auto" />
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          No Extracted Payment Slips Yet
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Upload a payment slip in Document Center or ingest emails in Gmail Ingestion to review OCR extractions side by side.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Payment Selector Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3 overflow-x-auto dark:bg-slate-900 dark:border-slate-800">
        <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">Select Payment:</span>
        {payments.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelectPayment(p.id)}
            className={`px-3 py-1.5 text-xs rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activePayment?.id === p.id
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            <span className="font-medium">{p.payerName}</span>
            <span className="mx-1.5 opacity-50">·</span>
            <span className="font-mono tabular-nums">{p.currency} {p.amount.toFixed(2)}</span>
          </button>
        ))}
      </div>

      {activePayment && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left: Original Document & Raw OCR Text */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 dark:bg-slate-900 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Source Document Preview
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {activeDoc?.filename || activePayment.documentId} · {activeDoc?.documentType}
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                OCR {Math.round(activePayment.ocrConfidence * 100)}%
              </span>
            </div>

            {activeDoc?.previewDataUrl ? (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-950 flex items-center justify-center max-h-80">
                <img
                  src={activeDoc.previewDataUrl}
                  alt={activeDoc.filename}
                  referrerPolicy="no-referrer"
                  className="max-h-80 object-contain"
                />
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 bg-slate-50 dark:bg-slate-950 text-xs text-slate-500">
                Visual thumbnail unavailable for non-image or large file ({activeDoc?.mimeType || 'document'}). Verbatim
                extracted text is preserved below.
              </div>
            )}

            <div className="space-y-1.5 flex-1">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Verbatim OCR / Document Text
              </p>
              <pre className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-64 overflow-y-auto">
                {activeDoc?.rawText || 'No raw OCR text captured.'}
              </pre>
            </div>
          </div>

          {/* Right: Structured Fields, Provenance & Correction Form */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5 dark:bg-slate-900 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Extracted Payment Record &amp; Reconciliation
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {activePayment.id} · v{activePayment.version} · {activePayment.status} · Approval:{' '}
                  {activePayment.approvalStatus}
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                AI Conf: {Math.round(activePayment.extractionConfidence * 100)}%
              </span>
            </div>

            {activePayment.reconciliationNote && (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-300">
                <span className="font-semibold">Reconciliation Assessment: </span>
                {activePayment.reconciliationNote}
                {activePayment.verificationEvidence && (
                  <span className="block mt-1 font-mono text-emerald-700 dark:text-emerald-400">
                    Evidence: {activePayment.verificationEvidence}
                  </span>
                )}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Payer Name
                  </label>
                  <input
                    type="text"
                    value={payerName}
                    onChange={(e) => setPayerName(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Invoice Number
                  </label>
                  <input
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    UTR Reference
                  </label>
                  <input
                    type="text"
                    value={utrNumber}
                    onChange={(e) => setUtrNumber(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Transaction ID
                  </label>
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Amount ({activePayment.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Payment Date &amp; Method
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      placeholder="YYYY-MM-DD"
                      className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      placeholder="NEFT/UPI"
                      className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center pt-1">
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Mandatory audit reason for OCR override / correction…"
                  className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving…' : 'Save & Re-Reconcile'}</span>
                </button>
              </div>
              {saveFeedback && <p className="text-xs text-teal-700 dark:text-teal-400">{saveFeedback}</p>}
            </form>

            {/* Non-destructive Refund / Payment Reversal */}
            {activePayment.status !== 'REFUNDED' && activePayment.status !== 'CANCELLED' && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Non-Destructive Refund / Reversal</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={reversalReason}
                    onChange={(e) => setReversalReason(e.target.value)}
                    placeholder="Reason for refund, chargeback, or bank reversal…"
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={isReversing}
                    onClick={() => handleReversal('REFUNDED')}
                    className="px-3 py-1.5 text-xs font-medium border border-amber-300 text-amber-800 rounded-lg hover:bg-amber-50 cursor-pointer dark:border-amber-800 dark:text-amber-300"
                  >
                    Mark Refunded
                  </button>
                  <button
                    type="button"
                    disabled={isReversing}
                    onClick={() => handleReversal('CANCELLED')}
                    className="px-3 py-1.5 text-xs font-medium border border-red-300 text-red-700 rounded-lg hover:bg-red-50 cursor-pointer dark:border-red-800 dark:text-red-400"
                  >
                    Cancel / Reverse
                  </button>
                </div>
              </div>
            )}

            {/* Field-Level Extraction Provenance & Correction History */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Extraction Provenance</h4>
                <div className="space-y-1 max-h-36 overflow-y-auto text-[11px]">
                  {provenance.length === 0 ? (
                    <p className="text-slate-500">No field provenance entries.</p>
                  ) : (
                    provenance.map((prov, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800"
                      >
                        <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                          {prov.field} = {String(prov.value ?? 'null')}
                        </span>
                        <span className="font-mono text-slate-500 shrink-0">
                          {prov.source} {prov.pageOrRow ? `(${prov.pageOrRow})` : ''}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Human Correction History</h4>
                <div className="space-y-1 max-h-36 overflow-y-auto text-[11px]">
                  {corrections.length === 0 ? (
                    <p className="text-slate-500">Original OCR values unmodified.</p>
                  ) : (
                    corrections.map((c, idx) => (
                      <div key={idx} className="py-1 border-b border-slate-100 dark:border-slate-800">
                        <p className="font-mono text-slate-800 dark:text-slate-200">
                          {c.field}: {String(c.originalValue)} → {String(c.newValue)}
                        </p>
                        <p className="text-slate-500">
                          {c.correctedBy} · {c.reason}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Invoice Split Allocation Panel */}
      {activePayment && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 dark:bg-slate-900 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Split className="w-4 h-4 text-teal-600" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Multi-Invoice Split Allocation ({activePayment.currency} {activePayment.amount.toFixed(2)})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Allocate a single lump-sum remittance across multiple open customer or vendor invoices using Python Decimal precision.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
              Currently Allocated: {activePayment.currency} {(activePayment.allocatedAmount || 0).toFixed(2)}
            </span>
          </div>

          {recordedAllocations.length > 0 && (
            <div className="p-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-xs space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-200">Recorded Split Ledger:</p>
              <div className="flex flex-wrap gap-3 font-mono">
                {recordedAllocations.map((alloc) => (
                  <span key={alloc.invoiceId} className="text-slate-700 dark:text-slate-300">
                    {alloc.invoiceNumber}: {activePayment.currency} {alloc.allocatedAmount.toFixed(2)} (Remaining:{' '}
                    {alloc.newOutstanding.toFixed(2)})
                  </span>
                ))}
              </div>
            </div>
          )}

          {openInvoices.length === 0 ? (
            <p className="text-xs text-slate-500">No open invoices with remaining balance available for allocation.</p>
          ) : (
            <>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3 font-medium">Invoice</th>
                      <th className="py-2 px-3 font-medium">Party</th>
                      <th className="py-2 px-3 font-medium text-right">Outstanding</th>
                      <th className="py-2 px-3 font-medium text-right">Allocate Amount ({activePayment.currency})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {openInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2 px-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-300">{inv.partyName}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {inv.currency} {inv.outstandingAmount.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={splitAmounts[inv.id] || ''}
                            onChange={(e) => setSplitAmounts((prev) => ({ ...prev, [inv.id]: e.target.value }))}
                            placeholder="0.00"
                            className="w-28 px-2.5 py-1 text-right text-xs font-mono tabular-nums border border-slate-200 rounded bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                <input
                  type="text"
                  value={splitReason}
                  onChange={(e) => setSplitReason(e.target.value)}
                  placeholder="Audit note for split invoice allocation…"
                  className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handlePreviewSplit}
                  className="px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Preview Python Split
                </button>
                <button
                  type="button"
                  disabled={isAllocating}
                  onClick={handleCommitSplit}
                  className="px-4 py-2 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer disabled:opacity-60"
                >
                  {isAllocating ? 'Allocating…' : 'Commit Atomic Split Allocation'}
                </button>
              </div>
              {splitPreviewNote && <p className="text-xs font-mono text-teal-700 dark:text-teal-400">{splitPreviewNote}</p>}
            </>
          )}
        </div>
      )}

      {/* Workflow Checkpoints Timeline */}
      {activeWorkflow && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 dark:bg-slate-900 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Stateful Workflow Execution Checkpoint
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                Workflow: {activeWorkflow.workflowId} · Thread: {activeWorkflow.threadId} · Current Node:{' '}
                {activeWorkflow.currentNode} · Status: {activeWorkflow.status} · Retries: {activeWorkflow.retryCount}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {nodeHistory.map((step, i) => (
              <div
                key={`${step.node}-${i}`}
                className="p-3 border border-slate-200 rounded-lg bg-slate-50 dark:bg-slate-800/50 dark:border-slate-700 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono">{step.node}</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {step.status === 'COMPLETED' ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    ) : step.status === 'INTERRUPTED' ? (
                      <Clock className="w-3 h-3 text-amber-600" />
                    ) : (
                      <AlertTriangle className="w-3 h-3 text-red-600" />
                    )}
                    {step.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">{step.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
