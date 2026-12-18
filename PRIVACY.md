# Smart Cart Privacy Policy (DRAFT)

> **Legal Notice:** This document is a plain-language **DRAFT** prepared for pilot testing. It **must be reviewed and approved by a qualified legal practitioner** familiar with the Kenya Data Protection Act (2019) and applicable local regulations before public commercial launch.

**Last Updated:** 2026-12-18

---

## 1. Who We Are & What Smart Cart Does

Smart Cart is a scan-as-you-shop mobile web application that lets supermarket shoppers scan product barcodes while walking the aisles, track a running basket total, and present a short cart code (`SC-XXXX`) to the physical cashier till.

**No In-App Payments:** Smart Cart does **not** process payments, store credit/debit card numbers, or hold M-Pesa PINs. All payments happen directly with the supermarket cashier at the physical till.

---

## 2. What Personal Data We Collect

We collect only the minimum information required to operate the service:

- **Shopper Account Data:** Name, email address, phone number (optional/for support), hashed password (never stored in plain text), and preferred language/budget settings.
- **Shopping Activity:** Active and completed carts, scanned items, locked item prices, shopping lists, and per-store loyalty points earned after cashier verification.
- **Store Staff & Owner Accounts:** Name, work email, phone number, assigned supermarket/branch, role permissions, and action audit logs.
- **Supermarket Onboarding Records:** Business registration details, KRA PIN, permits, and applicant National ID/passport numbers (encrypted at rest with AES-256-GCM and protected with a dedicated server-side key).
- **Camera Usage:** Your device camera is accessed **strictly locally in your browser** to scan barcodes. Camera frames are never uploaded or stored on our servers.
- **Anonymous Pilot Counters:** Aggregate non-personal event counts (such as scan success counts, unknown barcode counts, and cart duration) with **no user IDs, names, emails, or IP addresses**.

---

## 3. Why We Use Your Data

- To let you scan products, calculate accurate store-specific totals, and hand off your cart to the supermarket cashier.
- To award and display your loyalty points per supermarket.
- To prevent abuse, isolate each supermarket's records from other supermarkets, and keep an audit trail of price and catalogue changes.
- To send account security messages (such as password reset codes) when you request them.

---

## 4. How Long We Keep Your Data (Retention)

- **Abandoned / Incomplete Carts:** Automatically removed after **90 days** (`CART_RETENTION_DAYS`, configurable).
- **Completed Cart Receipts:** Personal shopper identifiers are automatically anonymized after **365 days** (`RECEIPT_RETENTION_DAYS`, configurable), while aggregate store sales totals remain intact for store accounting.
- **Expired Sessions & Password Reset Codes:** Automatically purged once expired.

---

## 5. Your Rights

Under the Kenya Data Protection Act (2019), you have the right to:

- **Export Your Data:** Download a machine-readable JSON copy of your profile, shopping lists, carts, and loyalty history at any time from your **Account** menu (`GET /api/shopper/account/export`).
- **Delete Your Account:** Permanently delete your account from your **Account** menu (`DELETE /api/shopper/account`). Your personal identifiers are removed immediately, and historical completed carts are anonymized so store sales totals remain accurate without identifying you.
- **Correct Your Data:** Update your profile information directly in the app or by contacting support.

---

## 6. Data Sharing & Security

- We **do not sell** your personal data to third parties.
- Each supermarket's owners and staff can only view carts, loyalty balances, and reports belonging to **their own supermarket**.
- Passwords are salted and hashed; applicant National IDs are encrypted with AES-256-GCM; server logs redact passwords, cookies, authorization headers, and secret tokens.

---

## 7. Contact

For privacy requests, questions, or complaints, contact the Data Protection Contact listed on the app's **About & Legal** screen (configured via `VITE_CONTACT_EMAIL` and `VITE_SUPPORT_PHONE`).
