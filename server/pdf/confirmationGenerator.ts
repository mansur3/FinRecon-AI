import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

export interface ConfirmationPdfInput {
  organizationName: string;
  slipNumber: string;
  paymentId: string;
  transactionId: string;
  utrNumber: string;
  invoiceNumber: string;
  payerName: string;
  payeeName: string;
  amount: number;
  allocatedAmount: number;
  remainingBalance: number;
  currency: string;
  paymentDate: string;
  paymentMethod: string;
  verificationEvidence: string;
  approvedByEmail: string;
  verificationToken: string;
  verificationUrl: string;
}

export async function generateConfirmationSlipPdf(input: ConfirmationPdfInput): Promise<Buffer> {
  const qrDataUrl = await QRCode.toDataURL(input.verificationUrl, {
    width: 140,
    margin: 1,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
  const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    // Header band
    doc.rect(0, 0, doc.page.width, 92).fill('#0F172A');
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(input.organizationName || 'FinRecon AI Enterprise', 48, 28);
    doc
      .fillColor('#94A3B8')
      .font('Helvetica')
      .fontSize(10)
      .text('INTERNAL PAYMENT CONFIRMATION SLIP — NOT AN OFFICIAL BANK RECEIPT', 48, 54);

    // Slip metadata row
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12).text(`Slip No: ${input.slipNumber}`, 48, 114);
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(9.5)
      .text(`Generated: ${new Date().toISOString()}`, 48, 132)
      .text(`Verification Token: ${input.verificationToken}`, 48, 146);

    // QR Code top right
    doc.image(qrBuffer, doc.page.width - 150, 108, { width: 96, height: 96 });
    doc
      .fillColor('#64748B')
      .fontSize(7.5)
      .text('Scan to verify record', doc.page.width - 150, 208, { width: 96, align: 'center' });

    // Divider
    doc.moveTo(48, 224).lineTo(doc.page.width - 48, 224).strokeColor('#CBD5E1').lineWidth(1).stroke();

    // Financial details grid
    const rows: Array<[string, string]> = [
      ['Payment Reference', input.paymentId],
      ['Invoice Number', input.invoiceNumber || 'Unassigned'],
      ['Payer Name', input.payerName || 'N/A'],
      ['Payee Name', input.payeeName || input.organizationName],
      ['Payment Method', input.paymentMethod || 'N/A'],
      ['Transaction ID', input.transactionId || 'N/A'],
      ['UTR Reference', input.utrNumber || 'N/A'],
      ['Payment Date', input.paymentDate || 'N/A'],
      ['Payment Amount', `${input.currency} ${input.amount.toFixed(2)}`],
      ['Amount Allocated to Invoice', `${input.currency} ${input.allocatedAmount.toFixed(2)}`],
      ['Remaining Invoice Balance', `${input.currency} ${input.remainingBalance.toFixed(2)}`],
      ['Verification Evidence', input.verificationEvidence || 'Authorized Finance Approval'],
      ['Approved By', input.approvedByEmail],
    ];

    let y = 244;
    for (const [label, value] of rows) {
      doc.fillColor('#475569').font('Helvetica-Bold').fontSize(9.5).text(label, 48, y, { width: 190 });
      doc.fillColor('#0F172A').font('Helvetica').fontSize(9.5).text(value, 250, y, { width: 295 });
      y += 22;
      doc.moveTo(48, y - 6).lineTo(doc.page.width - 48, y - 6).strokeColor('#F1F5F9').lineWidth(0.75).stroke();
    }

    // Compliance disclaimer footer
    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(8)
      .text(
        'Compliance Notice: This document is an internally generated payment confirmation issued by FinRecon AI after authorized human approval. ' +
          'It records ledger allocation and verification metadata and does not constitute an official bank-issued settlement statement.',
        48,
        doc.page.height - 90,
        { width: doc.page.width - 96 },
      );

    doc.end();
  });
}
