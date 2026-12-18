# Smart Cart

Mobile-first, bilingual (English & Swahili) multi-chain supermarket scan-as-you-shop Progressive Web App (`React + Vite + Express + TypeScript`).

**Strict No-Payment Policy:** Smart Cart **never processes payments** inside the app. Shoppers scan barcodes as they walk the aisles, track their running total and trip budget, earn loyalty points after cashier verification, and show their short code (`SC-XXXX`) at the physical supermarket till to pay with cash, card, or M-Pesa at the cashier.

---

## Key Features

- **Portal Isolation & Single System Admin:**
  - Dedicated sign-in experiences for **Shoppers** (`/`), **Branch Staff** (`/staff` / Staff Portal), **Supermarket Owners** (`/management` / Management Portal), and the single **System Administrator** (`/admin/login`).
  - Portal bindings are stored on server sessions and enforced across API routes.
  - WebAuthn (fingerprint/face unlock) works across all portals including admin; voice passphrase unlock (12+ chars, 3+ words, common phrases blocked) is restricted strictly to **shopper** and **staff** accounts.
- **Shopper Experience:**
  - Camera barcode scanning + manual product lookup, locked scan-time prices, promotions, daily trip budget caps, shared aisle-grouped shopping lists, offline IndexedDB queue sync, purchase receipts, and **Loyalty Points & Merchandise Rewards**.
- **Cashier & Store Management:**
  - Cashier cart inspection checklist, mismatch flagging, idempotent till completion (stock deducted and loyalty points credited once), granular staff permissions, branch GPS location capture, branch price/stock overrides, CSV catalog import/export, promotions, and analytics.
- **Bilingual Legal & Verification Safeguards:**
  - Full English & Swahili UI, Data Protection Act (Kenya 2019) privacy export/delete rights, encrypted storage of supermarket applicant National ID/passport numbers (`ID_ENCRYPTION_KEY`), SQLite (`better-sqlite3`) ACID persistence with transactional checkout, and automated database backups.

---

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template and fill in local values (do not commit .env)
cp .env.example .env

