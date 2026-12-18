import { GoogleGenAI } from '@google/genai';

let sharedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  if (!sharedClient) {
    sharedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return sharedClient;
}

export const EXTRACTION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    document_type: {
      type: 'string',
      description:
        'Classified financial document type: BANK_PAYMENT_RECEIPT, UPI_SCREENSHOT, NEFT_RECEIPT, RTGS_RECEIPT, IMPS_SLIP, CHEQUE_DOCUMENT, BANK_TRANSFER_CONFIRMATION, CUSTOMER_INVOICE, VENDOR_INVOICE, CREDIT_NOTE, DEBIT_NOTE, REFUND_RECEIPT, BANK_STATEMENT, or UNSUPPORTED.',
    },
    payer_name: { type: 'string', description: 'Payer name or empty string if unavailable' },
    payee_name: { type: 'string', description: 'Payee name or empty string if unavailable' },
    payer_account_masked: {
      type: 'string',
      description: 'Masked account number such as XXXX4821, or empty string if unavailable. Never include CVV/PIN/passwords.',
    },
    payee_account_masked: { type: 'string' },
    bank_name: { type: 'string' },
    payment_method: {
      type: 'string',
      description: 'UPI, NEFT, RTGS, IMPS, CHEQUE, WIRE, CARD, or empty string if unavailable',
    },
    transaction_id: { type: 'string' },
    utr_number: { type: 'string' },
    upi_reference: { type: 'string' },
    invoice_number: { type: 'string' },
    payment_date: { type: 'string', description: 'ISO YYYY-MM-DD if determinable, or empty string' },
    payment_time: { type: 'string' },
    amount: { type: 'number', description: 'Primary payment amount as numeric decimal, 0 if missing' },
    currency: { type: 'string', description: '3-letter ISO currency code, default INR' },
    payment_description: { type: 'string' },
    ocr_confidence: { type: 'number', description: '0.0 to 1.0 confidence in visual/text readability' },
    extraction_confidence: { type: 'number', description: '0.0 to 1.0 confidence in semantic field mapping' },
    raw_text: { type: 'string', description: 'Verbatim OCR text extracted from the document' },
    missing_fields: {
      type: 'array',
      items: { type: 'string' },
    },
    validation_errors: {
      type: 'array',
      items: { type: 'string' },
    },
    provenance: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field: { type: 'string' },
          value: { type: 'string' },
          source: {
            type: 'string',
            enum: [
              'EMAIL_SUBJECT',
              'EMAIL_BODY',
              'PDF_TEXT',
              'OCR_PAGE',
              'EXCEL_CELL',
              'CSV_ROW',
              'DOCX_TABLE',
            ],
            description: 'OCR_PAGE, PDF_TEXT, EXCEL_CELL, CSV_ROW, DOCX_TABLE, EMAIL_SUBJECT, or EMAIL_BODY',
          },
          pageOrRow: { type: 'string' },
          confidence: { type: 'number' },
        },
        required: ['field', 'value', 'source', 'confidence'],
      },
    },
    additional_transactions: {
      type: 'array',
      description: 'Additional payment rows if the document is a multi-row statement or spreadsheet.',
      items: {
        type: 'object',
        properties: {
          payer_name: { type: 'string' },
          transaction_id: { type: 'string' },
          utr_number: { type: 'string' },
          invoice_number: { type: 'string' },
          payment_date: { type: 'string' },
          amount: { type: 'number' },
          currency: { type: 'string' },
          row_ref: { type: 'string' },
        },
        required: ['amount', 'currency', 'row_ref'],
      },
    },
  },
  required: [
    'document_type',
    'amount',
    'currency',
    'ocr_confidence',
    'extraction_confidence',
    'raw_text',
    'missing_fields',
    'validation_errors',
    'provenance',
  ],
};
