import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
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
} from '../types/finrecon';
import type { WorkflowCheckpointState } from '../../server/workflows/reconciliationGraph';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function ensureUserAndOrgWorkspace(
  user: User,
  gmailEmail?: string,
): Promise<{ orgId: string; org: OrganizationRecord; role: RbacRole }> {
  const userPath = `users/${user.uid}`;
  let activeOrgId = `org_${user.uid.slice(0, 12)}`;

  try {
    const userSnap = await getDoc(doc(db, 'users', user.uid));
    if (userSnap.exists()) {
      const data = userSnap.data();
      if (data.activeOrgId) activeOrgId = String(data.activeOrgId);
    } else {
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email || 'Finance User',
        activeOrgId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }

  const orgRef = doc(db, 'orgs', activeOrgId);
  let orgData: OrganizationRecord;

  try {
    const orgSnap = await getDoc(orgRef);
    if (!orgSnap.exists()) {
      const initialOrg = {
        name: `${user.displayName?.split(' ')[0] || 'Enterprise'} Financial Ops`,
        ownerUid: user.uid,
        currency: 'INR',
        tier1Limit: 10000,
        tier2Limit: 100000,
        gmailConnected: Boolean(gmailEmail),
        gmailEmail: gmailEmail || user.email || '',
        retentionDays: 2555,
        allowedSenders: '',
        autoReplyEnabled: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(orgRef, initialOrg);
      orgData = {
        id: activeOrgId,
        name: initialOrg.name,
        ownerUid: initialOrg.ownerUid,
        currency: initialOrg.currency,
        tier1Limit: initialOrg.tier1Limit,
        tier2Limit: initialOrg.tier2Limit,
        gmailConnected: initialOrg.gmailConnected,
        gmailEmail: initialOrg.gmailEmail,
        retentionDays: initialOrg.retentionDays,
        allowedSenders: initialOrg.allowedSenders,
        autoReplyEnabled: initialOrg.autoReplyEnabled,
      };
    } else {
      const raw = orgSnap.data();
      orgData = {
        id: activeOrgId,
        name: String(raw.name || 'Enterprise Financial Ops'),
        ownerUid: String(raw.ownerUid || user.uid),
        currency: String(raw.currency || 'INR'),
        tier1Limit: Number(raw.tier1Limit ?? 10000),
        tier2Limit: Number(raw.tier2Limit ?? 100000),
        gmailConnected: Boolean(raw.gmailConnected),
        gmailEmail: raw.gmailEmail ? String(raw.gmailEmail) : undefined,
        gmailHistoryId: raw.gmailHistoryId ? String(raw.gmailHistoryId) : undefined,
        gmailWatchExpiration: raw.gmailWatchExpiration ? String(raw.gmailWatchExpiration) : undefined,
        lastSyncAt: raw.lastSyncAt ? String(raw.lastSyncAt) : undefined,
        retentionDays: Number(raw.retentionDays ?? 2555),
        allowedSenders: raw.allowedSenders ? String(raw.allowedSenders) : '',
        autoReplyEnabled: Boolean(raw.autoReplyEnabled),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orgs/${activeOrgId}`);
  }

  let role: RbacRole = 'ORG_ADMIN';
  const memberRef = doc(db, 'orgs', activeOrgId, 'members', user.uid);
  try {
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      await setDoc(memberRef, {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email || 'Admin',
        role: 'ORG_ADMIN',
        department: 'Finance & Treasury',
        branch: 'HQ',
        ownerUid: orgData.ownerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      role = (memberSnap.data().role as RbacRole) || 'ORG_ADMIN';
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orgs/${activeOrgId}/members/${user.uid}`);
  }

  return { orgId: activeOrgId, org: orgData, role };
}

export async function loadOrganizationWorkspaceData(orgId: string) {
  const fetchCol = async <T,>(sub: string, maxRows = 60): Promise<T[]> => {
    const path = `orgs/${orgId}/${sub}`;
    try {
      const q = query(collection(db, 'orgs', orgId, sub), orderBy('createdAt', 'desc'), limit(maxRows));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) })) as T[];
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  };

  const [
    invoices,
    bankTransactions,
    documents,
    payments,
    workflows,
    approvals,
    emails,
    confirmations,
    notifications,
    auditLogs,
    members,
    counterparties,
  ] = await Promise.all([
    fetchCol<InvoiceRecord>('invoices', 80),
    fetchCol<BankTransactionRecord>('bankTransactions', 80),
    fetchCol<DocumentRecord>('documents', 80),
    fetchCol<PaymentRecord>('payments', 80),
    fetchCol<WorkflowExecutionRecord>('workflows', 80),
    fetchCol<ApprovalRequestRecord>('approvals', 80),
    fetchCol<IngestedEmailRecord>('emails', 60),
    fetchCol<ConfirmationSlipRecord>('confirmations', 60),
    fetchCol<NotificationLogRecord>('notifications', 60),
    fetchCol<AuditLogRecord>('auditLogs', 100),
    fetchCol<{ id: string; uid: string; email: string; displayName: string; role: RbacRole; department: string; branch: string }>('members', 50),
    fetchCol<CounterpartyRecord>('counterparties', 80),
  ]);

  return {
    invoices,
    bankTransactions,
    documents,
    payments,
    workflows,
    approvals,
    emails,
    confirmations,
    notifications,
    auditLogs,
    members,
    counterparties,
  };
}

