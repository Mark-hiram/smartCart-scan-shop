# Smart Cart Operational Runbook

This runbook covers the four highest-priority operational incidents for Smart Cart Scan & Shop. Follow each step carefully and never paste secrets, passwords, or encryption keys into chat logs or tickets.

---

## 1. Admin Lost 2FA / Unlock Device

Smart Cart enforces a **single System Administrator** account. If the administrator loses access to their authenticator / WebAuthn passkey or is locked out:

1. **Confirm identity out-of-band** with the platform owner before making any changes.
2. **Option A — Reset Admin Credentials via Secure Recovery / Reset Link:**
   - If the admin still controls their registered email and transactional email (`EMAIL_PROVIDER=resend`) is active, trigger a password reset from `/admin/login` (rate-limited, time-boxed token).
3. **Option B — Server-Side WebAuthn / 2FA Credential Reset (Render Shell):**
   - Take a fresh SQLite backup first:
     ```bash
     npm run db:backup
     ```
   - Open the Render shell for the service and remove only the admin's stale `webauthnCredentials` / TOTP lock state in SQLite (or run a short one-off maintenance script against `DATA_DIR/smartcart.sqlite`), then restart the service so all active sessions are invalidated.
   - Alternatively, if the admin account password itself must be rotated via maintenance window, set a temporary strong password hash with `mustChangePassword = true`, have the admin log in immediately at `/admin/login`, set a new password, and register a replacement hardware/platform passkey.
4. **Verify:** Confirm `/admin/login` succeeds, check **Admin -> Audit Logs** for the recovery event, and confirm no second admin account exists.

---

## 2. Store Reports a Wrong Product Price

Because Smart Cart locks prices on items at scan time and logs every price/stock change in `product_price_history`, you can trace and fix price discrepancies without altering past receipts:

1. **Inspect Price History:**
   - Have the store owner open **Owner Dashboard** or query `GET /api/owner/price-history?barcode=<BARCODE>` (scoped to that store's `supermarketId`).
   - Check `oldPrice`, `newPrice`, `branchId`, `changedByName`, `source` (`branch_override`, `product_update`, or `csv_import`), and `changedAt`.
2. **Cross-Check Audit Log:**
   - Open **Owner -> Activity Log** (`GET /api/owner/audit-logs?search=<BARCODE>`) to confirm which user or CSV upload introduced the change.
3. **Fix the Current Price:**
   - Update the product base price (`POST /api/owner/products`) or branch override (`POST /api/owner/branch-product-override`) to the verified shelf price.
   - This immediately updates new scans and appends a new record to `product_price_history` while preserving historical locked prices on previously scanned carts.
4. **Verify with Price Check:**
   - Run a barcode lookup (`POST /api/shopper/scan-lookup`) for that branch and confirm `effectivePrice` matches the shelf tag.

---

## 3. Restoring the SQLite Database from Backup

Consistent online SQLite backups are created via `npm run db:backup` (using SQLite's online `.backup()` API + `PRAGMA integrity_check`) and stored in `<DATA_DIR>/backups/` (on Render: `/var/data/backups/`).

1. **Locate the latest verified backup:**
   ```bash
   ls -lh /var/data/backups/smartcart-*.sqlite
   ```
2. **Stop incoming writes (recommended for clean cutover):**
   - Suspend or scale the Render service briefly during maintenance, or ensure no concurrent CSV imports are running.
3. **Run the restore script:**
   ```bash
   npm run db:restore -- /var/data/backups/smartcart-YYYY-MM-DDTHH-MM-SS-SSSZ.sqlite
   ```
   - The script automatically verifies `PRAGMA integrity_check` and required tables on the backup, writes a pre-restore safety copy (`smartcart-pre-restore-*.sqlite`) of the current live DB, atomically swaps the file, and cleans up stale `-wal`/`-shm` sidecars.
4. **Restart the service & verify:**
   - Restart the Render service.
   - Check `GET /healthz` returns `200 OK` with `"status": "ok"` and `"storageWritable": true`.
   - Log in to `/admin/login` and verify branches, products, and recent carts are present.

---

## 4. Rolling Back a Bad Render Deploy

1. **Open the Render Dashboard** -> select the production service (`smartcart`).
2. Navigate to **Events / Deploys** and locate the last known healthy deploy before the regression.
3. Click **Rollback to this deploy** (Render redeploys the previous build artifact immediately without requiring a git force-push).
4. **Check Health & Logs:**
   - Confirm `/healthz` returns `200 OK`.
   - Tail Render Logs (Pino structured JSON) for any `5xx` spikes or startup config errors.
5. **Database Compatibility Check:**
   - Because SQLite schema additions in `src/server/db.ts` are additive (`CREATE TABLE IF NOT EXISTS`), rolling back application code generally remains compatible with the database. If a schema migration or bad data write caused corruption, follow **Section 3 (Restoring the SQLite Database from Backup)** right after rolling back the deploy.
6. **Follow-up:** Reproduce the issue in **staging** (`smartcart-staging`), add a regression test, and verify `npm run lint && npm test && npm run build` before promoting again.
