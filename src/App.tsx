import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  LayoutDashboard,
  FileUp,
  FileSearch,
  Mail,
  Scale,
  CheckSquare,
  BarChart3,
  Settings,
  LogOut,
  Sun,
  Moon,
  Upload,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  getCachedGmailToken,
  logOutWorkspace,
  signInWithGoogleWorkspace,
  subscribeAuth,
} from './lib/firebase';
import {
  allocatePaymentAcrossInvoices,
  appendAuditLog,
  createBankTransactionRecord,
  createCounterpartyRecord,
  createInvoiceRecord,
  createOrganizationWorkspace,
  decideApprovalAndResumeWorkflow,
  delegateApprovalRequest,
  ensureUserAndOrgWorkspace,
  importBankTransactionsBatch,
  listUserOrganizations,
  loadOrganizationWorkspaceData,
  logNotificationDelivery,
  persistIngestedEmailRecord,
  persistProcessedWorkflow,
  recordPaymentReversalOrRefund,
  removeOrgMember,
  saveOcrCorrection,
  seedSampleEnterpriseLedger,
  switchActiveOrganization,
  updateOrganizationSettings,
  upsertOrgMember,
} from './lib/firestoreStore';
import type {
  ApprovalRequestRecord,
  AuditLogRecord,
  BankTransactionRecord,
  ConfirmationSlipRecord,
  CounterpartyRecord,
  DocumentRecord,
  IngestedEmailRecord,
  InvoiceRecord,
  NotificationLogRecord,
  OrganizationRecord,
  PaymentRecord,
  RbacRole,
  WorkflowExecutionRecord,
} from './types/finrecon';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignedOutScreen } from './components/SignedOutScreen';
import { OverviewView } from './components/OverviewView';
import { DocumentCenterView } from './components/DocumentCenterView';
import { PaymentReviewView } from './components/PaymentReviewView';
import { GmailIngestionView } from './components/GmailIngestionView';
import { ReconciliationView } from './components/ReconciliationView';
import { ApprovalInboxView } from './components/ApprovalInboxView';
import { ReportsAuditView } from './components/ReportsAuditView';
import { SettingsView } from './components/SettingsView';

type NavTab =
  | 'overview'
  | 'documents'
  | 'review'
  | 'gmail'
  | 'reconciliation'
  | 'approvals'
  | 'reports'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'documents', label: 'Document Center', icon: FileUp },
  { id: 'review', label: 'OCR & Payment Review', icon: FileSearch },
  { id: 'gmail', label: 'Gmail Ingestion', icon: Mail },
  { id: 'reconciliation', label: 'Reconciliation & Bank', icon: Scale },
  { id: 'approvals', label: 'Approval Inbox', icon: CheckSquare },
  { id: 'reports', label: 'Reports & Audit', icon: BarChart3 },
  { id: 'settings', label: 'Org & Settings', icon: Settings },
];