# 3. Start full-stack dev server (Express + Vite on http://localhost:3000)
npm run dev
```

For production build + preview locally:

```bash
npm run build
NODE_ENV=production ADMIN_SETUP_KEY="$(openssl rand -hex 24)" ID_ENCRYPTION_KEY="$(openssl rand -hex 32)" DATA_DIR="./data" TRUST_PROXY=1 DEMO_MODE=false npm start
```

---

## Environment Variables

**Never commit secrets or real `.env` files.** Variables prefixed with `VITE_` are compiled into the browser bundle at build time and are **public**. All other variables stay strictly server-side.

| Name | Purpose | Required / Optional | Example (Non-Secret) | Visibility |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | Runtime mode (`development` or `production`) | **Required (`production`)** | `production` | Server config |
| `PORT` | TCP port Express binds on `0.0.0.0` (Render sets automatically) | Optional (default `3000`) | `3000` | Server config |
| `DEMO_MODE` | Safety guard; production refuses to start if set to `"true"` | **Must be `false` in Prod** | `false` | Server config |
| `ADMIN_SETUP_KEY` | One-time secret (>= 24 chars in prod) required on `POST /api/admin/setup` | **Required in Prod** | `<24+ char random hex>` | **Server Secret** |
| `ID_ENCRYPTION_KEY` | AES-256-GCM key & HMAC key (>= 32 chars in prod) for applicant ID encryption | **Required in Prod** | `<32+ char random hex>` | **Server Secret** |
| `ADMIN_EMAIL` | Optional bootstrap email to auto-create the single admin at startup | Optional | `admin@yourdomain.co.ke` | Server config / PII |
| `ADMIN_PASSWORD` | Optional bootstrap password (>= 8 chars) paired with `ADMIN_EMAIL` | Optional | `<strong password>` | **Server Secret** |
| `ADMIN_NAME` | Display name used during env admin bootstrap (default `System Administrator`) | Optional | `System Administrator` | Server config |
| `DATA_DIR` | Directory for persistent SQLite storage (`smartcart.sqlite`) and backups (set `/var/data` on Render) | **Required in Prod (or `DB_PATH`)** | `/var/data` | Server config |
| `DB_PATH` | Optional explicit database file path (legacy `.json` paths automatically migrate once to `.sqlite`) | Optional if `DATA_DIR` is set | `/var/data/smartcart-db.json` | Server config |
| `TRUST_PROXY` | Set `"1"` or `"true"` behind Render / proxies so `X-Forwarded-For` drives IP rate limits | **Required in Prod** | `1` | Server config |
| `SESSION_HOURS` | Sliding inactivity lifetime in hours for shopper/staff/owner sessions (admin fixed at 2h) | Optional (default `12`) | `12` | Server config |
| `BACKUP_INTERVAL_HOURS` | Hours between automatic JSON database backups (`0` disables timer) | Optional (default `24`) | `24` | Server config |
| `BACKUP_KEEP` | Number of rolling backup snapshots retained in `<dirname(DB_PATH)>/backups` | Optional (default `7`) | `7` | Server config |
| `GEMINI_API_KEY` | Enables AI assistant (`/api/ai/chat`) and store finder (`/api/ai/maps-grounding`) | Optional | `<provider API key>` | **Server Secret** |
| `AI_DAILY_CAP` | Global UTC daily cap across all AI endpoints (`0` blocks AI calls) | Optional (default `500`, `200` in `render.yaml`) | `200` | Server config |
| `AI_USER_HOURLY_CAP` | Per-user rolling hourly AI request limit | Optional (default `20`, `10` in `render.yaml`) | `10` | Server config |
| `AI_USER_DAILY_CAP` | Per-user UTC daily AI request limit | Optional (default `50`, `30` in `render.yaml`) | `30` | Server config |
| `EMAIL_PROVIDER` | Outgoing transactional email mode (`none` disables external mail; `resend` enables Resend) | Optional (default `none`) | `none` | Server config |
| `EMAIL_API_KEY` | Resend API bearer key when `EMAIL_PROVIDER=resend` | Required if `resend` | `<resend API key>` | **Server Secret** |
| `EMAIL_FROM` | Verified sender address (`Name <no-reply@domain>`) for outgoing emails | Required if `resend` | `Smart Cart <no-reply@example.com>` | Server config |
| `EMAIL_DAILY_CAP` | Global UTC daily email send limit (`0` stops outbound sends when disabled) | Optional (default `200`, `0` in `render.yaml`) | `0` | Server config |
| `EMAIL_API_URL` | Optional Resend-compatible endpoint override (mainly for testing) | Optional | `https://api.resend.com/emails` | Server config |
| `APP_URL` | Public HTTPS origin used inside transactional / reset emails | Optional | `https://smartcart.onrender.com` | Public URL |
| `VITE_COPYRIGHT_OWNER` | Overrides legal copyright holder string shown in UI footers/pages | Optional | `Smart Cart Ltd` | **Public Client (`VITE_`)** |
| `VITE_CONTACT_EMAIL` | Public privacy & support email shown on legal, About, and reset request screens | Optional | `support@yourdomain.co.ke` | **Public Client (`VITE_`)** |
| `VITE_SUPPORT_PHONE` | Public support phone/WhatsApp shown on About and password-reset request screens | Optional | `+254 700 000 000` | **Public Client (`VITE_`)** |
| `DISABLE_HMR` | Disables Vite HMR websocket watcher in managed container dev environments | Optional (`true`/`false`) | `true` | Server/build config |

---

## Deploying to Render

The repository includes a ready-to-use **`render.yaml`** Blueprint defining the Node web service, health probe, 1 GB persistent disk, and safe non-secret defaults:

1. Push your repository to GitHub/GitLab and in Render click **New + -> Blueprint**, selecting this repository.
2. Render automatically detects `render.yaml`:
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/healthz`
   - **Persistent Disk:** `smartcart-data` mounted at **`/var/data`** (`1 GB`), paired with `DATA_DIR=/var/data` and `DB_PATH=/var/data/smartcart-db.json` (stored in SQLite WAL mode with automatic one-time migration from any existing legacy JSON store).
3. In the Render Environment UI (all `sync: false` keys in `render.yaml` have **no values checked into git**):
   - Set **`ADMIN_SETUP_KEY`** to a freshly generated random secret of at least 24 characters (`openssl rand -hex 24`).
   - Set **`ID_ENCRYPTION_KEY`** to a freshly generated random secret of at least 32 characters (`openssl rand -hex 32`).
   - Set **`APP_URL`** to your `https://<service>.onrender.com` (or custom domain) URL.
   - Set **`VITE_CONTACT_EMAIL`** and **`VITE_SUPPORT_PHONE`** to your real support inbox and phone/WhatsApp number, then trigger a **Manual Deploy -> Clear build cache & deploy** so Vite embeds those `VITE_` values.
   - Optionally configure **`GEMINI_API_KEY`** (if using AI chat/store finder) and switch **`EMAIL_PROVIDER=resend`**, **`EMAIL_DAILY_CAP=200`**, **`EMAIL_API_KEY`**, **`EMAIL_FROM`** once your domain DNS records are verified in Resend.
