import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { executeDocumentWorkflow } from './server/workflows/reconciliationGraph.ts';
import { runDeterministicReconciliation } from './server/reconciliation/engine.ts';
import { generateConfirmationSlipPdf } from './server/pdf/confirmationGenerator.ts';
import {
  fetchGmailProfile,
  syncGmailMessages,
  sendGmailConfirmationReply,
  parsePubSubPushPayload,
} from './server/integrations/gmailService.ts';
import { metricsStore } from './server/pythonBridge.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '15mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

// In-memory Pub/Sub cursor idempotency tracker for webhook deduplication
const webhookCursorCache = new Map<string, string>();

function formatApiError(error: unknown, fallback: string): string {
  if (!error) return fallback;
  const anyErr = error as {
    message?: string;
    data$?: { error?: { message?: string; status?: string; code?: number } };
    error?: { message?: string };
  };
  const nestedMsg = anyErr?.data$?.error?.message || anyErr?.error?.message;
  if (nestedMsg) return nestedMsg;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

app.get('/api/v1/health', (_req, res) => {
  res.json({ status: 'ok', service: 'FinRecon AI', timestamp: new Date().toISOString() });
});

// Document upload + OCR + AI Extraction + Reconciliation Workflow
app.post('/api/v1/documents/process', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }

    const existingPayments = JSON.parse(req.body.existingPayments || '[]');
    const existingDocumentHashes = JSON.parse(req.body.existingDocumentHashes || '[]');
    const invoices = JSON.parse(req.body.invoices || '[]');
    const bankTransactions = JSON.parse(req.body.bankTransactions || '[]');
    const orgPolicy = JSON.parse(req.body.orgPolicy || '{"tier1Limit":10000,"tier2Limit":100000}');

    const workflowResult = await executeDocumentWorkflow({
      buffer: req.file.buffer,
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      existingPayments,
      existingDocumentHashes,
      invoices,
      bankTransactions,
      orgPolicy,
    });

    let previewDataUrl: string | undefined;
    if (req.file.mimetype.startsWith('image/') && req.file.size <= 240000) {
      previewDataUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
    }

    res.json({
      workflow: workflowResult,
      previewDataUrl,
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      filename: req.file.originalname,
    });
  } catch (error) {
    const msg = formatApiError(error, 'Failed to process financial document.');
    console.error('Document processing error:', msg);
    res.status(500).json({ error: msg });
  }
});

// Re-evaluate deterministic reconciliation after human OCR correction or multi-invoice split allocation
app.post(['/api/v1/reconciliation/evaluate', '/api/v1/reconciliation/run'], (req, res) => {
  try {
    const {
      extracted,
      documentSha256,
      existingPayments,
      existingDocumentHashes,
      invoices,
      bankTransactions,
      orgPolicy,
      splitTargets,
    } = req.body;

    const result = runDeterministicReconciliation({
      extracted,
      documentSha256: documentSha256 || '',
      existingPayments: existingPayments || [],
      existingDocumentHashes: existingDocumentHashes || [],
      invoices: invoices || [],
      bankTransactions: bankTransactions || [],
      orgPolicy: orgPolicy || { tier1Limit: 10000, tier2Limit: 100000 },
      splitTargets: splitTargets || undefined,
    });

    res.json({ reconciliation: result });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Reconciliation evaluation failed.',
    });
  }
});

// Observability & Python Precision Engine Telemetry
app.get('/api/v1/metrics', (_req, res) => {
  res.json({
    engine: 'python-3.11-decimal',
    metrics: metricsStore,
    avgPythonMs: metricsStore.pythonInvocations
      ? Math.round(metricsStore.pythonTotalMs / metricsStore.pythonInvocations)
      : 0,
    avgOcrMs: metricsStore.ocrDocumentsProcessed
      ? Math.round(metricsStore.ocrTotalMs / metricsStore.ocrDocumentsProcessed)
      : 0,
    timestamp: new Date().toISOString(),
  });
});

