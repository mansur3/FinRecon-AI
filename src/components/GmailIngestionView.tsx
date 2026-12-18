import React, { useMemo, useState } from 'react';
import { RefreshCw, Mail, Paperclip, Send, AlertCircle, Unlink, Clock } from 'lucide-react';
import type { IngestedEmailRecord, OrganizationRecord, PaymentRecord } from '../types/finrecon';

interface GmailIngestionViewProps {
  org: OrganizationRecord;
  hasGmailToken: boolean;
  emails: IngestedEmailRecord[];
  payments: PaymentRecord[];
  onSyncGmail: (query?: string) => Promise<void>;
  onReconnectGoogle: () => Promise<void>;
  onDisconnectGmail: () => Promise<void>;
  onRenewWatch: (expirationIso: string) => Promise<void>;
  onTestPubSubWebhook: (historyId: string) => Promise<{ status: string; deduplicated: boolean }>;
  isSyncing: boolean;
  syncError: string | null;
  onSelectPayment: (paymentId: string) => void;
}

export const GmailIngestionView: React.FC<GmailIngestionViewProps> = ({
  org,
  hasGmailToken,
  emails,
  payments,
  onSyncGmail,
  onReconnectGoogle,
  onDisconnectGmail,
  onRenewWatch,
  onTestPubSubWebhook,
  isSyncing,
  syncError,
  onSelectPayment,
}) => {
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(emails[0]?.id || null);
  const [customQuery, setCustomQuery] = useState('');
  const [webhookStatus, setWebhookStatus] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLETED' | 'NEEDS_REVIEW' | 'FAILED'>('ALL');

  const filteredEmails = useMemo(
    () => (statusFilter === 'ALL' ? emails : emails.filter((e) => e.processingStatus === statusFilter)),
    [emails, statusFilter],
  );

  const selectedEmail = useMemo(
    () => filteredEmails.find((e) => e.id === selectedEmailId) || filteredEmails[0] || null,
    [filteredEmails, selectedEmailId],
  );

  const relatedPayments = useMemo(() => {
    if (!selectedEmail) return [];
    return payments.filter(
      (p) => p.emailId === selectedEmail.gmailMessageId || p.emailId === selectedEmail.id,
    );
  }, [selectedEmail, payments]);

  const handleWebhookTest = async () => {
    const nextCursor = String(Number(org.gmailHistoryId || '100400') + 1);
    const res = await onTestPubSubWebhook(nextCursor);
    setWebhookStatus(`Webhook accepted (${res.status}) for cursor ${nextCursor}`);
  };

  const handleRenewWatch = async () => {
    const sevenDaysLater = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await onRenewWatch(sevenDaysLater);
    setWebhookStatus(`Pub/Sub Gmail users.watch renewed until ${sevenDaysLater.slice(0, 10)}`);
  };

  return (
    <div className="space-y-6">
      {/* Gmail Connection, Watch Lifecycle & Sync Control Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 dark:bg-slate-900 dark:border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Gmail Webhook &amp; Multi-Attachment Ingestion Pipeline
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>Account: {org.gmailConnected ? org.gmailEmail || 'Connected' : 'Disconnected'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                Status: {hasGmailToken ? 'Live Token Active' : 'Token Refresh Needed'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">History Cursor: {org.gmailHistoryId || 'Initial'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                Watch Expires: {org.gmailWatchExpiration ? org.gmailWatchExpiration.slice(0, 10) : '7-day policy'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Emails Ingested: {emails.length}</span>
            </div>
            {org.allowedSenders && (
              <p className="text-[11px] font-mono text-slate-500">
                Sender Allowlist Active: {org.allowedSenders}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!hasGmailToken && (
              <button
                type="button"
                onClick={onReconnectGoogle}
                className="px-3.5 py-2 text-xs font-medium border border-amber-300 bg-amber-50 text-amber-800 rounded-lg hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300"
              >
                Authorize Gmail Token
              </button>
            )}
            <button
              type="button"
              onClick={handleRenewWatch}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 whitespace-nowrap shrink-0 cursor-pointer dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Renew Watch</span>
            </button>
            <button
              type="button"
              onClick={handleWebhookTest}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 whitespace-nowrap shrink-0 cursor-pointer dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Test Pub/Sub Push</span>
            </button>
            {org.gmailConnected && (
              <button
                type="button"
                onClick={() => void onDisconnectGmail()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-red-200 text-red-700 rounded-lg hover:bg-red-50 whitespace-nowrap shrink-0 cursor-pointer dark:border-red-900 dark:text-red-400"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSyncGmail(customQuery.trim() || undefined)}
              disabled={isSyncing}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing & Correlating…' : 'Sync Gmail Inbox'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <input
            type="text"
            value={customQuery}
            onChange={(e) => setCustomQuery(e.target.value)}
            placeholder="Optional Gmail search filter (default: has:attachment OR payment OR receipt OR invoice OR UTR)"
            className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
          />
          {webhookStatus && (
            <span className="text-xs font-mono text-teal-700 dark:text-teal-400">{webhookStatus}</span>
          )}
        </div>

        {syncError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2 dark:bg-red-950/40 dark:border-red-900 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{syncError}</span>
          </div>
        )}
      </div>

      {/* Email Inbox & Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ingested Email Inbox ({filteredEmails.length})
            </h4>
            <select
              aria-label="Filter email status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'COMPLETED' | 'NEEDS_REVIEW' | 'FAILED')}
              className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-slate-50 dark:bg-slate-800 dark:border-slate-700"
            >
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="NEEDS_REVIEW">Needs Review</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>
          {filteredEmails.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Mail className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No Gmail messages match this view. Click &ldquo;Sync Gmail Inbox&rdquo; to scan your real mailbox for
                payment slips and financial attachments.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {filteredEmails.map((eml) => (
                <div
                  key={eml.id}
                  onClick={() => setSelectedEmailId(eml.id)}
                  className={`p-4 cursor-pointer transition-colors space-y-1.5 ${
                    selectedEmail?.id === eml.id
                      ? 'bg-slate-100/80 dark:bg-slate-800/70'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {eml.sender}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      {eml.receivedAt.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">{eml.subject}</p>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                    <span>{eml.classification}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Paperclip className="w-3 h-3" />
                      {eml.attachmentCount} files
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{eml.matchedPaymentCount} payments</span>
                    <span aria-hidden="true">·</span>
                    <span>{eml.processingStatus}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 dark:bg-slate-900 dark:border-slate-800 space-y-4">
          {!selectedEmail ? (
            <p className="text-sm text-slate-500 text-center py-12">
              Select an ingested email to inspect its body, classification, and correlated payment attachments.
            </p>
          ) : (
            <>
              <div className="space-y-1 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {selectedEmail.subject}
                  </h4>
                  <button
                    type="button"
                    onClick={() => void onSyncGmail(`rfc822msgid:${selectedEmail.gmailMessageId}`)}
                    className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 rounded hover:bg-slate-50 shrink-0 cursor-pointer dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Re-Scan
                  </button>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  From: {selectedEmail.sender} · To: {selectedEmail.recipient || org.gmailEmail}
                </p>
                <p className="text-xs font-mono text-slate-500">
                  Msg ID: {selectedEmail.gmailMessageId} · Thread: {selectedEmail.gmailThreadId} · Classification:{' '}
                  {selectedEmail.classification}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Email Context Body</p>
                <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-700 dark:text-slate-300 max-h-44 overflow-y-auto whitespace-pre-wrap">
                  {selectedEmail.bodyPreview || '(Empty message body)'}
                </div>
              </div>

              {selectedEmail.correlationSummary && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 dark:bg-slate-800/50 dark:border-slate-700 dark:text-slate-300">
                  <span className="font-semibold">Python Multi-Document Correlation: </span>
                  {selectedEmail.correlationSummary}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Extracted Attachment Payments ({relatedPayments.length})
                </p>
                {relatedPayments.length === 0 ? (
                  <p className="text-xs text-slate-500">No financial payment records extracted from this email.</p>
                ) : (
                  <div className="space-y-2">
                    {relatedPayments.map((pay) => (
                      <div
                        key={pay.id}
                        onClick={() => onSelectPayment(pay.id)}
                        className="p-3 border border-slate-200 dark:border-slate-700 rounded-lg flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                      >
                        <div>
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                            {pay.payerName} · {pay.invoiceNumber || 'Unmatched Invoice'}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500">
                            UTR: {pay.utrNumber || pay.transactionId || 'N/A'} · {pay.status}
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {pay.currency} {pay.amount.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