4. After deploy, open `/admin/login`, create your single admin account, open **System Health**, and verify there is **no** red `"Storage not persistent"` warning.

---

## First-Time Single-Admin Setup

Smart Cart enforces a strict **single system administrator** invariant across both server routes and database restores:

1. Start the server with a valid `ADMIN_SETUP_KEY` (24+ chars in prod) and `ID_ENCRYPTION_KEY` (32+ chars in prod).
2. Navigate to **`/admin/login`** on your deployed site (the Admin entry is deliberately separated from shopper/owner portals).
3. Enter your **Administrator Email**, **Password** (minimum 8 characters), **Full Name**, and **`ADMIN_SETUP_KEY`**.
4. *(Optional Headless Alternative)* Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in environment variables before the very first boot to pre-initialize the single admin automatically.
5. Once one admin exists, `/api/admin/setup-status` returns `{ isSetupComplete: true }` and any future call to `POST /api/admin/setup` or `role: "admin"` registration is permanently rejected with `403`.

---

## Backup & Restore Steps

Automated backups run every `BACKUP_INTERVAL_HOURS` (24h by default) and store up to `BACKUP_KEEP` (7 by default) snapshots in `<dirname(DB_PATH)>/backups` (on Render: `/var/data/backups`).

### SQLite CLI Backup & Restore Scripts
Consistent online SQLite backups use `better-sqlite3`'s `.backup()` API (safe under WAL mode) and verify `PRAGMA integrity_check`:

```bash
# Create a timestamped, integrity-checked SQLite backup in <DATA_DIR>/backups
npm run db:backup

# Restore from a verified SQLite backup (automatically writes a pre-restore safety copy first)
npm run db:restore -- ./data/backups/smartcart-YYYY-MM-DDTHH-MM-SS-SSSZ.sqlite
```

### Creating & Downloading a Backup via Admin UI
1. Sign in as System Admin (`/admin/login`) -> open the **Health & Backups** tab.
2. Click **Create Backup Now** (`POST /api/admin/backups`) to capture a fresh snapshot.
3. Click **Download** on any snapshot (`GET /api/admin/backups/:filename/download`) and store an encrypted offline copy outside Render.

### Restoring a Backup via Admin UI
1. Open **Health & Backups** -> upload/select a valid Smart Cart backup JSON file (`POST /api/admin/backups/restore`).
2. Enter your **current System Admin password** to authorize the restore.
3. Before overwriting `DB_PATH`, the server automatically writes a **pre-restore safety backup**, verifies the backup respects the single-admin rule, atomically swaps the database file, and **revokes all active sessions** so every user re-authenticates cleanly.

---

## Staging Environment & Production Promotion Checklist

Always test changes on a separate staging service before promoting to production:

1. **Provision `smartcart-staging` on Render:**
   - Create a second Web Service pointing to your `staging` (or pre-release) branch with its **own** persistent disk (`/var/data`), its **own** `ADMIN_SETUP_KEY` and `ID_ENCRYPTION_KEY`, `APP_URL=https://smartcart-staging.onrender.com`, and `EMAIL_PROVIDER=none` (so staging never emails real shoppers).
2. **Pre-Promotion Checklist:**
   - [ ] `npm run lint`, `npm test`, and `npm run build` pass locally and in CI.
   - [ ] Staging `/healthz` returns `200 OK` with `"storageWritable": true`.
   - [ ] Barcode scanning, manual entry fallback, offline queue sync, and cashier cart verification tested on a real Android device against staging.
   - [ ] Fresh production backup taken (`npm run db:backup`) immediately prior to merging/deploying to production.
   - [ ] Production `/healthz` and structured JSON logs verified after deploy; rollback steps ready in **[docs/RUNBOOK.md](./docs/RUNBOOK.md)**.

---

## Personal Data Inventory & Retention Policy

Smart Cart minimizes personal data collected and never stores payment card or M-Pesa PIN details. Automated daily cleanup runs on startup and every 24 hours (`CART_RETENTION_DAYS`, default `90`; `RECEIPT_RETENTION_DAYS`, default `365`):