export async function appendAuditLog(params: {
  orgId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  correlationId: string;
  summary: string;
}) {
  const id = makeId('aud');
  const path = `orgs/${params.orgId}/auditLogs/${id}`;
  try {
    await setDoc(doc(db, 'orgs', params.orgId, 'auditLogs', id), {
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      correlationId: params.correlationId,
      summary: params.summary.slice(0, 990),
      ownerUid: params.actorUid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function seedSampleEnterpriseLedger(orgId: string, uid: string, email: string) {
  const sampleInvoices = [
    {
      id: 'inv_1001',
      invoiceNumber: 'INV-2026-1001',
      partyName: 'Apex Logistics Pvt Ltd',
      partyType: 'CUSTOMER',
      department: 'Enterprise Sales',
      totalAmount: 25000,
      paidAmount: 0,
      outstandingAmount: 25000,
      currency: 'INR',
      status: 'OPEN',
      dueDate: '2026-12-30',
      version: 1,
    },
    {
      id: 'inv_1002',
      invoiceNumber: 'INV-2026-1002',
      partyName: 'Meridian Steel & Infra',
      partyType: 'CUSTOMER',
      department: 'Industrial Supply',
      totalAmount: 145000,
      paidAmount: 45000,
      outstandingAmount: 100000,
      currency: 'INR',
      status: 'PARTIALLY_PAID',
      dueDate: '2026-12-28',
      version: 1,
    },
    {
      id: 'inv_1003',
      invoiceNumber: 'INV-2026-1003',
      partyName: 'Kestrel Cloud Systems',
      partyType: 'VENDOR',
      department: 'IT Infrastructure',
      totalAmount: 8400,
      paidAmount: 0,
      outstandingAmount: 8400,
      currency: 'INR',
      status: 'OPEN',
      dueDate: '2026-12-24',
      version: 1,
    },
    {
      id: 'inv_1004',
      invoiceNumber: 'INV-2026-1004',
      partyName: 'Surya Precision Components',
      partyType: 'CUSTOMER',
      department: 'Manufacturing',
      totalAmount: 62500,
      paidAmount: 0,
      outstandingAmount: 62500,
      currency: 'INR',
      status: 'OPEN',
      dueDate: '2027-01-08',
      version: 1,
    },
  ];

  const sampleBankTx = [
    {
      id: 'btx_9821',
      transactionId: 'TXN-HDFC-991042',
      utrNumber: 'HDFCR52026121800991042',
      payerName: 'Apex Logistics Pvt Ltd',
      bankName: 'HDFC Bank',
      amount: 25000,
      currency: 'INR',
      valueDate: '2026-12-18',
      status: 'SETTLED',
      sourceFeed: 'HDFC_CORPORATE_API_FEED',
    },
    {
      id: 'btx_9822',
      transactionId: 'TXN-ICICI-441820',
      utrNumber: 'ICICR52026121800441820',
      payerName: 'Meridian Steel & Infra',
      bankName: 'ICICI Bank',
      amount: 100000,
      currency: 'INR',
      valueDate: '2026-12-18',
      status: 'SETTLED',
      sourceFeed: 'ICICI_NEFT_STATEMENT_IMPORT',
    },
    {
      id: 'btx_9823',
      transactionId: 'UPI-6351902218',
      utrNumber: '635190221844',
      payerName: 'Kestrel Cloud Systems',
      bankName: 'Axis Bank',
      amount: 8400,
      currency: 'INR',
      valueDate: '2026-12-18',
      status: 'SETTLED',
      sourceFeed: 'AXIS_UPI_SETTLEMENT_FEED',
    },
  ];

  for (const inv of sampleInvoices) {
    const { id, ...invFields } = inv;
    try {
      await setDoc(doc(db, 'orgs', orgId, 'invoices', id), {
        ...invFields,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/invoices/${id}`);
    }
  }

  for (const tx of sampleBankTx) {
    const { id, ...txFields } = tx;
    try {
      await setDoc(doc(db, 'orgs', orgId, 'bankTransactions', id), {
        ...txFields,
        ownerUid: uid,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/bankTransactions/${id}`);
    }
  }

  await appendAuditLog({
    orgId,
    actorUid: uid,
    actorEmail: email,
    action: 'LEDGER_INITIALIZED',
    entityType: 'ORGANIZATION',
    entityId: orgId,
    correlationId: makeId('corr'),
    summary: `Initialized ${sampleInvoices.length} invoices and ${sampleBankTx.length} settled bank feed records.`,
  });
}

export async function createInvoiceRecord(
  orgId: string,
  uid: string,
  email: string,
  data: {
    invoiceNumber: string;
    partyName: string;
    partyType: 'CUSTOMER' | 'VENDOR';
    department: string;
    totalAmount: number;
    currency: string;
    dueDate: string;
  },
) {
  const id = makeId('inv');
  try {
    await setDoc(doc(db, 'orgs', orgId, 'invoices', id), {
      ...data,
      paidAmount: 0,
      outstandingAmount: data.totalAmount,
      status: 'OPEN',
      version: 1,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      orgId,
      actorUid: uid,
      actorEmail: email,
      action: 'INVOICE_CREATED',
      entityType: 'INVOICE',
      entityId: id,
      correlationId: id,
      summary: `Created invoice ${data.invoiceNumber} for ${data.partyName} (${data.currency} ${data.totalAmount.toFixed(2)}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/invoices/${id}`);
  }
}

export async function createBankTransactionRecord(
  orgId: string,
  uid: string,
  email: string,
  data: {
    transactionId: string;
    utrNumber: string;
    payerName: string;
    bankName: string;
    amount: number;
    currency: string;
    valueDate: string;
    status: 'SETTLED' | 'PENDING' | 'REVERSED' | 'FAILED';
    sourceFeed: string;
  },
) {
  const id = makeId('btx');
  try {
    await setDoc(doc(db, 'orgs', orgId, 'bankTransactions', id), {
      ...data,
      ownerUid: uid,
      createdAt: serverTimestamp(),
    });
    await appendAuditLog({
      orgId,
      actorUid: uid,
      actorEmail: email,
      action: 'BANK_TX_RECORDED',
      entityType: 'BANK_TRANSACTION',
      entityId: id,
      correlationId: id,
      summary: `Recorded bank transaction ${data.transactionId} (${data.currency} ${data.amount.toFixed(2)}, ${data.status}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/bankTransactions/${id}`);
  }
}

export async function persistProcessedWorkflow(params: {
  orgId: string;
  uid: string;
  email: string;
  workflow: WorkflowCheckpointState;
  filename: string;
  mimeType: string;
  fileSize: number;
  sourceChannel: 'WEB_UPLOAD' | 'GMAIL_WEBHOOK' | 'GMAIL_SYNC';
  previewDataUrl?: string;
  emailId?: string;
}) {
  const { orgId, uid, email, workflow, filename, mimeType, fileSize, sourceChannel, previewDataUrl, emailId } = params;
  const ext = workflow.extracted;
  const recon = workflow.reconciliation;
  const paymentId = makeId('pay');
  const approvalId = makeId('apr');

  const docPayload: Record<string, unknown> = {
    documentId: workflow.documentId,
    filename: filename.slice(0, 250),
    mimeType: mimeType.slice(0, 115),
    sha256: workflow.sha256,
    fileSize: Math.max(0, Math.round(fileSize)),
    documentType: (ext?.document_type || 'UNSUPPORTED').slice(0, 64),
    sourceChannel,
    ocrConfidence: Number(ext?.ocr_confidence ?? 0),
    extractionConfidence: Number(ext?.extraction_confidence ?? 0),
    rawText: (ext?.raw_text || '').slice(0, 58000),
    status: workflow.status,
    version: 1,
    ownerUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (emailId) docPayload.emailId = emailId;
  if (previewDataUrl && previewDataUrl.length <= 340000) docPayload.previewDataUrl = previewDataUrl;

  try {
    await setDoc(doc(db, 'orgs', orgId, 'documents', workflow.documentId), docPayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/documents/${workflow.documentId}`);
  }

  const wfPayload: Record<string, unknown> = {
    workflowId: workflow.workflowId,
    threadId: workflow.threadId,
    documentId: workflow.documentId,
    paymentId,
    currentNode: workflow.currentNode,
    status: workflow.status,
    retryCount: workflow.retryCount,
    humanApprovalStatus: workflow.humanApprovalStatus,
    nodeHistoryJson: JSON.stringify(workflow.nodeHistory).slice(0, 24000),
    checkpointJson: JSON.stringify({
      extracted: ext,
      reconciliation: recon,
    }).slice(0, 24000),
    ownerUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (workflow.errorDetails) wfPayload.errorDetails = workflow.errorDetails.slice(0, 1900);

  try {
    await setDoc(doc(db, 'orgs', orgId, 'workflows', workflow.workflowId), wfPayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/workflows/${workflow.workflowId}`);
  }

  if (ext) {
    const safeCurrency = ext.currency && ext.currency.length === 3 ? ext.currency.toUpperCase() : 'INR';
    const payPayload: Record<string, unknown> = {
      documentId: workflow.documentId,
      payerName: (ext.payer_name || 'Unknown Payer').slice(0, 155),
      payeeName: (ext.payee_name || 'Organization').slice(0, 155),
      bankName: (ext.bank_name || 'Unknown Bank').slice(0, 115),
      paymentMethod: (ext.payment_method || 'UNKNOWN').slice(0, 60),
      transactionId: (ext.transaction_id || '').slice(0, 120),
      utrNumber: (ext.utr_number || '').slice(0, 120),
      invoiceNumber: (ext.invoice_number || '').slice(0, 60),
      paymentDate: (ext.payment_date || new Date().toISOString().slice(0, 10)).slice(0, 30),
      amount: Math.max(0, Number(ext.amount || 0)),
      allocatedAmount: Math.max(0, Number(recon?.allocatedAmount || 0)),
      currency: safeCurrency,
      ocrConfidence: Number(ext.ocr_confidence ?? 0),
      extractionConfidence: Number(ext.extraction_confidence ?? 0),
      status: recon?.recommendedStatus || 'PENDING_REVIEW',
      approvalStatus: 'PENDING',
      workflowId: workflow.workflowId,
      provenanceJson: JSON.stringify(ext.provenance || []).slice(0, 11500),
      correctionsJson: JSON.stringify([]),
      version: 1,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (recon?.matchedInvoice?.id) payPayload.invoiceId = recon.matchedInvoice.id;
    if (emailId) payPayload.emailId = emailId;
    if (ext.payer_account_masked) payPayload.payerAccountMasked = ext.payer_account_masked.slice(0, 60);
    if (ext.payee_account_masked) payPayload.payeeAccountMasked = ext.payee_account_masked.slice(0, 60);
    if (ext.upi_reference) payPayload.upiReference = ext.upi_reference.slice(0, 120);
    if (ext.payment_time) payPayload.paymentTime = ext.payment_time.slice(0, 30);
    if (ext.payment_description) payPayload.paymentDescription = ext.payment_description.slice(0, 480);
    if (recon?.matchedBankTx) {
      payPayload.verificationEvidence = `Bank Feed ${recon.matchedBankTx.sourceFeed} (${recon.matchedBankTx.transactionId})`.slice(0, 480);
    }
    if (recon?.note) payPayload.reconciliationNote = recon.note.slice(0, 980);

    try {
      await setDoc(doc(db, 'orgs', orgId, 'payments', paymentId), payPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/payments/${paymentId}`);
    }

    const aprPayload: Record<string, unknown> = {
      paymentId,
      workflowId: workflow.workflowId,
      documentId: workflow.documentId,
      invoiceNumber: (ext.invoice_number || recon?.matchedInvoice?.invoiceNumber || 'Unassigned').slice(0, 60),
      payerName: (ext.payer_name || 'Unknown Payer').slice(0, 155),
      amount: Math.max(0, Number(ext.amount || 0)),
      currency: safeCurrency,
      requiredRole: (recon?.requiredApprovalRole || 'ACCOUNTANT').slice(0, 60),
      reason: (recon?.note || 'Awaiting human verification and approval').slice(0, 480),
      status: 'PENDING',
      requestedByUid: uid,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'orgs', orgId, 'approvals', approvalId), aprPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/approvals/${approvalId}`);
    }
  }

  await appendAuditLog({
    orgId,
    actorUid: uid,
    actorEmail: email,
    action: 'DOCUMENT_WORKFLOW_CHECKPOINTED',
    entityType: 'WORKFLOW',
    entityId: workflow.workflowId,
    correlationId: workflow.threadId,
    summary: `Processed ${filename} (${workflow.status}) at node ${workflow.currentNode}.`,
  });

  return { paymentId, approvalId };
}

export async function decideApprovalAndResumeWorkflow(params: {
  orgId: string;
  user: User;
  approval: ApprovalRequestRecord;
  payment: PaymentRecord;
  workflow?: WorkflowExecutionRecord;
  invoices: InvoiceRecord[];
  decision: 'APPROVED' | 'REJECTED';
  comment: string;
}) {
  const { orgId, user, approval, payment, workflow, invoices, decision, comment } = params;
  const matchedInvoice = invoices.find(
    (inv) =>
      inv.id === payment.invoiceId ||
      (payment.invoiceNumber && inv.invoiceNumber.toLowerCase() === payment.invoiceNumber.toLowerCase()),
  );

  const confirmationId = decision === 'APPROVED' ? makeId('conf') : undefined;
  const slipNumber = `FINR-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const verificationToken = `vrf_${Math.random().toString(36).slice(2, 12)}`;

  let remainingBalance = matchedInvoice ? matchedInvoice.outstandingAmount : 0;
  let allocatedAmount = payment.allocatedAmount || payment.amount;

  try {
    await runTransaction(db, async (tx) => {
      const aprRef = doc(db, 'orgs', orgId, 'approvals', approval.id);
      const payRef = doc(db, 'orgs', orgId, 'payments', payment.id);
      const wfRef = workflow ? doc(db, 'orgs', orgId, 'workflows', workflow.id) : null;

      const paySnap = await tx.get(payRef);
      const currentPayVersion = paySnap.exists() ? Number(paySnap.data()?.version ?? payment.version ?? 1) : (payment.version || 1);

      let invSnapData: InvoiceRecord | null = null;
      const invRef = matchedInvoice ? doc(db, 'orgs', orgId, 'invoices', matchedInvoice.id) : null;
      if (invRef) {
        const invSnap = await tx.get(invRef);
        if (invSnap.exists()) {
          invSnapData = { id: invSnap.id, ...(invSnap.data() as Omit<InvoiceRecord, 'id'>) };
        }
      }

      tx.update(aprRef, {
        status: decision,
        decidedByUid: user.uid,
        decidedByEmail: (user.email || '').slice(0, 250),
        decisionComment: comment.slice(0, 980),
        updatedAt: serverTimestamp(),
      });

      if (decision === 'APPROVED') {
        let nextPayStatus = payment.status;
        if (invRef && invSnapData) {
          const payMinor = Math.round(payment.amount * 100);
          const totalMinor = Math.round(invSnapData.totalAmount * 100);
          const paidMinor = Math.round(invSnapData.paidAmount * 100);
          const newPaidMinor = paidMinor + payMinor;
          const newOutstandingMinor = totalMinor - newPaidMinor;

          const newPaid = Math.round(newPaidMinor) / 100;
          const newOutstanding = Math.round(newOutstandingMinor) / 100;
          remainingBalance = newOutstanding;
          allocatedAmount = Math.min(payment.amount, Math.max(0, invSnapData.outstandingAmount));

          let invStatus: InvoiceRecord['status'] = 'PAID';
          if (newOutstandingMinor > 0) {
            invStatus = 'PARTIALLY_PAID';
            nextPayStatus = 'PARTIALLY_PAID';
          } else if (newOutstandingMinor < 0) {
            invStatus = 'OVERPAID';
            nextPayStatus = 'OVERPAID';
          } else {
            invStatus = 'PAID';
            nextPayStatus = 'PAID';
          }

          tx.update(invRef, {
            paidAmount: newPaid,
            outstandingAmount: newOutstanding,
            status: invStatus,
            version: (invSnapData.version || 1) + 1,
            updatedAt: serverTimestamp(),
          });
        } else {
          nextPayStatus = 'VERIFIED';
        }

        tx.update(payRef, {
          status: nextPayStatus,
          approvalStatus: 'APPROVED',
          allocatedAmount,
          confirmationId,
          verificationEvidence: (
            payment.verificationEvidence || `Manual Finance Approval (${user.email || user.uid})`
          ).slice(0, 480),
          version: currentPayVersion + 1,
          updatedAt: serverTimestamp(),
        });

        if (confirmationId) {
          const confRef = doc(db, 'orgs', orgId, 'confirmations', confirmationId);
          tx.set(confRef, {
            slipNumber: slipNumber.slice(0, 64),
            paymentId: payment.id,
            invoiceNumber: (payment.invoiceNumber || 'Unassigned').slice(0, 60),
            transactionId: (payment.transactionId || payment.utrNumber || payment.id).slice(0, 120),
            payerName: (payment.payerName || 'Payer').slice(0, 155),
            amount: payment.amount,
            allocatedAmount,
            remainingBalance,
            currency: payment.currency && payment.currency.length === 3 ? payment.currency : 'INR',
            verificationToken,
            approvedByEmail: (user.email || '').slice(0, 250),
            ownerUid: payment.ownerUid,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        tx.update(payRef, {
          status: 'REJECTED',
          approvalStatus: 'REJECTED',
          reconciliationNote: `Rejected by ${user.email}: ${comment}`.slice(0, 980),
          version: currentPayVersion + 1,
          updatedAt: serverTimestamp(),
        });
      }

      if (wfRef && workflow) {
        const existingHistory = JSON.parse(workflow.nodeHistoryJson || '[]');
        existingHistory.push({
          node: 'HumanApproval',
          status: 'COMPLETED',
          timestamp: new Date().toISOString(),
          detail: `${decision} by ${user.email}: ${comment}`,
        });
        if (decision === 'APPROVED') {
          existingHistory.push({
            node: 'PaymentConfirmation',
            status: 'COMPLETED',
            timestamp: new Date().toISOString(),
            detail: `Generated confirmation slip ${slipNumber}.`,
          });
        }
        existingHistory.push({
          node: 'AuditLogging',
          status: 'COMPLETED',
          timestamp: new Date().toISOString(),
          detail: `Transaction committed atomically with status ${decision}.`,
        });

        tx.update(wfRef, {
          currentNode: 'AuditLogging',
          status: 'COMPLETED',
          humanApprovalStatus: decision,
          nodeHistoryJson: JSON.stringify(existingHistory).slice(0, 24000),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orgs/${orgId}/approvals/${approval.id}`);
  }

  await appendAuditLog({
    orgId,
    actorUid: user.uid,
    actorEmail: user.email || '',
    action: `PAYMENT_${decision}`,
    entityType: 'PAYMENT',
    entityId: payment.id,
    correlationId: workflow?.threadId || payment.workflowId,
    summary: `${decision} payment ${payment.id} (${payment.currency} ${payment.amount.toFixed(2)}). Comment: ${comment}`,
  });

  return { confirmationId, slipNumber, verificationToken };
}

export async function saveOcrCorrection(params: {
  orgId: string;
  user: User;
  payment: PaymentRecord;
  updates: {
    payerName: string;
    invoiceNumber: string;
    transactionId: string;
    utrNumber: string;
    paymentDate: string;
    amount: number;
    paymentMethod: string;
  };
  reason: string;
  reconciliation: {
    recommendedStatus: PaymentRecord['status'];
    allocatedAmount: number;
    note: string;
    matchedInvoiceId?: string;
    verificationEvidence?: string;
  };
}) {
  const { orgId, user, payment, updates, reason, reconciliation } = params;
  const existingCorrections = JSON.parse(payment.correctionsJson || '[]');
  const fields: Array<keyof typeof updates> = [
    'payerName',
    'invoiceNumber',
    'transactionId',
    'utrNumber',
    'paymentDate',
    'amount',
    'paymentMethod',
  ];

  const nowIso = new Date().toISOString();
  for (const field of fields) {
    if (String(payment[field] ?? '') !== String(updates[field] ?? '')) {
      existingCorrections.push({
        field,
        originalValue: payment[field] ?? null,
        newValue: updates[field],
        correctedBy: user.email || user.uid,
        correctedAt: nowIso,
        reason,
      });
    }
  }

  const provenance = JSON.parse(payment.provenanceJson || '[]');
  provenance.push({
    field: 'human_override',
    value: `${updates.amount} / ${updates.utrNumber || updates.transactionId}`,
    source: 'HUMAN_CORRECTION',
    pageOrRow: user.email || user.uid,
    confidence: 1,
  });

  const payPayload: Record<string, unknown> = {
    payerName: updates.payerName.slice(0, 155),
    invoiceNumber: updates.invoiceNumber.slice(0, 60),
    transactionId: updates.transactionId.slice(0, 120),
    utrNumber: updates.utrNumber.slice(0, 120),
    paymentDate: updates.paymentDate.slice(0, 30),
    amount: updates.amount,
    paymentMethod: updates.paymentMethod.slice(0, 60),
    allocatedAmount: reconciliation.allocatedAmount,
    status: reconciliation.recommendedStatus,
    reconciliationNote: reconciliation.note.slice(0, 980),
    provenanceJson: JSON.stringify(provenance).slice(0, 11500),
    correctionsJson: JSON.stringify(existingCorrections).slice(0, 11500),
    version: (payment.version || 1) + 1,
    updatedAt: serverTimestamp(),
  };
  if (reconciliation.matchedInvoiceId) payPayload.invoiceId = reconciliation.matchedInvoiceId;
  if (reconciliation.verificationEvidence) payPayload.verificationEvidence = reconciliation.verificationEvidence.slice(0, 480);

  try {
    await updateDoc(doc(db, 'orgs', orgId, 'payments', payment.id), payPayload);
    await appendAuditLog({
      orgId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: 'OCR_FIELD_CORRECTION',
      entityType: 'PAYMENT',
      entityId: payment.id,
      correlationId: payment.workflowId,
      summary: `Corrected fields on ${payment.id}. Reason: ${reason}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orgs/${orgId}/payments/${payment.id}`);
  }
}

export async function updateOrganizationSettings(
  orgId: string,
  uid: string,
  email: string,
  updates: Partial<Pick<OrganizationRecord, 'name' | 'currency' | 'tier1Limit' | 'tier2Limit' | 'retentionDays' | 'allowedSenders' | 'autoReplyEnabled' | 'gmailConnected' | 'gmailEmail' | 'gmailHistoryId' | 'gmailWatchExpiration' | 'lastSyncAt'>>,
) {
  const cleanUpdates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(updates)) {
    if (v !== undefined) cleanUpdates[k] = v;
  }
  try {
    await updateDoc(doc(db, 'orgs', orgId), {
      ...cleanUpdates,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      orgId,
      actorUid: uid,
      actorEmail: email,
      action: 'ORG_SETTINGS_UPDATED',
      entityType: 'ORGANIZATION',
      entityId: orgId,
      correlationId: makeId('cfg'),
      summary: `Updated organization configuration (${Object.keys(cleanUpdates).join(', ')}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orgs/${orgId}`);
  }
}

export async function persistIngestedEmailRecord(params: {
  orgId: string;
  uid: string;
  emailRecord: Omit<IngestedEmailRecord, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>;
}) {
  const id = `eml_${params.emailRecord.gmailMessageId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const er = params.emailRecord;
  const payload: Record<string, unknown> = {
    gmailMessageId: er.gmailMessageId.slice(0, 128),
    gmailThreadId: (er.gmailThreadId || er.gmailMessageId).slice(0, 128),
    sender: (er.sender || 'unknown@sender').slice(0, 254),
    subject: (er.subject || '(No Subject)').slice(0, 500),
    classification: er.classification,
    receivedAt: (er.receivedAt || new Date().toISOString()).slice(0, 64),
    attachmentCount: Math.max(0, Math.round(er.attachmentCount || 0)),
    matchedPaymentCount: Math.max(0, Math.round(er.matchedPaymentCount || 0)),
    processingStatus: er.processingStatus,
    ownerUid: params.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (er.recipient) payload.recipient = er.recipient.slice(0, 254);
  if (er.bodyPreview) payload.bodyPreview = er.bodyPreview.slice(0, 7800);
  if (er.correlationSummary) payload.correlationSummary = er.correlationSummary.slice(0, 1480);

  try {
    await setDoc(doc(db, 'orgs', params.orgId, 'emails', id), payload);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgs/${params.orgId}/emails/${id}`);
  }
}

export async function logNotificationDelivery(params: {
  orgId: string;
  uid: string;
  idempotencyKey: string;
  channel: 'GMAIL_REPLY' | 'EMAIL' | 'IN_APP';
  eventType: string;
  recipient: string;
  subject: string;
  status: 'PENDING' | 'SENT' | 'FAILED';
  paymentId?: string;
}) {
  const id = `ntf_${params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)}`;
  try {
    const payload: Record<string, unknown> = {
      idempotencyKey: params.idempotencyKey,
      channel: params.channel,
      eventType: params.eventType,
      recipient: params.recipient,
      subject: params.subject.slice(0, 290),
      status: params.status,
      ownerUid: params.uid,
      createdAt: serverTimestamp(),
    };
    if (params.paymentId) payload.paymentId = params.paymentId;
    await setDoc(doc(db, 'orgs', params.orgId, 'notifications', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgs/${params.orgId}/notifications/${id}`);
  }
}

export async function listUserOrganizations(uid: string): Promise<OrganizationRecord[]> {
  try {
    const q = query(collection(db, 'orgs'), where('ownerUid', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const raw = d.data();
      return {
        id: d.id,
        name: String(raw.name || 'Enterprise Org'),
        ownerUid: String(raw.ownerUid || uid),
        currency: String(raw.currency || 'INR'),
        tier1Limit: Number(raw.tier1Limit ?? 10000),
        tier2Limit: Number(raw.tier2Limit ?? 100000),
        gmailConnected: Boolean(raw.gmailConnected),
        gmailEmail: raw.gmailEmail ? String(raw.gmailEmail) : undefined,
        gmailHistoryId: raw.gmailHistoryId ? String(raw.gmailHistoryId) : undefined,
        gmailWatchExpiration: raw.gmailWatchExpiration ? String(raw.gmailWatchExpiration) : undefined,
        lastSyncAt: raw.lastSyncAt ? String(raw.lastSyncAt) : undefined,
        retentionDays: Number(raw.retentionDays ?? 2555),
        allowedSenders: raw.allowedSenders ? String(raw.allowedSenders) : '',
        autoReplyEnabled: Boolean(raw.autoReplyEnabled),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orgs');
  }
}

export async function createOrganizationWorkspace(
  user: User,
  params: { name: string; currency: string; tier1Limit: number; tier2Limit: number },
): Promise<string> {
  const newOrgId = makeId('org');
  try {
    await setDoc(doc(db, 'orgs', newOrgId), {
      name: params.name.trim().slice(0, 160),
      ownerUid: user.uid,
      currency: params.currency.trim().toUpperCase().slice(0, 3) || 'INR',
      tier1Limit: Math.max(0, Number(params.tier1Limit || 10000)),
      tier2Limit: Math.max(Number(params.tier1Limit || 10000), Number(params.tier2Limit || 100000)),
      gmailConnected: false,
      retentionDays: 2555,
      allowedSenders: '',
      autoReplyEnabled: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'orgs', newOrgId, 'members', user.uid), {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || user.email || 'Org Owner',
      role: 'ORG_ADMIN',
      department: 'Executive Finance',
      branch: 'HQ',
      ownerUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', user.uid), {
      activeOrgId: newOrgId,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      orgId: newOrgId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: 'ORGANIZATION_CREATED',
      entityType: 'ORGANIZATION',
      entityId: newOrgId,
      correlationId: newOrgId,
      summary: `Created enterprise tenant workspace "${params.name}" (${params.currency}).`,
    });
    return newOrgId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgs/${newOrgId}`);
  }
}

export async function switchActiveOrganization(uid: string, targetOrgId: string) {
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeOrgId: targetOrgId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function upsertOrgMember(params: {
  orgId: string;
  actor: User;
  ownerUid: string;
  memberUid: string;
  email: string;
  displayName: string;
  role: RbacRole;
  department: string;
  branch: string;
  isNew: boolean;
}) {
  const ref = doc(db, 'orgs', params.orgId, 'members', params.memberUid);
  try {
    if (params.isNew) {
      await setDoc(ref, {
        uid: params.memberUid,
        email: params.email.trim().slice(0, 250),
        displayName: params.displayName.trim().slice(0, 120),
        role: params.role,
        department: params.department.trim().slice(0, 80) || 'Finance',
        branch: params.branch.trim().slice(0, 80) || 'HQ',
        ownerUid: params.actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: params.displayName.trim().slice(0, 120),
        role: params.role,
        department: params.department.trim().slice(0, 80) || 'Finance',
        branch: params.branch.trim().slice(0, 80) || 'HQ',
        updatedAt: serverTimestamp(),
      });
    }
    await appendAuditLog({
      orgId: params.orgId,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email || '',
      action: params.isNew ? 'RBAC_MEMBER_ADDED' : 'RBAC_ROLE_UPDATED',
      entityType: 'MEMBER',
      entityId: params.memberUid,
      correlationId: makeId('rbac'),
      summary: `${params.isNew ? 'Assigned' : 'Updated'} ${params.email} -> role ${params.role} (${params.department} / ${params.branch}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orgs/${params.orgId}/members/${params.memberUid}`);
  }
}

export async function removeOrgMember(orgId: string, actor: User, memberUid: string) {
  try {
    await deleteDoc(doc(db, 'orgs', orgId, 'members', memberUid));
    await appendAuditLog({
      orgId,
      actorUid: actor.uid,
      actorEmail: actor.email || '',
      action: 'RBAC_MEMBER_REMOVED',
      entityType: 'MEMBER',
      entityId: memberUid,
      correlationId: makeId('rbac'),
      summary: `Removed workspace member ${memberUid}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `orgs/${orgId}/members/${memberUid}`);
  }
}

export async function createCounterpartyRecord(
  orgId: string,
  user: User,
  data: {
    name: string;
    partyType: 'CUSTOMER' | 'VENDOR';
    gstin?: string;
    email?: string;
    phone?: string;
    department: string;
    currency: string;
    paymentTermsDays: number;
    creditLimit: number;
  },
) {
  const id = makeId('pty');
  const payload: Record<string, unknown> = {
    name: data.name.trim().slice(0, 160),
    partyType: data.partyType,
    department: data.department.trim().slice(0, 80) || 'Finance',
    currency: data.currency.trim().toUpperCase().slice(0, 3) || 'INR',
    paymentTermsDays: Math.min(365, Math.max(0, Math.round(data.paymentTermsDays || 30))),
    creditLimit: Math.max(0, Number(data.creditLimit || 0)),
    status: 'ACTIVE',
    ownerUid: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (data.gstin?.trim()) payload.gstin = data.gstin.trim().slice(0, 32);
  if (data.email?.trim()) payload.email = data.email.trim().slice(0, 250);
  if (data.phone?.trim()) payload.phone = data.phone.trim().slice(0, 32);

  try {
    await setDoc(doc(db, 'orgs', orgId, 'counterparties', id), payload);
    await appendAuditLog({
      orgId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: 'COUNTERPARTY_CREATED',
      entityType: data.partyType,
      entityId: id,
      correlationId: id,
      summary: `Registered ${data.partyType.toLowerCase()} "${data.name}" (${data.gstin || 'No GSTIN'}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/counterparties/${id}`);
  }
}

export async function allocatePaymentAcrossInvoices(params: {
  orgId: string;
  user: User;
  payment: PaymentRecord;
  allocations: Array<{ invoiceId: string; amount: number }>;
  reason: string;
}) {
  const { orgId, user, payment, allocations, reason } = params;
  try {
    await runTransaction(db, async (tx) => {
      const payRef = doc(db, 'orgs', orgId, 'payments', payment.id);
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists()) throw new Error('Payment record not found.');
      const payVersion = Number(paySnap.data()?.version ?? payment.version ?? 1);

      const invRefs = allocations.map((a) => doc(db, 'orgs', orgId, 'invoices', a.invoiceId));
      const invSnaps = await Promise.all(invRefs.map((r) => tx.get(r)));

      let totalAllocatedMinor = 0;
      const recordedAllocations: Array<{ invoiceId: string; invoiceNumber: string; allocatedAmount: number; newOutstanding: number }> = [];

      for (let i = 0; i < allocations.length; i += 1) {
        const snap = invSnaps[i];
        if (!snap.exists()) continue;
        const invData = snap.data() as Omit<InvoiceRecord, 'id'>;
        const allocMinor = Math.max(0, Math.round(allocations[i].amount * 100));
        if (allocMinor === 0) continue;

        const totalMinor = Math.round(invData.totalAmount * 100);
        const paidMinor = Math.round(invData.paidAmount * 100) + allocMinor;
        const outstandingMinor = totalMinor - paidMinor;

        const nextInvStatus: InvoiceRecord['status'] =
          outstandingMinor > 0 ? 'PARTIALLY_PAID' : outstandingMinor < 0 ? 'OVERPAID' : 'PAID';

        tx.update(invRefs[i], {
          paidAmount: Math.round(paidMinor) / 100,
          outstandingAmount: Math.round(outstandingMinor) / 100,
          status: nextInvStatus,
          version: (invData.version || 1) + 1,
          updatedAt: serverTimestamp(),
        });

        totalAllocatedMinor += allocMinor;
        recordedAllocations.push({
          invoiceId: snap.id,
          invoiceNumber: invData.invoiceNumber,
          allocatedAmount: Math.round(allocMinor) / 100,
          newOutstanding: Math.round(outstandingMinor) / 100,
        });
      }

      const totalAllocated = Math.round(totalAllocatedMinor) / 100;
      const paymentMinor = Math.round(payment.amount * 100);
      const nextStatus: PaymentRecord['status'] =
        totalAllocatedMinor > paymentMinor ? 'OVERPAID' : totalAllocatedMinor === paymentMinor ? 'PAID' : 'PARTIALLY_PAID';

      tx.update(payRef, {
        allocatedAmount: totalAllocated,
        invoiceNumber: recordedAllocations.map((r) => r.invoiceNumber).join(', ').slice(0, 60),
        invoiceId: recordedAllocations[0]?.invoiceId || payment.invoiceId || '',
        status: nextStatus,
        allocationsJson: JSON.stringify(recordedAllocations).slice(0, 11500),
        reconciliationNote: `Split allocation across ${recordedAllocations.length} invoice(s): ${reason}`.slice(0, 980),
        version: payVersion + 1,
        updatedAt: serverTimestamp(),
      });
    });

    await appendAuditLog({
      orgId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: 'MULTI_INVOICE_ALLOCATION',
      entityType: 'PAYMENT',
      entityId: payment.id,
      correlationId: payment.workflowId,
      summary: `Allocated payment ${payment.id} across ${allocations.length} invoices. Reason: ${reason}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orgs/${orgId}/payments/${payment.id}`);
  }
}

export async function recordPaymentReversalOrRefund(params: {
  orgId: string;
  user: User;
  payment: PaymentRecord;
  actionType: 'REFUNDED' | 'CANCELLED';
  reason: string;
}) {
  const { orgId, user, payment, actionType, reason } = params;
  try {
    await runTransaction(db, async (tx) => {
      const payRef = doc(db, 'orgs', orgId, 'payments', payment.id);
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists()) throw new Error('Payment record not found.');
      const payData = paySnap.data();
      const payVersion = Number(payData?.version ?? payment.version ?? 1);

      const priorAllocations: Array<{ invoiceId: string; allocatedAmount: number }> = payData?.allocationsJson
        ? JSON.parse(String(payData.allocationsJson))
        : payment.invoiceId && payment.allocatedAmount > 0
          ? [{ invoiceId: payment.invoiceId, allocatedAmount: payment.allocatedAmount }]
          : [];

      const invRefs = priorAllocations.map((a) => doc(db, 'orgs', orgId, 'invoices', a.invoiceId));
      const invSnaps = await Promise.all(invRefs.map((r) => tx.get(r)));

      for (let i = 0; i < priorAllocations.length; i += 1) {
        const snap = invSnaps[i];
        if (!snap.exists()) continue;
        const invData = snap.data() as Omit<InvoiceRecord, 'id'>;
        const reverseMinor = Math.round(priorAllocations[i].allocatedAmount * 100);
        const totalMinor = Math.round(invData.totalAmount * 100);
        const newPaidMinor = Math.max(0, Math.round(invData.paidAmount * 100) - reverseMinor);
        const newOutMinor = totalMinor - newPaidMinor;
        const nextInvStatus: InvoiceRecord['status'] =
          newPaidMinor === 0 ? 'OPEN' : newOutMinor > 0 ? 'PARTIALLY_PAID' : 'PAID';

        tx.update(invRefs[i], {
          paidAmount: Math.round(newPaidMinor) / 100,
          outstandingAmount: Math.round(newOutMinor) / 100,
          status: nextInvStatus,
          version: (invData.version || 1) + 1,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(payRef, {
        status: actionType,
        allocatedAmount: 0,
        reconciliationNote: `${actionType} by ${user.email || user.uid} (${new Date().toISOString()}): ${reason}`.slice(0, 980),
        version: payVersion + 1,
        updatedAt: serverTimestamp(),
      });
    });

    await appendAuditLog({
      orgId,
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: `PAYMENT_${actionType}`,
      entityType: 'PAYMENT',
      entityId: payment.id,
      correlationId: payment.workflowId,
      summary: `Non-destructive ${actionType} recorded on ${payment.id}; restored invoice balances. Reason: ${reason}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orgs/${orgId}/payments/${payment.id}`);
  }
}

export async function delegateApprovalRequest(params: {
  orgId: string;
  user: User;
  approval: ApprovalRequestRecord;
  delegatedToEmail: string;
}) {
  try {
    await updateDoc(doc(db, 'orgs', params.orgId, 'approvals', params.approval.id), {
      delegatedToEmail: params.delegatedToEmail.trim().slice(0, 250),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog({
      orgId: params.orgId,
      actorUid: params.user.uid,
      actorEmail: params.user.email || '',
      action: 'APPROVAL_DELEGATED',
      entityType: 'APPROVAL',
      entityId: params.approval.id,
      correlationId: params.approval.workflowId,
      summary: `Delegated approval ${params.approval.id} to ${params.delegatedToEmail}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orgs/${params.orgId}/approvals/${params.approval.id}`);
  }
}

export async function importBankTransactionsBatch(
  orgId: string,
  user: User,
  rows: Array<{
    transactionId: string;
    utrNumber: string;
    payerName: string;
    bankName: string;
    amount: number;
    currency: string;
    valueDate: string;
    status: 'SETTLED' | 'PENDING' | 'REVERSED' | 'FAILED';
    sourceFeed: string;
  }>,
) {
  for (const row of rows) {
    const id = makeId('btx');
    try {
      await setDoc(doc(db, 'orgs', orgId, 'bankTransactions', id), {
        transactionId: row.transactionId.slice(0, 120),
        utrNumber: row.utrNumber.slice(0, 120),
        payerName: row.payerName.slice(0, 155),
        bankName: row.bankName.slice(0, 115),
        amount: Math.max(0.01, Number(row.amount || 0)),
        currency: row.currency.slice(0, 3) || 'INR',
        valueDate: row.valueDate.slice(0, 30),
        status: row.status,
        sourceFeed: row.sourceFeed.slice(0, 75),
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `orgs/${orgId}/bankTransactions/${id}`);
    }
  }
  await appendAuditLog({
    orgId,
    actorUid: user.uid,
    actorEmail: user.email || '',
    action: 'BANK_FEED_CSV_IMPORTED',
    entityType: 'BANK_TRANSACTION',
    entityId: orgId,
    correlationId: makeId('bimp'),
    summary: `Imported ${rows.length} bank settlement feed records.`,
  });
}