function FinReconWorkspace() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [gmailToken, setGmailToken] = useState<string | null>(null);
  const [orgId, setOrgId] = useState<string>('');
  const [org, setOrg] = useState<OrganizationRecord | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [role, setRole] = useState<RbacRole>('ORG_ADMIN');

  const [verifyTokenParam, setVerifyTokenParam] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('verify');
  });

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('verify') ? 'reports' : 'overview';
  });

  const [darkMode, setDarkMode] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [bankTransactions, setBankTransactions] = useState<BankTransactionRecord[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowExecutionRecord[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequestRecord[]>([]);
  const [emails, setEmails] = useState<IngestedEmailRecord[]>([]);
  const [confirmations, setConfirmations] = useState<ConfirmationSlipRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationLogRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [members, setMembers] = useState<
    Array<{
      id: string;
      uid: string;
      email: string;
      displayName: string;
      role: RbacRole;
      department: string;
      branch: string;
    }>
  >([]);

  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null);
  const [isProcessingDoc, setIsProcessingDoc] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isSyncingGmail, setIsSyncingGmail] = useState(false);
  const [gmailSyncError, setGmailSyncError] = useState<string | null>(null);
  const [isSeeding, setIsSeeding] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const hydrateWorkspace = useCallback(async (signedInUser: User, token: string | null) => {
    setLoadingWorkspace(true);
    try {
      const ws = await ensureUserAndOrgWorkspace(signedInUser, signedInUser.email || undefined);
      setOrgId(ws.orgId);
      setOrg(ws.org);
      setRole(ws.role);
      const [orgList, data] = await Promise.all([
        listUserOrganizations(signedInUser.uid),
        loadOrganizationWorkspaceData(ws.orgId),
      ]);
      setOrganizations(orgList.some((o) => o.id === ws.org.id) ? orgList : [ws.org, ...orgList]);
      setInvoices(data.invoices);
      setBankTransactions(data.bankTransactions);
      setCounterparties(data.counterparties);
      setDocuments(data.documents);
      setPayments(data.payments);
      setWorkflows(data.workflows);
      setApprovals(data.approvals);
      setEmails(data.emails);
      setConfirmations(data.confirmations);
      setNotifications(data.notifications);
      setAuditLogs(data.auditLogs);
      setMembers(data.members);
      if (token) setGmailToken(token);
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  const refreshData = useCallback(
    async (targetOrgId?: string) => {
      const activeId = targetOrgId || orgId;
      if (!activeId) return;
      const data = await loadOrganizationWorkspaceData(activeId);
      setInvoices(data.invoices);
      setBankTransactions(data.bankTransactions);
      setCounterparties(data.counterparties);
      setDocuments(data.documents);
      setPayments(data.payments);
      setWorkflows(data.workflows);
      setApprovals(data.approvals);
      setEmails(data.emails);
      setConfirmations(data.confirmations);
      setNotifications(data.notifications);
      setAuditLogs(data.auditLogs);
      setMembers(data.members);
      if (user) {
        const orgList = await listUserOrganizations(user.uid);
        setOrganizations(orgList);
      }
    },
    [orgId, user],
  );

  useEffect(() => {
    const unsub = subscribeAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setGmailToken(token || getCachedGmailToken());
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        void hydrateWorkspace(signedInUser, token || getCachedGmailToken());
      },
      () => {
        setUser(null);
        setGmailToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsub;
  }, [hydrateWorkspace]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const { user: signedInUser, accessToken } = await signInWithGoogleWorkspace();
      setUser(signedInUser);
      setGmailToken(accessToken);
      setNeedsAuth(false);
      await hydrateWorkspace(signedInUser, accessToken);
    } catch (err) {
      setAuthNotice(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked. Allow pop-ups and try again.',
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleReconnectGoogle = async () => {
    const { accessToken } = await signInWithGoogleWorkspace();
    setGmailToken(accessToken);
  };

  const handleSwitchOrg = async (targetOrgId: string) => {
    if (!user || targetOrgId === orgId) return;
    await switchActiveOrganization(user.uid, targetOrgId);
    await hydrateWorkspace(user, gmailToken);
    setSelectedPaymentId(null);
  };

  const handleCreateOrg = async (params: {
    name: string;
    currency: string;
    tier1Limit: number;
    tier2Limit: number;
  }) => {
    if (!user) return;
    await createOrganizationWorkspace(user, params);
    await hydrateWorkspace(user, gmailToken);
    setSelectedPaymentId(null);
  };

  const handleUploadFiles = async (files: FileList | File[]) => {
    if (!user || !org) return;
    setIsProcessingDoc(true);
    setUploadError(null);
    let lastPaymentId: string | null = null;

    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('existingPayments', JSON.stringify(payments));
        formData.append(
          'existingDocumentHashes',
          JSON.stringify(documents.map((d) => d.sha256)),
        );
        formData.append('invoices', JSON.stringify(invoices));
        formData.append('bankTransactions', JSON.stringify(bankTransactions));
        formData.append(
          'orgPolicy',
          JSON.stringify({ tier1Limit: org.tier1Limit, tier2Limit: org.tier2Limit }),
        );

        const res = await fetch('/api/v1/documents/process', {
          method: 'POST',
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `Failed to process ${file.name}`);
        }

        const saved = await persistProcessedWorkflow({
          orgId,
          uid: user.uid,
          email: user.email || '',
          workflow: data.workflow,
          filename: data.filename,
          mimeType: data.mimeType,
          fileSize: data.fileSize,
          sourceChannel: 'WEB_UPLOAD',
          previewDataUrl: data.previewDataUrl,
        });
        lastPaymentId = saved.paymentId;
      }

      await refreshData();
      if (lastPaymentId) {
        setSelectedPaymentId(lastPaymentId);
        setActiveTab('review');
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Document processing failed.');
    } finally {
      setIsProcessingDoc(false);
    }
  };

  const handleSyncGmail = async (customQuery?: string) => {
    if (!user || !org) return;
    setGmailSyncError(null);
    let activeToken = gmailToken || getCachedGmailToken();
    if (!activeToken) {
      const res = await signInWithGoogleWorkspace();
      activeToken = res.accessToken;
      setGmailToken(activeToken);
    }
    if (!activeToken) {
      setGmailSyncError('Gmail OAuth access token was not granted. Click Authorize Gmail Token.');
      return;
    }

    setIsSyncingGmail(true);
    try {
      const res = await fetch('/api/v1/integrations/gmail/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify({
          alreadyIngestedIds: emails.map((e) => e.gmailMessageId),
          existingPayments: payments,
          existingDocumentHashes: documents.map((d) => d.sha256),
          invoices,
          bankTransactions,
          orgPolicy: { tier1Limit: org.tier1Limit, tier2Limit: org.tier2Limit },
          allowedSenders: org.allowedSenders || '',
          query: customQuery || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gmail sync failed.');
      }

      for (const item of data.synced || []) {
        const emailDocId = await persistIngestedEmailRecord({
          orgId,
          uid: user.uid,
          emailRecord: {
            gmailMessageId: item.gmailMessageId,
            gmailThreadId: item.gmailThreadId,
            sender: item.sender,
            recipient: item.recipient,
            subject: item.subject,
            bodyPreview: item.bodyPreview,
            classification: item.classification,
            receivedAt: item.receivedAt,
            attachmentCount: item.attachments.length,
            matchedPaymentCount: item.attachments.filter((a: any) => Boolean(a.workflow?.extracted)).length,
            processingStatus: item.attachments.some((a: any) => a.error) ? 'NEEDS_REVIEW' : 'COMPLETED',
            correlationSummary: item.correlationSummary,
          },
        });

        for (const att of item.attachments) {
          if (att.workflow) {
            await persistProcessedWorkflow({
              orgId,
              uid: user.uid,
              email: user.email || '',
              workflow: att.workflow,
              filename: att.filename,
              mimeType: att.mimeType,
              fileSize: att.size,
              sourceChannel: 'GMAIL_SYNC',
              previewDataUrl: att.previewDataUrl,
              emailId: emailDocId,
            });
          }
        }
      }

      await updateOrganizationSettings(orgId, user.uid, user.email || '', {
        gmailConnected: true,
        gmailEmail: data.profile?.emailAddress || user.email || '',
        gmailHistoryId: String(data.profile?.historyId || ''),
        lastSyncAt: new Date().toISOString(),
      });

      setOrg((prev) =>
        prev
          ? {
              ...prev,
              gmailConnected: true,
              gmailEmail: data.profile?.emailAddress || prev.gmailEmail,
              gmailHistoryId: String(data.profile?.historyId || prev.gmailHistoryId || ''),
              lastSyncAt: new Date().toISOString(),
            }
          : prev,
      );

      await refreshData();
    } catch (err) {
      setGmailSyncError(err instanceof Error ? err.message : 'Failed to synchronize Gmail inbox.');
    } finally {
      setIsSyncingGmail(false);
    }
  };

  const handleDisconnectGmail = async () => {
    if (!user || !org) return;
    await updateOrganizationSettings(orgId, user.uid, user.email || '', {
      gmailConnected: false,
    });
    setOrg((prev) => (prev ? { ...prev, gmailConnected: false } : prev));
    setGmailToken(null);
    await appendAuditLog({
      orgId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: 'GMAIL_DISCONNECTED',
      entityType: 'INTEGRATION',
      entityId: orgId,
      correlationId: orgId,
      summary: `Disconnected Gmail ingestion mailbox (${org.gmailEmail || 'unknown'}).`,
    });
    await refreshData();
  };

  const handleRenewWatch = async (expirationIso: string) => {
    if (!user || !org) return;
    await updateOrganizationSettings(orgId, user.uid, user.email || '', {
      gmailWatchExpiration: expirationIso,
    });
    setOrg((prev) => (prev ? { ...prev, gmailWatchExpiration: expirationIso } : prev));
    await refreshData();
  };

  const handleTestPubSubWebhook = async (historyId: string) => {
    const emailAddress = org?.gmailEmail || user?.email || 'finance@org.local';
    const encoded = btoa(JSON.stringify({ emailAddress, historyId }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const res = await fetch('/api/v1/integrations/gmail/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          data: encoded,
          messageId: `pubsub_${Date.now()}`,
        },
      }),
    });
    return (await res.json()) as { status: string; deduplicated: boolean };
  };

  const handleSaveCorrection = async (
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
  ) => {
    if (!user || !org) return;
    const docRec = documents.find((d) => d.documentId === payment.documentId);
    const evalRes = await fetch('/api/v1/reconciliation/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        extracted: {
          document_id: payment.documentId,
          document_type: docRec?.documentType || 'PAYMENT_RECEIPT',
          payer_name: updates.payerName,
          payee_name: payment.payeeName,
          bank_name: payment.bankName,
          payment_method: updates.paymentMethod,
          transaction_id: updates.transactionId,
          utr_number: updates.utrNumber,
          invoice_number: updates.invoiceNumber,
          payment_date: updates.paymentDate,
          amount: updates.amount,
          currency: payment.currency,
          ocr_confidence: payment.ocrConfidence,
          extraction_confidence: payment.extractionConfidence,
          raw_text: docRec?.rawText || '',
          missing_fields: [],
          validation_errors: [],
          provenance: [],
        },
        documentSha256: docRec?.sha256 || '',
        existingPayments: payments.filter((p) => p.id !== payment.id),
        existingDocumentHashes: [],
        invoices,
        bankTransactions,
        orgPolicy: { tier1Limit: org.tier1Limit, tier2Limit: org.tier2Limit },
      }),
    });
    const evalData = await evalRes.json();
    if (!evalRes.ok) {
      throw new Error(evalData.error || 'Reconciliation re-evaluation failed.');
    }

    const recon = evalData.reconciliation;
    await saveOcrCorrection({
      orgId,
      user,
      payment,
      updates,
      reason,
      reconciliation: {
        recommendedStatus: recon.recommendedStatus,
        allocatedAmount: recon.allocatedAmount,
        note: recon.note,
        matchedInvoiceId: recon.matchedInvoice?.id,
        verificationEvidence: recon.matchedBankTx
          ? `Bank Feed ${recon.matchedBankTx.sourceFeed} (${recon.matchedBankTx.transactionId})`
          : undefined,
      },
    });
    await refreshData();
  };

  const handleAllocateSplitInvoices = async (
    payment: PaymentRecord,
    allocations: Array<{ invoiceId: string; amount: number }>,
    reason: string,
  ) => {
    if (!user) return;
    await allocatePaymentAcrossInvoices({
      orgId,
      user,
      payment,
      allocations,
      reason,
    });
    await refreshData();
  };

  const handleRecordReversalOrRefund = async (
    payment: PaymentRecord,
    actionType: 'REFUNDED' | 'CANCELLED',
    reason: string,
  ) => {
    if (!user) return;
    await recordPaymentReversalOrRefund({
      orgId,
      user,
      payment,
      actionType,
      reason,
    });
    await refreshData();
  };

  const handleDecideApproval = async (
    approval: ApprovalRequestRecord,
    payment: PaymentRecord,
    workflow: WorkflowExecutionRecord | undefined,
    decision: 'APPROVED' | 'REJECTED',
    comment: string,
  ) => {
    if (!user) return;
    await decideApprovalAndResumeWorkflow({
      orgId,
      user,
      approval,
      payment,
      workflow,
      invoices,
      decision,
      comment,
    });
    await refreshData();
  };

  const handleDelegateApproval = async (approval: ApprovalRequestRecord, delegatedToEmail: string) => {
    if (!user) return;
    await delegateApprovalRequest({
      orgId,
      user,
      approval,
      delegatedToEmail,
    });
    await refreshData();
  };

  const handleDownloadPdf = async (payment: PaymentRecord, confirmation: ConfirmationSlipRecord) => {
    const res = await fetch(`/api/v1/payments/${encodeURIComponent(payment.id)}/confirmation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        organizationName: org?.name || 'FinRecon AI',
        slipNumber: confirmation.slipNumber,
        transactionId: payment.transactionId,
        utrNumber: payment.utrNumber,
        invoiceNumber: confirmation.invoiceNumber,
        payerName: payment.payerName,
        payeeName: payment.payeeName,
        amount: confirmation.amount,
        allocatedAmount: confirmation.allocatedAmount,
        remainingBalance: confirmation.remainingBalance,
        currency: confirmation.currency,
        paymentDate: payment.paymentDate,
        paymentMethod: payment.paymentMethod,
        verificationEvidence: payment.verificationEvidence,
        approvedByEmail: confirmation.approvedByEmail,
        verificationToken: confirmation.verificationToken,
      }),
    });
    if (!res.ok) throw new Error('Failed to generate confirmation PDF');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${confirmation.slipNumber}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSendGmailReply = async (params: {
    to: string;
    subject: string;
    bodyText: string;
    threadId?: string;
    payment: PaymentRecord;
    confirmation: ConfirmationSlipRecord;
  }) => {
    if (!user || !org) return;
    let activeToken = gmailToken || getCachedGmailToken();
    if (!activeToken) {
      const authRes = await signInWithGoogleWorkspace();
      activeToken = authRes.accessToken;
      setGmailToken(activeToken);
    }
    if (!activeToken) {
      throw new Error('Gmail authorization is required to send confirmation emails.');
    }

    const res = await fetch('/api/v1/integrations/gmail/reply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`,
      },
      body: JSON.stringify({
        to: params.to,
        subject: params.subject,
        bodyText: params.bodyText,
        threadId: params.threadId,
        confirmationPayload: {
          organizationName: org.name,
          slipNumber: params.confirmation.slipNumber,
          paymentId: params.payment.id,
          transactionId: params.payment.transactionId,
          utrNumber: params.payment.utrNumber,
          invoiceNumber: params.confirmation.invoiceNumber,
          payerName: params.payment.payerName,
          payeeName: params.payment.payeeName,
          amount: params.confirmation.amount,
          allocatedAmount: params.confirmation.allocatedAmount,
          remainingBalance: params.confirmation.remainingBalance,
          currency: params.confirmation.currency,
          paymentDate: params.payment.paymentDate,
          paymentMethod: params.payment.paymentMethod,
          verificationEvidence: params.payment.verificationEvidence,
          approvedByEmail: params.confirmation.approvedByEmail,
          verificationToken: params.confirmation.verificationToken,
        },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gmail reply failed.');

    await logNotificationDelivery({
      orgId,
      uid: user.uid,
      idempotencyKey: `gmail_reply_${params.confirmation.id}`,
      channel: 'GMAIL_REPLY',
      eventType: 'PAYMENT_CONFIRMATION_SENT',
      recipient: params.to,
      subject: params.subject,
      status: 'SENT',
      paymentId: params.payment.id,
    });
    await appendAuditLog({
      orgId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: 'CONFIRMATION_EMAIL_SENT',
      entityType: 'NOTIFICATION',
      entityId: params.confirmation.id,
      correlationId: params.payment.workflowId,
      summary: `Sent payment confirmation ${params.confirmation.slipNumber} via Gmail to ${params.to}.`,
    });
    await refreshData();
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <p className="text-sm text-slate-600 dark:text-slate-400 font-mono">
          Initializing FinRecon AI workspace…
        </p>
      </div>
    );
  }

  if (needsAuth || !user) {
    return <SignedOutScreen onSignIn={handleSignIn} isSigningIn={isSigningIn} notice={authNotice} />;
  }

  const pendingApprovalCount = approvals.filter((a) => a.status === 'PENDING').length;
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Overview';
  const qrVerifyMatch = verifyTokenParam
    ? confirmations.find((c) => c.verificationToken === verifyTokenParam)
    : null;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex text-slate-900 dark:text-slate-100">
      {/* Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <span className="text-lg font-bold tracking-tight font-display">FinRecon AI</span>
          {organizations.length > 1 ? (
            <select
              aria-label="Switch Tenant Organization"
              value={orgId}
              onChange={(e) => void handleSwitchOrg(e.target.value)}
              className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-slate-50 text-slate-800 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200"
            >
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.currency})
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {org?.name || 'Enterprise Workspace'}
            </p>
          )}
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5 whitespace-nowrap">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'approvals' && pendingApprovalCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px] opacity-80">{pendingApprovalCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="text-xs">
            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
              {user.displayName || user.email}
            </p>
            <p className="text-[11px] text-slate-500 font-mono truncate">{role}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={() => void logOutWorkspace()}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden text-base font-bold font-display whitespace-nowrap">FinRecon AI</span>
            <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate">
              {org?.name || 'Organization'} /{' '}
              <span className="text-slate-900 dark:text-slate-100 font-medium">{activeNavLabel}</span>
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <select
              aria-label="Mobile Navigation"
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value as NavTab)}
              className="lg:hidden px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-800 dark:border-slate-700"
            >
              {NAV_ITEMS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setActiveTab('documents')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer dark:bg-slate-100 dark:text-slate-900"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Payment Slip</span>
            </button>
          </div>
        </header>

        {verifyTokenParam && (
          <div className="px-6 py-3 bg-emerald-50 border-b border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900 flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {qrVerifyMatch
                  ? `QR Confirmation Verified: ${qrVerifyMatch.slipNumber} · ${qrVerifyMatch.payerName} · ${qrVerifyMatch.currency} ${qrVerifyMatch.amount.toFixed(2)}`
                  : `QR Verification Token Lookup Active: ${verifyTokenParam}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setVerifyTokenParam(null);
                window.history.replaceState({}, '', window.location.pathname);
              }}
              className="p-1 text-emerald-700 hover:text-emerald-900 dark:text-emerald-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {loadingWorkspace && !org ? (
            <div className="py-16 text-center text-sm text-slate-500 font-mono">
              Loading organization ledger and workflow checkpoints…
            </div>
          ) : (
            <>
              {activeTab === 'overview' && org && (
                <OverviewView
                  currency={org.currency}
                  invoices={invoices}
                  payments={payments}
                  documents={documents}
                  approvals={approvals}
                  bankTransactions={bankTransactions}
                  emails={emails}
                  auditLogs={auditLogs}
                  isSeeding={isSeeding}
                  onSeedLedger={async () => {
                    setIsSeeding(true);
                    try {
                      await seedSampleEnterpriseLedger(orgId, user.uid, user.email || '');
                      await refreshData();
                    } finally {
                      setIsSeeding(false);
                    }
                  }}
                  onNavigate={(tab) => setActiveTab(tab as NavTab)}
                  onSelectPayment={(pid) => {
                    setSelectedPaymentId(pid);
                    setActiveTab('review');
                  }}
                />
              )}

              {activeTab === 'documents' && (
                <DocumentCenterView
                  documents={documents}
                  onUploadFiles={handleUploadFiles}
                  isProcessing={isProcessingDoc}
                  uploadError={uploadError}
                  onInspectDocument={(docId) => {
                    const hit = payments.find((p) => p.documentId === docId);
                    if (hit) setSelectedPaymentId(hit.id);
                    setActiveTab('review');
                  }}
                />
              )}

              {activeTab === 'review' && (
                <PaymentReviewView
                  payments={payments}
                  documents={documents}
                  workflows={workflows}
                  invoices={invoices}
                  bankTransactions={bankTransactions}
                  selectedPaymentId={selectedPaymentId}
                  onSelectPayment={(id) => setSelectedPaymentId(id)}
                  onSaveCorrection={handleSaveCorrection}
                  onAllocateSplitInvoices={handleAllocateSplitInvoices}
                  onRecordReversalOrRefund={handleRecordReversalOrRefund}
                />
              )}

              {activeTab === 'gmail' && org && (
                <GmailIngestionView
                  org={org}
                  hasGmailToken={Boolean(gmailToken)}
                  emails={emails}
                  payments={payments}
                  onSyncGmail={handleSyncGmail}
                  onReconnectGoogle={handleReconnectGoogle}
                  onDisconnectGmail={handleDisconnectGmail}
                  onRenewWatch={handleRenewWatch}
                  onTestPubSubWebhook={handleTestPubSubWebhook}
                  isSyncing={isSyncingGmail}
                  syncError={gmailSyncError}
                  onSelectPayment={(pid) => {
                    setSelectedPaymentId(pid);
                    setActiveTab('review');
                  }}
                />
              )}

              {activeTab === 'reconciliation' && org && (
                <ReconciliationView
                  currency={org.currency}
                  invoices={invoices}
                  bankTransactions={bankTransactions}
                  counterparties={counterparties}
                  onCreateInvoice={async (data) => {
                    await createInvoiceRecord(orgId, user.uid, user.email || '', data);
                    await refreshData();
                  }}
                  onCreateBankTx={async (data) => {
                    await createBankTransactionRecord(orgId, user.uid, user.email || '', data);
                    await refreshData();
                  }}
                  onCreateCounterparty={async (data) => {
                    await createCounterpartyRecord(orgId, user, data);
                    await refreshData();
                  }}
                  onImportBankCsv={async (rows) => {
                    await importBankTransactionsBatch(orgId, user, rows);
                    await refreshData();
                  }}
                />
              )}

              {activeTab === 'approvals' && (
                <ApprovalInboxView
                  currentUid={user.uid}
                  currentRole={role}
                  approvals={approvals}
                  payments={payments}
                  workflows={workflows}
                  confirmations={confirmations}
                  emails={emails}
                  onDecide={handleDecideApproval}
                  onDelegate={handleDelegateApproval}
                  onDownloadPdf={handleDownloadPdf}
                  onSendGmailReply={handleSendGmailReply}
                  onInspectPayment={(pid) => {
                    setSelectedPaymentId(pid);
                    setActiveTab('review');
                  }}
                />
              )}

              {activeTab === 'reports' && org && (
                <ReportsAuditView
                  currency={org.currency}
                  invoices={invoices}
                  payments={payments}
                  counterparties={counterparties}
                  confirmations={confirmations}
                  notifications={notifications}
                  auditLogs={auditLogs}
                  initialVerifyToken={verifyTokenParam}
                />
              )}

              {activeTab === 'settings' && org && (
                <SettingsView
                  org={org}
                  organizations={organizations}
                  currentUid={user.uid}
                  currentRole={role}
                  members={members}
                  onSaveSettings={async (updates) => {
                    await updateOrganizationSettings(orgId, user.uid, user.email || '', updates);
                    setOrg((prev) => (prev ? { ...prev, ...updates } : prev));
                    await refreshData();
                  }}
                  onSwitchOrg={handleSwitchOrg}
                  onCreateOrg={handleCreateOrg}
                  onUpsertMember={async (params) => {
                    await upsertOrgMember({
                      orgId,
                      actor: user,
                      ownerUid: org.ownerUid,
                      ...params,
                    });
                    await refreshData();
                  }}
                  onRemoveMember={async (memberUid) => {
                    await removeOrgMember(orgId, user, memberUid);
                    await refreshData();
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FinReconWorkspace />
    </ErrorBoundary>
  );
}