| Data Category | Fields Stored | Purpose | Retention / Deletion |
| --- | --- | --- | --- |
| Shopper Accounts | Name, email, phone (optional), salted password hash, language/budget prefs | Account login, cart ownership, loyalty balance | Deleted immediately on `DELETE /api/shopper/account`; exportable via `GET /api/shopper/account/export` |
| Active / Abandoned Carts | Branch ID, scanned items, locked prices, shopper ID | Live scan-as-you-shop basket | Pruned automatically after `CART_RETENTION_DAYS` (90 days) |
| Completed Cart Receipts | Store/branch ID, items, server-calculated totals, shopper ID | Receipts & store sales reporting | Shopper identifiers anonymized after `RECEIPT_RETENTION_DAYS` (365 days) or immediately upon account deletion; aggregate store totals preserved |
| Staff & Owner Accounts | Name, email, phone, `supermarketId`, `branchId`, role permissions | Store portal access & audit attribution | Retained while active; disabled/deleted by store owner or admin |
| Supermarket Applications | Business name, KRA PIN, permits, encrypted National ID (`ID_ENCRYPTION_KEY`) | Merchant verification | Encrypted at rest (AES-256-GCM); decrypted only for authorized admin review |
| Pilot Event Counters (`pilot_events`) | `supermarket_id`, `branch_id`, `event_type`, `duration_ms`, timestamp | Pilot adoption & reliability metrics | Contains **zero PII** (no user IDs, emails, names, or IPs) |
| Password Reset Codes & Sessions | Hashed reset code, expiry timestamp, opaque session token | Account recovery & session auth | Automatically purged immediately after expiry |

---

## Rotating `ADMIN_SETUP_KEY` and `ID_ENCRYPTION_KEY` Safely

### Rotating `ADMIN_SETUP_KEY`
- `ADMIN_SETUP_KEY` is checked only on `POST /api/admin/setup` while no admin account exists yet.
- After first-time admin setup is complete, `POST /api/admin/setup` always rejects requests with `403`.
- If you ever wipe/re-initialize a fresh database (or suspect a pre-setup key leak), generate a new secret (`openssl rand -hex 24`), update `ADMIN_SETUP_KEY` in Render Environment, and redeploy.

### Rotating `ID_ENCRYPTION_KEY`
- `ID_ENCRYPTION_KEY` provides the AES-256-GCM encryption key (`nationalIdEncrypted`) and HMAC-SHA256 key (`nationalIdHash`) used in `src/server/supermarketVerification.ts` for supermarket applicant ID/passport records.
- **Warning:** Changing `ID_ENCRYPTION_KEY` directly in place without migrating existing records will make previously stored `nationalIdEncrypted` values unreadable with the new key and prevent `nationalIdHash` duplicate checks from matching older applications.
- **Safe rotation procedure:**
  1. Take a fresh backup from **Admin -> Health & Backups** (or `npm run db:backup`) and download it locally.
  2. Generate the new key (`openssl rand -hex 32`).
  3. On a maintenance window (with no concurrent submissions), decrypt any existing non-archived `nationalIdEncrypted` values with the old key, re-encrypt and re-HMAC them with the new key into `DB_PATH`, or purge/anonymize expired already-reviewed ID fields per your retention policy.
  4. Update `ID_ENCRYPTION_KEY` in Render Environment and trigger a service restart/redeploy.
  5. Verify startup logs show clean boot and open **Admin -> Supermarkets** to confirm verification review renders cleanly.

---

## Operational Docs, Legal Drafts & Launch Checklist

- Incident response & recovery runbook: **[docs/RUNBOOK.md](./docs/RUNBOOK.md)**
- Full endpoint inventory, portal/role rules, and unauthenticated/unthrottled route flags: **[docs/ENDPOINTS.md](./docs/ENDPOINTS.md)**
- Plain-language Privacy Policy draft (requires legal review before launch): **[PRIVACY.md](./PRIVACY.md)**
- Plain-language Terms of Use draft (requires legal review before launch): **[TERMS.md](./TERMS.md)**
- Pre-launch operational, legal, and pilot sign-off checklist: **[LAUNCH_CHECKLIST.md](./LAUNCH_CHECKLIST.md)**

---

## Running All Tests

```bash
# TypeScript typecheck & Vite production bundle
npm run lint
npm run build

# Vitest + Supertest security, tenant isolation, SQLite & gesture unit tests
npm test
npm run test:unit

# End-to-end verification suites (each prints PASS / FAIL)
npm run test:launch
npm run test:security
npm run test:ai-email
npm run test:support-reset
npm run test:welcome-goodbye
npm run test:analytics
npm run test:shopper-features
npm run test:owner-analytics
npm run test:terms-privacy
npm run test:shopper-improvements
npm run test:owner-cashier
npm run test:admin-platform
npm run test:unlock
npm run test:app-verification
```
