// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import { CartReceiptData, TransactionReceipt } from '../types';

export const OFFICIAL_RECEIPT_DISCLAIMER = 'This is not a payment receipt. Pay at the till.';

function cleanAsciiForPdf(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfLiteral(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapTextToWidth(text: string, maxChars: number): string[] {
  const clean = cleanAsciiForPdf(text);
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w.length > maxChars ? w.slice(0, maxChars) : w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w.length > maxChars ? w.slice(0, maxChars) : w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function formatReceiptLines(receipt: CartReceiptData): string[] {
  const lines: string[] = [];
  const store = cleanAsciiForPdf(receipt.storeName || 'Supermarket');
  const branch = cleanAsciiForPdf(receipt.branchName || 'Branch');
  const parsedDate = new Date(receipt.dateIso);
  const dateDisplay = Number.isNaN(parsedDate.getTime())
    ? cleanAsciiForPdf(receipt.dateIso)
    : parsedDate.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  lines.push(`SMART CART SUMMARY`);
  lines.push(`Store: ${store}`);
  lines.push(`Branch: ${branch}`);
  if (receipt.branchAddress || receipt.branchCity) {
    lines.push(
      `Location: ${cleanAsciiForPdf(
        [receipt.branchAddress, receipt.branchCity].filter(Boolean).join(', ')
      )}`
    );
  }
  lines.push(`Date: ${dateDisplay}`);
  lines.push(`Cart Code: ${cleanAsciiForPdf(receipt.shortCode || '')}`);
  lines.push(`Status: ${cleanAsciiForPdf(receipt.status || 'locked').toUpperCase()}`);
  lines.push('----------------------------------------------------------------');
  lines.push('ITEMS');

  for (const item of receipt.items || []) {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
    const unitKes = Number(item.unitPriceKes) || 0;
    const totalKes = Number(item.lineTotalKes) || 0;
    const itemHeading = `${qty}x ${cleanAsciiForPdf(item.name)}`;
    const wrappedName = wrapTextToWidth(itemHeading, 58);
    for (const part of wrappedName) {
      lines.push(`  ${part}`);
    }
    lines.push(
      `     @ KES ${unitKes.toLocaleString('en-KE')} each   ->   KES ${totalKes.toLocaleString('en-KE')}`
    );
  }

  lines.push('----------------------------------------------------------------');
  lines.push(`Subtotal: KES ${(Number(receipt.subtotalKes) || 0).toLocaleString('en-KE')}`);
  if ((Number(receipt.promoDiscountKes) || 0) > 0) {
    lines.push(
      `Promotions Saved: -KES ${Number(receipt.promoDiscountKes).toLocaleString('en-KE')}`
    );
  }
  if (receipt.couponCode) {
    lines.push(
      `Coupon ${cleanAsciiForPdf(receipt.couponCode)}: -KES ${(
        Number(receipt.couponDiscountKes) || 0
      ).toLocaleString('en-KE')}`
    );
  }
  lines.push(`TOTAL: KES ${(Number(receipt.finalTotalKes) || 0).toLocaleString('en-KE')}`);
  lines.push(
    `Loyalty Points Earned: ${(Number(receipt.loyaltyPointsEarned) || 0).toLocaleString('en-KE')} pts`
  );
  if (receipt.loyaltyHoldStatus === 'held') {
    lines.push(`Loyalty Status: Pending till confirmation`);
  }
  lines.push('----------------------------------------------------------------');
  lines.push(cleanAsciiForPdf(receipt.receiptDisclaimer || OFFICIAL_RECEIPT_DISCLAIMER));

  return lines;
}

/**
 * Builds a clean, standards-compliant PDF-1.4 document strictly on the device
 * with zero third-party packages or external network calls.
 */
export function buildReceiptPdfBytes(receipt: CartReceiptData): Uint8Array {
  const lines = formatReceiptLines(receipt);
  const linesPerPage = 44;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) {
    pages.push([OFFICIAL_RECEIPT_DISCLAIMER]);
  }

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // 3: Font (Courier / Helvetica)
  // 4: Bold Font (Helvetica-Bold)
  // For each page p (0..N-1):
  //   pageObj = 5 + p * 2
  //   contentObj = 5 + p * 2 + 1
  const objects: Array<{ id: number; body: string }> = [];
  const pageIds: number[] = [];

  for (let p = 0; p < pages.length; p++) {
    const pageObjId = 5 + p * 2;
    const contentObjId = pageObjId + 1;
    pageIds.push(pageObjId);

    const streamOps: string[] = ['BT'];
    let y = 760;
    const pageLines = pages[p];
    for (let idx = 0; idx < pageLines.length; idx++) {
      const line = pageLines[idx];
      const isTitle = p === 0 && idx === 0;
      const isTotal = line.startsWith('TOTAL:');
      const isDisclaimer = line === OFFICIAL_RECEIPT_DISCLAIMER;
      const fontRef = isTitle || isTotal || isDisclaimer ? '/F2' : '/F1';
      const fontSize = isTitle ? 14 : isTotal ? 12 : 10;
      streamOps.push(`${fontRef} ${fontSize} Tf`);
      streamOps.push(`1 0 0 1 44 ${y} Tm`);
      streamOps.push(`(${escapePdfLiteral(line)}) Tj`);
      y -= isTitle ? 22 : 15;
    }
    streamOps.push('ET');
    const contentStream = streamOps.join('\n');
    const byteLen = new TextEncoder().encode(contentStream).length;

    objects.push({
      id: pageObjId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`,
    });
    objects.push({
      id: contentObjId,
      body: `<< /Length ${byteLen} >>\nstream\n${contentStream}\nendstream`,
    });
  }

  const allObjects: Array<{ id: number; body: string }> = [
    { id: 1, body: `<< /Type /Catalog /Pages 2 0 R >>` },
    {
      id: 2,
      body: `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
    },
    { id: 3, body: `<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>` },
    { id: 4, body: `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>` },
    ...objects,
  ].sort((a, b) => a.id - b.id);

  let pdfStr = '%PDF-1.4\n';
  const offsets: number[] = [0];
  const encoder = new TextEncoder();

  for (const obj of allObjects) {
    offsets.push(encoder.encode(pdfStr).length);
    pdfStr += `${obj.id} 0 obj\n${obj.body}\nendobj\n`;
  }

  const xrefOffset = encoder.encode(pdfStr).length;
  pdfStr += `xref\n0 ${allObjects.length + 1}\n`;
  pdfStr += `0000000000 65535 f \n`;
  for (let i = 1; i <= allObjects.length; i++) {
    pdfStr += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdfStr += `trailer\n<< /Size ${allObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return encoder.encode(pdfStr);
}

export function buildReceiptPdfBlob(receipt: CartReceiptData): Blob {
  const bytes = buildReceiptPdfBytes(receipt);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'application/pdf' });
}

export function receiptFromTransactionReceipt(r: TransactionReceipt): CartReceiptData {
  return {
    cartId: r.id,
    shortCode: r.shortCode,
    status: r.status,
    storeName: r.supermarketName || 'Supermarket',
    branchName: r.branchName || 'Branch',
    branchAddress: r.branchAddress,
    branchCity: r.branchCity,
    dateIso: r.verifiedAt || r.finishedAt || r.updatedAt || r.createdAt,
    items: (r.items || []).map((it) => ({
      name: it.name,
      quantity: it.quantity,
      unitPriceKes: it.lockedPrice,
      lineTotalKes: it.effectiveTotal,
    })),
    subtotalKes: r.subtotal,
    promoDiscountKes: r.promoDiscountTotal ?? Math.max(0, r.totalDiscount - (r.couponDiscountKes || 0)),
    couponCode: r.appliedCouponCode || null,
    couponDiscountKes: r.couponDiscountKes || 0,
    finalTotalKes: r.finalTotal,
    loyaltyPointsEarned: r.loyaltyPointsEarned || 0,
    loyaltyHoldStatus: r.loyaltyHoldStatus || 'none',
    noPaymentInApp: true,
    receiptDisclaimer: OFFICIAL_RECEIPT_DISCLAIMER,
  };
}

export function downloadReceiptPdfFile(receipt: CartReceiptData): string {
  const blob = buildReceiptPdfBlob(receipt);
  const safeCode = (receipt.shortCode || receipt.cartId || 'cart').replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `smartcart-receipt-${safeCode}.pdf`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}
