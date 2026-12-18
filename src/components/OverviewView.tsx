import React, { useMemo } from 'react';
import { ArrowUpRight, Database, FileText, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import type {
  ApprovalRequestRecord,
  AuditLogRecord,
  BankTransactionRecord,
  DocumentRecord,
  IngestedEmailRecord,
  InvoiceRecord,
  PaymentRecord,
} from '../types/finrecon';

interface OverviewViewProps {
  currency: string;
  invoices: InvoiceRecord[];
  payments: PaymentRecord[];
  documents: DocumentRecord[];
  approvals: ApprovalRequestRecord[];
  bankTransactions: BankTransactionRecord[];
  emails: IngestedEmailRecord[];
  auditLogs: AuditLogRecord[];
  onSeedLedger: () => Promise<void>;
  isSeeding: boolean;
  onNavigate: (tab: string) => void;
  onSelectPayment: (paymentId: string) => void;
}

function formatMoney(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  currency,
  invoices,
  payments,
  documents,
  approvals,
  bankTransactions,
  emails,
  auditLogs,
  onSeedLedger,
  isSeeding,
  onNavigate,
  onSelectPayment,
}) => {
  const stats = useMemo(() => {
    const totalInvoiced = invoices.reduce((s, inv) => s + (inv.totalAmount || 0), 0);
    const totalOutstanding = invoices.reduce((s, inv) => s + Math.max(0, inv.outstandingAmount || 0), 0);
    const verifiedTotal = payments
      .filter((p) => ['VERIFIED', 'PAID', 'PARTIALLY_PAID'].includes(p.status) && p.approvalStatus === 'APPROVED')
      .reduce((s, p) => s + (p.allocatedAmount || p.amount || 0), 0);
    const pendingApprovalCount = approvals.filter((a) => a.status === 'PENDING').length;
    const pendingVerificationCount = payments.filter(
      (p) => p.status === 'PENDING_VERIFICATION' || p.status === 'PENDING_REVIEW',
    ).length;
    const partialCount = payments.filter((p) => p.status === 'PARTIALLY_PAID').length;
    const exceptionCount = payments.filter((p) =>
      ['DISPUTED', 'OVERPAID', 'FAILED', 'REJECTED'].includes(p.status),
    ).length;
    const reconRate =
      payments.length > 0
        ? Math.round(
            (payments.filter((p) => ['VERIFIED', 'PAID', 'PARTIALLY_PAID'].includes(p.status)).length /
              payments.length) *
              100,
          )
        : 0;

    return {
      totalInvoiced,
      totalOutstanding,
      verifiedTotal,
      pendingApprovalCount,
      pendingVerificationCount,
      partialCount,
      exceptionCount,
      reconRate,
    };
  }, [invoices, payments, approvals]);

  const statusDistribution = useMemo(() => {
    const groups = [
      {
        label: 'Verified / Paid',
        count: payments.filter((p) => ['VERIFIED', 'PAID'].includes(p.status)).length,
        color: 'bg-emerald-600',
      },
      {
        label: 'Partial Payment',
        count: payments.filter((p) => p.status === 'PARTIALLY_PAID').length,
        color: 'bg-teal-600',
      },
      {
        label: 'Pending Approval / Review',
        count: payments.filter((p) =>
          ['PENDING_APPROVAL', 'PENDING_REVIEW', 'PENDING_VERIFICATION'].includes(p.status),
        ).length,
        color: 'bg-amber-600',
      },
      {
        label: 'Disputed / Overpaid / Rejected',
        count: payments.filter((p) => ['DISPUTED', 'OVERPAID', 'REJECTED', 'FAILED'].includes(p.status)).length,
        color: 'bg-red-600',
      },
    ];
    const total = Math.max(1, payments.length);
    return groups.map((g) => ({ ...g, pct: Math.round((g.count / total) * 100) }));
  }, [payments]);

  const deptTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of invoices) {
      const dept = inv.department || 'General';
      map.set(dept, (map.get(dept) || 0) + (inv.totalAmount || 0));
    }
    const entries = Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    const maxVal = Math.max(1, ...entries.map((e) => e[1]));
    return entries.map(([dept, val]) => ({ dept, val, pct: Math.round((val / maxVal) * 100) }));
  }, [invoices]);

  const monthlyCashflow = useMemo(() => {
    const map = new Map<string, { billed: number; collected: number }>();
    for (const inv of invoices) {
      const month = (inv.dueDate || new Date().toISOString().slice(0, 10)).slice(0, 7);
      const cur = map.get(month) || { billed: 0, collected: 0 };
      map.set(month, { billed: cur.billed + (inv.totalAmount || 0), collected: cur.collected + (inv.paidAmount || 0) });
    }
    for (const pay of payments) {
      if (pay.status === 'REJECTED' || pay.status === 'CANCELLED') continue;
      const month = (pay.paymentDate || new Date().toISOString().slice(0, 10)).slice(0, 7);
      const cur = map.get(month) || { billed: 0, collected: 0 };
      map.set(month, {
        billed: cur.billed,
        collected: Math.max(cur.collected, cur.collected + (pay.allocatedAmount || 0)),
      });
    }
    const entries = Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-6);
    const maxVal = Math.max(1, ...entries.flatMap(([, v]) => [v.billed, v.collected]));
    return entries.map(([month, v]) => ({
      month,
      billed: v.billed,
      collected: v.collected,
      billedPct: Math.round((v.billed / maxVal) * 100),
      collectedPct: Math.round((v.collected / maxVal) * 100),
    }));
  }, [invoices, payments]);

  const partyExposure = useMemo(() => {
    const map = new Map<string, { billed: number; outstanding: number; type: string }>();
    for (const inv of invoices) {
      const cur = map.get(inv.partyName) || { billed: 0, outstanding: 0, type: inv.partyType };
      map.set(inv.partyName, {
        billed: cur.billed + (inv.totalAmount || 0),
        outstanding: cur.outstanding + Math.max(0, inv.outstandingAmount || 0),
        type: inv.partyType,
      });
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1].outstanding - a[1].outstanding)
      .slice(0, 5);
  }, [invoices]);

  const exceptionsList = useMemo(
    () =>
      payments
        .filter((p) => ['DISPUTED', 'OVERPAID', 'FAILED', 'REJECTED'].includes(p.status))
        .slice(0, 4),
    [payments],
  );

  return (
    <div className="space-y-6">
      {invoices.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 dark:bg-slate-900 dark:border-slate-800">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Initialize Organization Ledger
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Load sample open invoices and settled bank feed records to immediately reconcile uploaded payment slips
              and Gmail attachments, or create records manually in Reconciliation.
            </p>
          </div>
          <button
            type="button"
            onClick={onSeedLedger}
            disabled={isSeeding}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
          >
            <Database className="w-4 h-4" />
            <span>{isSeeding ? 'Initializing…' : 'Load Sample Ledger'}</span>
          </button>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 dark:bg-slate-900 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Verified &amp; Allocated</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatMoney(stats.verifiedTotal, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats.reconRate}% reconciliation rate · {bankTransactions.length} bank feed tx
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 dark:bg-slate-900 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Outstanding Balance</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {formatMoney(stats.totalOutstanding, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {invoices.length} invoices · {formatMoney(stats.totalInvoiced, currency)} billed
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 dark:bg-slate-900 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Human Approval</p>
          <p className="mt-2 text-2xl font-semibold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
            {stats.pendingApprovalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats.pendingVerificationCount} awaiting verification · {stats.partialCount} partial
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 dark:bg-slate-900 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Documents &amp; Gmail Synced</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {documents.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {emails.length} emails ingested · {stats.exceptionCount} exceptions
          </p>
        </div>
      </div>

      {/* Charts & Breakdown Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 dark:bg-slate-900 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Payment Status Distribution
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live deterministic classification across {payments.length} extracted payment records
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Inspect Payments</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-4">
            {statusDistribution.map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{item.label}</span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {item.count} ({item.pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                  <div className={`h-full ${item.color} transition-all`} style={{ width: `${item.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 dark:bg-slate-900 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Department Billing Exposure
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Invoiced volume by operating department</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reconciliation')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Ledger</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {deptTotals.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">No invoices recorded yet.</p>
          ) : (
            <div className="space-y-3.5">
              {deptTotals.map((d) => (
                <div key={d.dept} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300 truncate max-w-[180px]">{d.dept}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMoney(d.val, currency)}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                    <div className="h-full bg-slate-800 dark:bg-teal-500" style={{ width: `${d.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Monthly Collection, Vendor Exposure & Exceptions Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 dark:bg-slate-900 dark:border-slate-800 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Monthly Billing vs Collection
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Billed invoice value compared to verified collections by month
            </p>
          </div>
          {monthlyCashflow.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No monthly cashflow periods yet.</p>
          ) : (
            <div className="space-y-3">
              {monthlyCashflow.map((row) => (
                <div key={row.month} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-slate-700 dark:text-slate-300">{row.month}</span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {formatMoney(row.collected, currency)} / {formatMoney(row.billed, currency)}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                      <div className="h-full bg-slate-400" style={{ width: `${row.billedPct}%` }} />
                    </div>
                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                      <div className="h-full bg-teal-600" style={{ width: `${row.collectedPct}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 dark:bg-slate-900 dark:border-slate-800 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Counterparty Outstanding Risk
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Top open balances by customer/vendor</p>
          </div>
          {partyExposure.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No open invoice exposure.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {partyExposure.map(([name, info]) => (
                <div key={name} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{name}</p>
                    <p className="text-[11px] font-mono text-slate-500">{info.type}</p>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                    {formatMoney(info.outstanding, currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-6 dark:bg-slate-900 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Exceptions</h3>
            <span className="font-mono text-xs text-red-600 font-semibold">{stats.exceptionCount}</span>
          </div>
          {exceptionsList.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Zero disputed, duplicated, or failed settlement exceptions.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {exceptionsList.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => onSelectPayment(ex.id)}
                  className="w-full text-left p-2.5 rounded-lg border border-red-200 bg-red-50/60 hover:bg-red-50 dark:bg-red-950/30 dark:border-red-900 cursor-pointer"
                >
                  <p className="font-semibold text-red-800 dark:text-red-300 truncate">{ex.payerName}</p>
                  <p className="font-mono text-[11px] text-red-700 dark:text-red-400">
                    {ex.status} · {ex.currency} {ex.amount.toFixed(2)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Payments & Audit Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Recent Payment Extractions</h3>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Upload New Slip
            </button>
          </div>
          {payments.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Upload a payment slip or sync Gmail to extract and reconcile payment records.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Payer</th>
                    <th className="py-2.5 px-4 font-medium">UTR / Ref</th>
                    <th className="py-2.5 px-4 font-medium">Invoice</th>
                    <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {payments.slice(0, 6).map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => onSelectPayment(p.id)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{p.payerName}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {p.utrNumber || p.transactionId || 'Missing'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {p.invoiceNumber || 'Unmatched'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatMoney(p.amount, p.currency)}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                          {p.status === 'PAID' || p.status === 'VERIFIED' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          ) : p.status === 'DISPUTED' || p.status === 'REJECTED' || p.status === 'OVERPAID' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                          )}
                          <span>{p.status}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Recent Audit Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Full Audit Trail
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {auditLogs.length === 0 ? (
              <p className="p-6 text-sm text-slate-500 text-center">No audit events recorded yet.</p>
            ) : (
              auditLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="px-5 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono">{log.action}</span>
                    <span className="text-slate-500 dark:text-slate-400 truncate">{log.actorEmail}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{log.summary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