// Generate PDF Payment Confirmation Slip with QR Code
app.post('/api/v1/payments/:id/confirmation', async (req, res) => {
  try {
    const paymentId = req.params.id;
    const payload = req.body;
    const appUrl = process.env.APP_URL || 'https://finrecon.ai';
    const verificationUrl = `${appUrl}/?verify=${encodeURIComponent(payload.verificationToken || paymentId)}`;

    const pdfBuffer = await generateConfirmationSlipPdf({
      organizationName: payload.organizationName || 'FinRecon Enterprise',
      slipNumber: payload.slipNumber || `CONF-${paymentId.slice(-6).toUpperCase()}`,
      paymentId,
      transactionId: payload.transactionId || '',
      utrNumber: payload.utrNumber || '',
      invoiceNumber: payload.invoiceNumber || '',
      payerName: payload.payerName || '',
      payeeName: payload.payeeName || '',
      amount: Number(payload.amount || 0),
      allocatedAmount: Number(payload.allocatedAmount || 0),
      remainingBalance: Number(payload.remainingBalance || 0),
      currency: payload.currency || 'INR',
      paymentDate: payload.paymentDate || new Date().toISOString().slice(0, 10),
      paymentMethod: payload.paymentMethod || 'BANK_TRANSFER',
      verificationEvidence: payload.verificationEvidence || 'Authorized Finance Sign-off',
      approvedByEmail: payload.approvedByEmail || 'finance@org.local',
      verificationToken: payload.verificationToken || paymentId,
      verificationUrl,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${payload.slipNumber || 'confirmation'}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    console.error('PDF generation failed:', error);
    res.status(500).json({ error: 'Failed to generate confirmation PDF.' });
  }
});

// Gmail Status
app.get('/api/v1/integrations/gmail/status', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Missing Gmail OAuth access token.' });
      return;
    }
    const profile = await fetchGmailProfile(token);
    res.json({ connected: true, profile });
  } catch (error) {
    res.status(400).json({
      connected: false,
      error: error instanceof Error ? error.message : 'Unable to fetch Gmail status.',
    });
  }
});

// Gmail Sync & AI Multi-Attachment Pipeline
app.post('/api/v1/integrations/gmail/sync', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Missing Gmail OAuth access token.' });
      return;
    }

    const {
      alreadyIngestedIds = [],
      existingPayments = [],
      existingDocumentHashes = [],
      invoices = [],
      bankTransactions = [],
      orgPolicy = { tier1Limit: 10000, tier2Limit: 100000 },
      allowedSenders = '',
      query = '',
      maxResults = 6,
    } = req.body || {};

    const result = await syncGmailMessages({
      accessToken: token,
      maxResults,
      query,
      alreadyIngestedIds: new Set(alreadyIngestedIds),
      existingPayments,
      existingDocumentHashes,
      invoices,
      bankTransactions,
      orgPolicy,
      allowedSenders,
    });

    res.json(result);
  } catch (error) {
    const msg = formatApiError(error, 'Gmail synchronization failed.');
    console.error('Gmail sync error:', msg);
    res.status(500).json({ error: msg });
  }
});

// Gmail Pub/Sub Push Webhook Handler
app.post('/api/v1/integrations/gmail/webhook', (req, res) => {
  try {
    const parsed = parsePubSubPushPayload(req.body);
    const prevCursor = webhookCursorCache.get(parsed.emailAddress);
    const isOutOfOrder = prevCursor && Number(parsed.historyId) <= Number(prevCursor);
    if (!isOutOfOrder) {
      webhookCursorCache.set(parsed.emailAddress, parsed.historyId);
    }
    res.status(202).json({
      accepted: true,
      emailAddress: parsed.emailAddress,
      historyId: parsed.historyId,
      previousCursor: prevCursor || null,
      deduplicated: Boolean(isOutOfOrder),
      status: isOutOfOrder ? 'IGNORED_STALE_CURSOR' : 'ENQUEUED_HISTORY_SYNC',
    });
  } catch (error) {
    res.status(400).json({
      accepted: false,
      error: error instanceof Error ? error.message : 'Invalid Pub/Sub notification.',
    });
  }
});

// Approved Gmail Confirmation Reply Sender
app.post('/api/v1/integrations/gmail/reply', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Missing Gmail OAuth access token.' });
      return;
    }

    const { to, subject, bodyText, threadId, confirmationPayload } = req.body;
    if (!to || !subject || !bodyText) {
      res.status(400).json({ error: 'Recipient, subject, and bodyText are required.' });
      return;
    }

    const appUrl = process.env.APP_URL || 'https://finrecon.ai';
    const verificationUrl = `${appUrl}/?verify=${encodeURIComponent(confirmationPayload?.verificationToken || 'slip')}`;
    const pdfBuffer = await generateConfirmationSlipPdf({
      ...(confirmationPayload || {}),
      verificationUrl,
    });

    const sent = await sendGmailConfirmationReply({
      accessToken: token,
      to,
      subject,
      bodyText,
      threadId,
      pdfBuffer,
      pdfFilename: `${confirmationPayload?.slipNumber || 'PaymentConfirmation'}.pdf`,
    });

    res.json({ sent: true, messageId: sent.id, threadId: sent.threadId });
  } catch (error) {
    console.error('Gmail reply error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to send Gmail confirmation reply.',
    });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FinRecon AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
