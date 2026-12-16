// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import { CartReceiptData, ShoppingList } from '../types';

export interface ShareShoppingListInput {
  title?: string;
  items: Array<Pick<ShoppingList['items'][number], 'productName' | 'quantity'>>;
}

/**
 * Builds plain-text WhatsApp share content for a shopping list:
 * Strictly item names and quantities only (no user phone/email/share codes).
 */
export function buildShoppingListShareText(
  list: ShareShoppingListInput,
  headingLabel: string = 'Shopping List'
): string {
  const safeTitle = String(list.title || headingLabel).trim() || headingLabel;
  const lines: string[] = [safeTitle];
  const items = Array.isArray(list.items) ? list.items : [];
  if (items.length === 0) {
    lines.push('- (Empty)');
  } else {
    for (const item of items) {
      const name = String(item.productName || '').trim();
      if (!name) continue;
      const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
      lines.push(`- ${qty}x ${name}`);
    }
  }
  return lines.join('\n');
}

export interface CartShareSource {
  shortCode?: string;
  branchName?: string;
  finalTotal: number;
  items: Array<{
    name: string;
    quantity: number;
  }>;
}

export interface CartShareTextOptions {
  includeCartCode?: boolean;
  branchLabel?: string;
  totalLabel?: string;
  cartCodeLabel?: string;
  noPaymentNote?: string;
}

/**
 * Builds plain-text WhatsApp share content for a finished cart:
 * Includes ONLY item names, quantities, total in KES, and branch name.
 * Never includes loyalty details, email, or phone.
 * Cart code is NEVER included unless includeCartCode === true.
 */
export function buildCartShareText(
  cart: CartShareSource | CartReceiptData,
  options: CartShareTextOptions = {}
): string {
  const includeCartCode = options.includeCartCode === true;
  const branchLabel = options.branchLabel || 'Branch';
  const totalLabel = options.totalLabel || 'Total';
  const cartCodeLabel = options.cartCodeLabel || 'Cart code';
  const branchName = String(cart.branchName || '').trim() || 'Supermarket';
  const totalKes =
    'finalTotalKes' in cart
      ? Number(cart.finalTotalKes) || 0
      : Number(cart.finalTotal) || 0;

  const lines: string[] = [`Smart Cart - ${branchLabel}: ${branchName}`];
  if (includeCartCode && cart.shortCode) {
    lines.push(`${cartCodeLabel}: ${String(cart.shortCode).trim()}`);
  }
  lines.push('');

  for (const it of cart.items || []) {
    const name = String(it.name || '').trim();
    if (!name) continue;
    const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
    lines.push(`- ${qty}x ${name}`);
  }

  lines.push('');
  lines.push(`${totalLabel}: KES ${totalKes.toLocaleString('en-KE')}`);
  lines.push(options.noPaymentNote || 'This is not a payment receipt. Pay at the till.');
  return lines.join('\n');
}

export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export async function shareTextViaWebShare(
  title: string,
  text: string
): Promise<'shared' | 'cancelled' | 'fallback'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return 'shared';
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return 'cancelled';
      }
    }
  }
  return 'fallback';
}
