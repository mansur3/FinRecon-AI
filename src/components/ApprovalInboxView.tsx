import React, { useState } from 'react';
import { Check, X, FileDown, Mail, ShieldAlert } from 'lucide-react';
import type {
  ApprovalRequestRecord,
  ConfirmationSlipRecord,
  IngestedEmailRecord,
  PaymentRecord,
  RbacRole,
  WorkflowExecutionRecord,
} from '../types/finrecon';

interface ApprovalInboxViewProps {
  currentUid: string;
  currentRole: RbacRole;
  approvals: ApprovalRequestRecord[];
  payments: PaymentRecord[];
  workflows: WorkflowExecutionRecord[];
  confirmations: ConfirmationSlipRecord[];
  emails: IngestedEmailRecord[];
  onDecide: (
    approval: ApprovalRequestRecord,
    payment: PaymentRecord,
    workflow: WorkflowExecutionRecord | undefined,
    decision: 'APPROVED' | 'REJECTED',
    comment: string,
  ) => Promise<void>;
  onDelegate: (approval: ApprovalRequestRecord, delegatedToEmail: string) => Promise<void>;
  onDownloadPdf: (payment: PaymentRecord, confirmation: ConfirmationSlipRecord) => Promise<void>;
  onSendGmailReply: (params: {
    to: string;
    subject: string;
    bodyText: string;
    threadId?: string;
    payment: PaymentRecord;
    confirmation: ConfirmationSlipRecord;
  }) => Promise<void>;
  onInspectPayment: (paymentId: string) => void;
}

