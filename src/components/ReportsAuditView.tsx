import React, { useEffect, useState } from 'react';
import { Download, ShieldCheck, Bell, QrCode, Activity, FileSpreadsheet } from 'lucide-react';
import type {
  AuditLogRecord,
  ConfirmationSlipRecord,
  CounterpartyRecord,
  InvoiceRecord,
  NotificationLogRecord,
  PaymentRecord,
} from '../types/finrecon';

interface ReportsAuditViewProps {
  currency: string;
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  counterparties: CounterpartyRecord[];
  confirmations: ConfirmationSlipRecord[];
  notifications: NotificationLogRecord[];
  auditLogs: AuditLogRecord[];
  initialVerifyToken?: string | null;
}

interface EngineMetricsPayload {
  engine: string;
  avgPythonMs: number;
  avgOcrMs: number;
  metrics: {
    pythonInvocations: number;
    pythonErrors: number;
    ocrDocumentsProcessed: number;
    reconciliationRuns: number;
    duplicateFlags: number;
    emailsCorrelated: number;
  };
}

export const ReportsAuditView: React.FC<ReportsAuditViewProps> = ({
  currency,
  invoices,
  payments,
  counterparties,
  confirmations,
  notifications,
  auditLogs,
  initialVerifyToken,
}) => {
  const [verifyQuery, setVerifyQuery] = useState(initialVerifyToken || '');
  const [engineMetrics, setEngineMetrics] = useState<EngineMetricsPayload | null>(null);

  useEffect(() => {
    if (initialVerifyToken) setVerifyQuery(initialVerifyToken);
  }, [initialVerifyToken]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/metrics')
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.metrics) setEngineMetrics(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [payments.length]);

  const matchedSlip = confirmations.find(
    (c) =>
      verifyQuery.trim() &&
      (c.verificationToken.toLowerCase() === verifyQuery.trim().toLowerCase() ||
        c.slipNumber.toLowerCase() === verifyQuery.trim().toLowerCase()),
  );

  const downloadBlob = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportReconciliationCsv = () => {
    const headers = [
      'PaymentID',
      'PayerName',
      'InvoiceNumber',
      'TransactionID',
      'UTR',
      'Amount',
      'AllocatedAmount',
      'Currency',
      'Status',
      'ApprovalStatus',
      'VerificationEvidence',
    ];
    const rows = payments.map((p) => [
      p.id,
      `"${(p.payerName || '').replace(/"/g, '""')}"`,
      p.invoiceNumber || '',
      p.transactionId || '',
      p.utrNumber || '',
      p.amount.toFixed(2),
      p.allocatedAmount.toFixed(2),
      p.currency,
      p.status,
      p.approvalStatus,
      `"${(p.verificationEvidence || '').replace(/"/g, '""')}"`,
    ]);
    downloadBlob(
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n'),
      `finrecon-reconciliation-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  const exportGstAccountingCsv = () => {
    const headers = [
      'VoucherDate',
      'VoucherType',
      'PartyName',
      'PartyGSTIN',
      'InvoiceNumber',
      'UTRReference',
      'GrossAmount',
      'AllocatedAmount',
      'Currency',
      'LedgerStatus',
      'VerificationEvidence',
    ];
    const rows = payments.map((p) => {
      const party = counterparties.find(
        (c) => c.name.trim().toLowerCase() === (p.payerName || '').trim().toLowerCase(),
      );
      return [
        p.paymentDate || '',
        p.status === 'REFUNDED' ? 'Debit/Credit Note' : 'Receipt/Payment',
        `"${(p.payerName || '').replace(/"/g, '""')}"`,
        party?.gstin || 'UNREGISTERED',
        p.invoiceNumber || '',
        p.utrNumber || p.transactionId || '',
        p.amount.toFixed(2),
        p.allocatedAmount.toFixed(2),
        p.currency,
        p.status,
        `"${(p.verificationEvidence || '').replace(/"/g, '""')}"`,
      ];
    });
    downloadBlob(
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n'),
      `finrecon-gst-accounting-register-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Financial Summary & Exports */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 dark:bg-slate-900 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Financial Reconciliation, GST Register &amp; Compliance Reports
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {invoices.length} invoices · {payments.length} payments · {confirmations.length} confirmation slips issued ·{' '}
            Currency: {currency}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportGstAccountingCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export GST / Tally Register</span>
          </button>
          <button
            type="button"
            onClick={exportReconciliationCsv}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer dark:bg-slate-100 dark:text-slate-900"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Reconciliation CSV</span>
          </button>
        </div>
      </div>

      {/* QR Confirmation Verification & Engine Observability Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4 dark:bg-slate-900 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-teal-600" />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              QR Confirmation Slip Verification Lookup
            </h4>
          </div>
          <input
            type="text"
            value={verifyQuery}
            onChange={(e) => setVerifyQuery(e.target.value)}
            placeholder="Enter Slip Number (FINR-...) or QR Verification Token (vrf_...)"
            className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
          />
          {verifyQuery.trim() ? (
            matchedSlip ? (
              <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs space-y-1 dark:bg-emerald-950/30 dark:border-emerald-900">
                <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                  Verified Authentic Confirmation Slip: {matchedSlip.slipNumber}
                </p>
                <p className="font-mono text-emerald-700 dark:text-emerald-400">
                  Payer: {matchedSlip.payerName} · {matchedSlip.currency} {matchedSlip.amount.toFixed(2)} · Invoice:{' '}
                  {matchedSlip.invoiceNumber}
                </p>
                <p className="text-emerald-700 dark:text-emerald-400">
                  Approved By: {matchedSlip.approvedByEmail} · Token: {matchedSlip.verificationToken}
                </p>
              </div>
            ) : (
              <p className="text-xs text-red-600 font-mono">
                No confirmation slip matches token/number &ldquo;{verifyQuery.trim()}&rdquo; in this tenant ledger.
              </p>
            )
          ) : (
            <p className="text-xs text-slate-500">
              Paste a verification token from any generated confirmation PDF QR code to validate issuer authenticity.
            </p>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4 dark:bg-slate-900 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-teal-600" />
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Python 3.11 Precision Engine &amp; OCR Telemetry
              </h4>
            </div>
            <span className="text-[11px] font-mono text-slate-500">{engineMetrics?.engine || 'python-3.11-decimal'}</span>
          </div>
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
              <p className="text-slate-500">Python Executions</p>
              <p className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {engineMetrics?.metrics.pythonInvocations ?? 0}
              </p>
              <p className="text-[11px] font-mono text-slate-500">Avg {engineMetrics?.avgPythonMs ?? 0} ms</p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
              <p className="text-slate-500">OCR Processed</p>
              <p className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {engineMetrics?.metrics.ocrDocumentsProcessed ?? 0}
              </p>
              <p className="text-[11px] font-mono text-slate-500">Avg {engineMetrics?.avgOcrMs ?? 0} ms</p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
              <p className="text-slate-500">Duplicates Guarded</p>
              <p className="mt-1 text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {engineMetrics?.metrics.duplicateFlags ?? 0}
              </p>
              <p className="text-[11px] font-mono text-slate-500">
                {engineMetrics?.metrics.emailsCorrelated ?? 0} emails correlated
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Slips & Notification Delivery */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Payment Confirmation Slips ({confirmations.length})
            </h4>
          </div>
          {confirmations.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">No confirmation slips generated yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {confirmations.map((c) => (
                <div
                  key={c.id}
                  onClick={() => setVerifyQuery(c.verificationToken)}
                  className="px-5 py-3 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                >
                  <div>
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{c.slipNumber}</p>
                    <p className="text-slate-500">
                      {c.payerName} · {c.invoiceNumber} · Token {c.verificationToken}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {c.currency} {c.amount.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Bell className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Notification &amp; Email Delivery Logs ({notifications.length})
            </h4>
          </div>
          {notifications.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">No email or notification dispatches logged yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {notifications.map((n) => (
                <div key={n.id} className="px-5 py-3 space-y-0.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{n.subject}</span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">{n.status}</span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-500">
                    {n.channel} · To: {n.recipient} · Key: {n.idempotencyKey}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Immutable Audit Trail */}
      <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Immutable Enterprise Audit Trail ({auditLogs.length})
          </h3>
        </div>
        {auditLogs.length === 0 ? (
          <p className="p-8 text-sm text-slate-500 text-center">No audit records yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Action</th>
                  <th className="py-2.5 px-4 font-medium">Entity</th>
                  <th className="py-2.5 px-4 font-medium">Actor</th>
                  <th className="py-2.5 px-4 font-medium">Correlation ID</th>
                  <th className="py-2.5 px-4 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400">
                      {log.entityType}:{log.entityId}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">{log.actorEmail}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{log.correlationId}</td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
