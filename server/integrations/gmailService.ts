import crypto from 'node:crypto';
import { classifyEmailWithAI } from '../ocr/documentProcessor.ts';
import { executeDocumentWorkflow, type WorkflowCheckpointState } from '../workflows/reconciliationGraph.ts';
import { runPythonTaskAsync } from '../pythonBridge.ts';
import type {
  BankTransactionRecord,
  EmailClassification,
  InvoiceRecord,
  PaymentRecord,
} from '../../src/types/finrecon.ts';

interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: { attachmentId?: string; data?: string; size?: number };
  parts?: GmailPart[];
}

export interface DiscoveredAttachment {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  isInline: boolean;
  inlineData?: string;
}

export interface SyncedEmailItem {
  gmailMessageId: string;
  gmailThreadId: string;
  sender: string;
  recipient: string;
  subject: string;
  bodyPreview: string;
  receivedAt: string;
  classification: EmailClassification;
  classificationRationale: string;
  attachments: Array<{
    attachmentId: string;
    filename: string;
    mimeType: string;
    size: number;
    isInline: boolean;
    previewDataUrl?: string;
    workflow?: WorkflowCheckpointState;
    error?: string;
  }>;
  correlationSummary: string;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64');
}

function getHeader(headers: Array<{ name?: string; value?: string }> | undefined, name: string): string {
  if (!headers) return '';
  const hit = headers.find((h) => h.name?.toLowerCase() === name.toLowerCase());
  return hit?.value || '';
}