export const ApprovalInboxView: React.FC<ApprovalInboxViewProps> = ({
  currentUid,
  currentRole,
  approvals,
  payments,
  workflows,
  confirmations,
  emails,
  onDecide,
  onDelegate,
  onDownloadPdf,
  onSendGmailReply,
  onInspectPayment,
}) => {
  const [comments, setComments] = useState<Record<string, string>>({});
  const [delegateInputs, setDelegateInputs] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<{
    payment: PaymentRecord;
    confirmation: ConfirmationSlipRecord;
    to: string;
    subject: string;
    threadId?: string;
    bodyText: string;
  } | null>(null);

  const pendingApprovals = approvals.filter((a) => a.status === 'PENDING');
  const resolvedApprovals = approvals.filter((a) => a.status !== 'PENDING');

  const handleAction = async (apr: ApprovalRequestRecord, decision: 'APPROVED' | 'REJECTED') => {
    const payment = payments.find((p) => p.id === apr.paymentId);
    if (!payment) return;
    const comment = (comments[apr.id] || '').trim();
    if (decision === 'REJECTED' && !comment) {
      setErrorMsg('A rejection reason is mandatory under enterprise financial policy.');
      return;
    }
    setErrorMsg(null);
    setBusyId(apr.id);
    try {
      const wf = workflows.find((w) => w.workflowId === apr.workflowId);
      await onDecide(apr, payment, wf, decision, comment || `${decision} via Finance Approval Inbox`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelegate = async (apr: ApprovalRequestRecord) => {
    const target = (delegateInputs[apr.id] || '').trim();
    if (!target || !target.includes('@')) {
      setErrorMsg('Enter a valid delegate email address.');
      return;
    }
    setErrorMsg(null);
    setBusyId(apr.id);
    try {
      await onDelegate(apr, target);
      setDelegateInputs((prev) => ({ ...prev, [apr.id]: '' }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delegation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const openReplyDialog = (payment: PaymentRecord, confirmation: ConfirmationSlipRecord) => {
    const sourceEmail = emails.find((e) => e.gmailMessageId === payment.emailId || e.id === payment.emailId);
    const to = sourceEmail?.sender || '';
    const subject = sourceEmail?.subject || `Payment Confirmation ${confirmation.slipNumber}`;
    setReplyTarget({
      payment,
      confirmation,
      to,
      subject,
      threadId: sourceEmail?.gmailThreadId,
      bodyText:
        `Dear ${payment.payerName},\n\n` +
        `Your payment of ${confirmation.currency} ${confirmation.amount.toFixed(2)} ` +
        `(UTR/Ref: ${confirmation.transactionId}) has been verified and allocated against ` +
        `${confirmation.invoiceNumber || 'your account'}.\n\n` +
        `Confirmation Slip: ${confirmation.slipNumber}\n` +
        `Remaining Balance: ${confirmation.currency} ${confirmation.remainingBalance.toFixed(2)}\n\n` +
        `Attached is the signed internal payment confirmation slip for your records.\n\nRegards,\nFinRecon AI Finance Desk`,
    });
  };

  const confirmAndSendReply = async () => {
    if (!replyTarget || !replyTarget.to.trim()) return;
    setBusyId(replyTarget.confirmation.id);
    try {
      await onSendGmailReply({
        to: replyTarget.to.trim(),
        subject: replyTarget.subject,
        bodyText: replyTarget.bodyText,
        threadId: replyTarget.threadId,
        payment: replyTarget.payment,
        confirmation: replyTarget.confirmation,
      });
      setReplyTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send Gmail reply.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 dark:bg-red-950/40 dark:border-red-900 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Pending Queue */}
      <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Pending Human Approval Queue ({pendingApprovals.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paused workflow checkpoints awaiting authorized finance sign-off · Your role: {currentRole}
            </p>
          </div>
        </div>

        {pendingApprovals.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            All pending approval checkpoints have been resolved.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {pendingApprovals.map((apr) => {
              const payment = payments.find((p) => p.id === apr.paymentId);
              const isSelfRequest = apr.requestedByUid === currentUid;
              return (
                <div key={apr.id} className="p-6 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {apr.payerName || payment?.payerName || 'Payer'}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {apr.currency} {apr.amount.toFixed(2)}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
                          Invoice: {apr.invoiceNumber || 'Unassigned'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{apr.reason}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        Required Policy Tier: {apr.requiredRole} · Workflow: {apr.workflowId}
                        {apr.delegatedToEmail ? ` · Delegated to: ${apr.delegatedToEmail}` : ''}
                      </p>
                      {isSelfRequest && (
                        <p className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>
                            Separation-of-duties notice: You initiated this ingestion; admin override will be recorded
                            in the audit trail, or delegate below.
                          </span>
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => payment && onInspectPayment(payment.id)}
                      className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Inspect Source Slip &amp; OCR
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <input
                      type="text"
                      value={comments[apr.id] || ''}
                      onChange={(e) => setComments((prev) => ({ ...prev, [apr.id]: e.target.value }))}
                      placeholder="Approval comment or mandatory rejection reason…"
                      className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === apr.id}
                        onClick={() => handleAction(apr, 'REJECTED')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-red-300 text-red-700 rounded-lg hover:bg-red-50 whitespace-nowrap cursor-pointer disabled:opacity-60 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === apr.id}
                        onClick={() => handleAction(apr, 'APPROVED')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{busyId === apr.id ? 'Resuming…' : 'Approve & Resume Workflow'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center pt-1">
                    <input
                      type="email"
                      value={delegateInputs[apr.id] || ''}
                      onChange={(e) => setDelegateInputs((prev) => ({ ...prev, [apr.id]: e.target.value }))}
                      placeholder="Delegate approval to another finance manager email…"
                      className="sm:w-72 px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={busyId === apr.id}
                      onClick={() => handleDelegate(apr)}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 cursor-pointer dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Delegate Review
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Approval History & Confirmation Slips */}
      <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Approval History &amp; Confirmation Slips ({resolvedApprovals.length})
          </h3>
        </div>
        {resolvedApprovals.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No historical approval decisions yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Payer / Invoice</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium">Decision</th>
                  <th className="py-2.5 px-4 font-medium">Decided By</th>
                  <th className="py-2.5 px-4 font-medium">Comment</th>
                  <th className="py-2.5 px-4 font-medium text-right">Confirmation &amp; Reply</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {resolvedApprovals.map((apr) => {
                  const payment = payments.find((p) => p.id === apr.paymentId);
                  const confirmation = confirmations.find((c) => c.paymentId === apr.paymentId);
                  return (
                    <tr key={apr.id}>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{apr.payerName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{apr.invoiceNumber}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {apr.currency} {apr.amount.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 font-mono font-medium text-slate-800 dark:text-slate-200">
                        {apr.status}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{apr.decidedByEmail || 'Admin'}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                        {apr.decisionComment || '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {confirmation && payment ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onDownloadPdf(payment, confirmation)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              <span>PDF ({confirmation.slipNumber})</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openReplyDialog(payment, confirmation)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap cursor-pointer dark:bg-slate-100 dark:text-slate-900"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>Send Gmail Reply</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal for External Gmail Reply (per workspace-integration skill) */}
      {replyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Confirm External Payment Confirmation Email
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Review the recipient, subject, and attached confirmation PDF ({replyTarget.confirmation.slipNumber})
              before sending this email via Gmail on your behalf.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Recipient Email
                </label>
                <input
                  type="email"
                  required
                  value={replyTarget.to}
                  onChange={(e) => setReplyTarget({ ...replyTarget, to: e.target.value })}
                  placeholder="customer@company.com"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Subject</label>
                <input
                  type="text"
                  value={replyTarget.subject}
                  onChange={(e) => setReplyTarget({ ...replyTarget, subject: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Message</label>
                <textarea
                  rows={5}
                  value={replyTarget.bodyText}
                  onChange={(e) => setReplyTarget({ ...replyTarget, bodyText: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === replyTarget.confirmation.id || !replyTarget.to.trim()}
                onClick={confirmAndSendReply}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
              >
                {busyId === replyTarget.confirmation.id ? 'Sending…' : 'Confirm & Send Email'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