function extractBodyText(part: GmailPart | undefined): string {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) {
    return decodeBase64Url(part.body.data).toString('utf8');
  }
  if (part.parts) {
    for (const child of part.parts) {
      const text = extractBodyText(child);
      if (text) return text;
    }
  }
  if (part.mimeType === 'text/html' && part.body?.data) {
    const html = decodeBase64Url(part.body.data).toString('utf8');
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

export function discoverMimeAttachments(part: GmailPart | undefined, acc: DiscoveredAttachment[] = []): DiscoveredAttachment[] {
  if (!part) return acc;
  const disposition = getHeader(part.headers, 'Content-Disposition').toLowerCase();
  const isInline = disposition.includes('inline');
  if (part.filename && part.filename.trim() !== '' && (part.body?.attachmentId || part.body?.data)) {
    acc.push({
      attachmentId: part.body.attachmentId || `inline_${acc.length + 1}`,
      filename: part.filename,
      mimeType: part.mimeType || 'application/octet-stream',
      size: part.body.size || 0,
      isInline,
      inlineData: part.body.data,
    });
  }
  if (part.parts) {
    for (const child of part.parts) {
      discoverMimeAttachments(child, acc);
    }
  }
  return acc;
}

export async function fetchGmailProfile(accessToken: string) {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gmail API profile error (${res.status}): ${body}`);
  }
  return (await res.json()) as {
    emailAddress: string;
    messagesTotal: number;
    threadsTotal: number;
    historyId: string;
  };
}

export async function syncGmailMessages(params: {
  accessToken: string;
  maxResults?: number;
  query?: string;
  alreadyIngestedIds: Set<string>;
  existingPayments: PaymentRecord[];
  existingDocumentHashes: string[];
  invoices: InvoiceRecord[];
  bankTransactions: BankTransactionRecord[];
  orgPolicy: { tier1Limit: number; tier2Limit: number };
  allowedSenders?: string;
}): Promise<{ profile: { emailAddress: string; historyId: string }; synced: SyncedEmailItem[] }> {
  const profile = await fetchGmailProfile(params.accessToken);
  const qParam = params.query
    ? encodeURIComponent(params.query)
    : encodeURIComponent('has:attachment OR payment OR receipt OR invoice OR UTR OR NEFT OR UPI');

  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${params.maxResults ?? 8}&q=${qParam}`,
    { headers: { Authorization: `Bearer ${params.accessToken}` } },
  );
  if (!listRes.ok) {
    const body = await listRes.text();
    throw new Error(`Gmail list messages failed (${listRes.status}): ${body}`);
  }

  const listJson = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
  const refs = (listJson.messages || []).filter((m) => !params.alreadyIngestedIds.has(m.id));
  const allowedList = (params.allowedSenders || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const synced: SyncedEmailItem[] = [];
  const runningPayments = [...params.existingPayments];
  const runningHashes = [...params.existingDocumentHashes];

  for (const ref of refs.slice(0, 6)) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${ref.id}?format=full`,
      { headers: { Authorization: `Bearer ${params.accessToken}` } },
    );
    if (!msgRes.ok) continue;

    const msg = (await msgRes.json()) as {
      id: string;
      threadId: string;
      internalDate?: string;
      snippet?: string;
      payload?: GmailPart;
    };

    const headers = msg.payload?.headers;
    const sender = getHeader(headers, 'From') || 'unknown@sender';
    const recipient = getHeader(headers, 'To') || profile.emailAddress;
    const subject = getHeader(headers, 'Subject') || '(No Subject)';
    const receivedAt = msg.internalDate
      ? new Date(Number(msg.internalDate)).toISOString()
      : new Date().toISOString();
    const bodyText = extractBodyText(msg.payload) || msg.snippet || '';

    if (allowedList.length > 0 && !allowedList.some((allowed) => sender.toLowerCase().includes(allowed))) {
      continue;
    }

    const discovered = discoverMimeAttachments(msg.payload);
    const { classification, rationale } = await classifyEmailWithAI({
      sender,
      subject,
      body: bodyText,
      attachmentNames: discovered.map((a) => a.filename),
    });

    const processedAttachments: SyncedEmailItem['attachments'] = [];

    // Process each attachment independently (partial failures do not abort sibling attachments)
    for (const att of discovered) {
      try {
        let buffer: Buffer;
        if (att.inlineData) {
          buffer = decodeBase64Url(att.inlineData);
        } else {
          const attRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}/attachments/${att.attachmentId}`,
            { headers: { Authorization: `Bearer ${params.accessToken}` } },
          );
          if (!attRes.ok) {
            throw new Error(`Attachment download failed (${attRes.status})`);
          }
          const attJson = (await attRes.json()) as { data?: string };
          if (!attJson.data) throw new Error('Empty attachment payload from Gmail API');
          buffer = decodeBase64Url(attJson.data);
        }

        const wf = await executeDocumentWorkflow({
          buffer,
          filename: att.filename,
          mimeType: att.mimeType,
          existingPayments: runningPayments,
          existingDocumentHashes: runningHashes,
          invoices: params.invoices,
          bankTransactions: params.bankTransactions,
          orgPolicy: params.orgPolicy,
          emailContext: { sender, subject, body: bodyText },
        });

        let previewDataUrl: string | undefined;
        if (att.mimeType.startsWith('image/') && buffer.length <= 240000) {
          previewDataUrl = `data:${att.mimeType};base64,${buffer.toString('base64')}`;
        }

        if (wf.extracted) {
          runningHashes.push(wf.sha256);
          runningPayments.push({
            id: `temp_${wf.documentId}`,
            documentId: wf.documentId,
            payerName: wf.extracted.payer_name || '',
            payeeName: wf.extracted.payee_name || '',
            bankName: wf.extracted.bank_name || '',
            paymentMethod: wf.extracted.payment_method || '',
            transactionId: wf.extracted.transaction_id || '',
            utrNumber: wf.extracted.utr_number || '',
            invoiceNumber: wf.extracted.invoice_number || '',
            paymentDate: wf.extracted.payment_date || '',
            amount: wf.extracted.amount,
            allocatedAmount: wf.reconciliation?.allocatedAmount || 0,
            currency: wf.extracted.currency,
            ocrConfidence: wf.extracted.ocr_confidence,
            extractionConfidence: wf.extracted.extraction_confidence,
            status: wf.reconciliation?.recommendedStatus || 'PENDING_REVIEW',
            approvalStatus: 'PENDING',
            workflowId: wf.workflowId,
            version: 1,
            ownerUid: '',
          });
        }

        processedAttachments.push({
          attachmentId: att.attachmentId,
          filename: att.filename,
          mimeType: att.mimeType,
          size: buffer.length,
          isInline: att.isInline,
          previewDataUrl,
          workflow: wf,
        });
      } catch (err) {
        processedAttachments.push({
          attachmentId: att.attachmentId,
          filename: att.filename,
          mimeType: att.mimeType,
          size: att.size,
          isInline: att.isInline,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Multi-Document Correlation across attachments via Python accuracy engine
    const correlation = await runPythonTaskAsync<{
      distinctPaymentCount: number;
      uniqueUtrCount: number;
      uniqueInvoiceRefs: string[];
      dedupedTotalAmount: number;
      contradictions: string[];
      correlationSummary: string;
    }>('correlate_email', {
      classification,
      rationale,
      attachments: processedAttachments,
    });

    synced.push({
      gmailMessageId: msg.id,
      gmailThreadId: msg.threadId,
      sender,
      recipient,
      subject,
      bodyPreview: bodyText.slice(0, 4000),
      receivedAt,
      classification,
      classificationRationale: rationale,
      attachments: processedAttachments,
      correlationSummary: correlation.correlationSummary,
    });
  }

  return {
    profile: { emailAddress: profile.emailAddress, historyId: profile.historyId },
    synced,
  };
}

export async function sendGmailConfirmationReply(params: {
  accessToken: string;
  to: string;
  subject: string;
  bodyText: string;
  threadId?: string;
  pdfBuffer: Buffer;
  pdfFilename: string;
}): Promise<{ id: string; threadId: string }> {
  const boundary = `finrecon_${crypto.randomBytes(8).toString('hex')}`;
  const safeSubject = params.subject.startsWith('Re:') ? params.subject : `Re: ${params.subject}`;

  const mimeLines = [
    `To: ${params.to}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.bodyText,
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${params.pdfFilename}"`,
    `Content-Disposition: attachment; filename="${params.pdfFilename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    params.pdfBuffer.toString('base64'),
    `--${boundary}--`,
  ];

  const raw = Buffer.from(mimeLines.join('\r\n'))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const payload: Record<string, string> = { raw };
  if (params.threadId) {
    payload.threadId = params.threadId;
  }

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail send failed (${res.status}): ${errText}`);
  }

  return (await res.json()) as { id: string; threadId: string };
}

export function parsePubSubPushPayload(body: any): { emailAddress: string; historyId: string; messageId: string } {
  if (!body?.message?.data) {
    throw new Error('Invalid Pub/Sub push payload: missing message.data');
  }
  const decoded = decodeBase64Url(String(body.message.data)).toString('utf8');
  const parsed = JSON.parse(decoded) as { emailAddress?: string; historyId?: string | number };
  if (!parsed.emailAddress || !parsed.historyId) {
    throw new Error('Decoded Pub/Sub payload missing emailAddress or historyId');
  }
  return {
    emailAddress: String(parsed.emailAddress),
    historyId: String(parsed.historyId),
    messageId: String(body.message.messageId || ''),
  };
}
