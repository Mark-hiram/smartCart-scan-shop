# Smart Cart API Endpoints Inventory

Generated directly from `server.ts`. Smart Cart enforces **portal isolation**, **single-admin enforcement**, **role-based access control (RBAC)**, and **strict no-payment policy** (no payment or checkout money-handling endpoints exist anywhere in the API).

**Legend — Middleware & Rate Limiters in `server.ts`:**
- `requireAuth`: Requires valid `Authorization: Bearer <token>` session bound to the caller's role & portal; blocks access (except password-change/me/logout) if `mustChangePassword` is `true`.
- `requireRole(roles)`: Enforces allowed roles (`shopper`, `staff`, `owner`, `admin`) and checks session portal binding (`shopper`, `staff`, `owner`, `admin`).
- `loginRateLimiter`: 30 requests / 10 min / IP.
- `sensitiveOpsRateLimiter`: 10 requests / hour / IP.
- `forgotPasswordIpRateLimiter`: 5 requests / hour / IP.
- `passwordResetRequestIpRateLimiter`: 3 requests / hour / IP (plus 3 requests / hour / identifier).
- `redemptionRateLimiter`: 12 requests / 15 min / IP.
- `adminAnalyticsRateLimiter` / `ownerAnalyticsRateLimiter`: 60 requests / 5 min / IP.
- `priceCheckRateLimiter`: 25 requests / min / IP.
- `shopperSearchRateLimiter`: 25 requests / min / user or IP.
- `feedbackRateLimiter`: 5 requests / 15 min / user or IP.
- `missingBarcodeReportIpLimiter` / `missingBarcodeReportUserLimiter`: 20 reports / day / shopper & IP.
- `couponApplyIpLimiter` / `couponApplyUserLimiter`: 20 requests / 10 min / IP and 12 attempts / 10 min / shopper.
- `sharedCartJoinIpLimiter` / `sharedCartJoinUserLimiter`: 20 requests / 15 min / IP and 12 attempts / 15 min / shopper.
- `pushTokenRateLimiter`: 15 requests / hour / shopper or IP.
- `adminBackupDownloadLimiter`: 10 requests / hour / user or IP.
- `adminDocDownloadLimiter`: 30 requests / 15 min / user or IP.
- `checkApplyEmailRateLimit`: 5 applications / hour / email address (paired with `sensitiveOpsRateLimiter`).
- `consumeAiQuota`: Global daily cap (`AI_DAILY_CAP`) + per-user hourly (`AI_USER_HOURLY_CAP`) and daily (`AI_USER_DAILY_CAP`) caps.

> **Mobile Versioning & CORS:** All shopper, auth, store/branch, rewards, announcements, feedback, and support routes are exposed under both `/api/...` and `/api/v1/...`. Admin, owner, cashier/staff, reports, and audit-log endpoints remain web-only and refuse mobile bearer tokens (`403`) and `/api/v1/*` (`404`). Native mobile apps do not send `Origin`; browser origins outside same-origin or `MOBILE_ALLOWED_ORIGINS` (empty by default) receive `403`.

---

## 1. System Health, SPA Fallback & Auth / Setup

| Method | Path | Allowed Roles / Access | Auth Guard | Rate Limit | Flag / Reason if Unauthenticated or Unthrottled |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/healthz` | Public | None | None | **Flagged (no auth, no rate limit):** Required by Render / load balancer health probes (`{ ok: true }`); returns zero sensitive data. |
| `GET` | `/api/admin/setup-status` | Public | None | None | **Flagged (no auth, no rate limit):** Needed by `/admin/login` before sign-in to check `{ isSetupComplete }`; never returns emails, keys, or user details. |
| `POST` | `/api/admin/setup` | Public (one-time before admin exists) | `ADMIN_SETUP_KEY` + single-admin check | `sensitiveOpsRateLimiter` | **Flagged (no bearer auth):** Bootstraps the single system admin on first run when no session exists yet; permanently returns `403` once an admin exists. |
| `POST` | `/api/admin/change-first-password` | `admin` | `requireAuth`, `requireRole(['admin'])` | None (in-session) | **Flagged (no IP rate limit):** Requires authenticated `admin` session and checks current password before rotating. |
| `POST` | `/api/admin/reset-password-with-token` | Public (with one-time reset token) | Signed/hashed one-time reset token | `sensitiveOpsRateLimiter` | **Flagged (no bearer auth):** Used when the single admin is locked out and recovers via emailed token (`APP_URL`); protected by strict IP limit + hashed 15-min token. |
| `POST` | `/api/auth/login` | Public (`shopper`, `staff`, `owner`, `admin` by portal) | Password + portal match | `loginRateLimiter` + per-account lockout | **Flagged (no bearer auth):** Sign-in entry point; enforces per-account brute-force lockouts + constant-time timing padding. |
| `POST` | `/api/auth/register` | Public (`shopper` only) | None (`role` forced to `shopper`) | `sensitiveOpsRateLimiter` | **Flagged (no bearer auth):** Shopper self-registration; strictly blocks `admin`, `owner`, or `staff` creation (`403`). |
| `POST` | `/api/auth/logout` | Signed-in or public | Token parsed if present | None | **Flagged (no strict auth/rate limit):** Safe idempotent session invalidation for expired or active tokens. |
| `GET` | `/api/auth/me` | Signed-in (`shopper`, `staff`, `owner`, `admin`) | `getAuthUser` (`401` if absent) | None | **Flagged (no rate limit):** Standard client session hydration check; read-only in-memory lookup. |
| `GET` | `/api/auth/config` | Public | None | None | **Flagged (no auth, no rate limit):** Exposes non-secret UI capability flags (`adminSetupKeyRequired`, `demoMode: false`, `emailConfigured`). |
| `POST` | `/api/auth/forgot-password` | Public (`shopper`, `staff`, `owner`, `admin`) | None | `forgotPasswordIpRateLimiter` | **Flagged (no bearer auth):** Password reset code trigger; returns generic uniform response to prevent user enumeration. |
| `POST` | `/api/auth/reset-password` | Public (with 6-digit verification code) | Email/phone code verification | `sensitiveOpsRateLimiter` | **Flagged (no bearer auth):** Completes password reset using emailed short-lived code. |
| `POST` | `/api/auth/change-required-password` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | None (in-session) | **Flagged (no IP rate limit):** Authenticated forced password change flow verifying current temporary password. |
| `POST` | `/api/auth/password-reset-request` | Public (`shopper`, `staff`, `owner`) | None (blocked for `admin`) | `passwordResetRequestIpRateLimiter` + identifier cap | **Flagged (no bearer auth):** Allows locked-out shoppers/staff/owners to lodge a manual support ticket when email reset is unavailable. |
| `GET` | `/login`, `/store/login`, `/staff/login`, `/admin/login`, `/admin/dashboard`, `/about`, `/receipts`, `*` | Public (non-`/api/*` SPA routes) | None | None | **Flagged (no auth, no rate limit):** Serves the static SPA HTML shell (`dist/index.html`) for client-side routing. |

---

## 2. Quick Unlock (WebAuthn & Voice Passphrase)

> **Security rule:** Voice unlock (`enroll` & `verify`) strictly refuses `admin` and `owner` portals (`403`) and requires >= 12 characters and >= 3 words while blocking common phrases. WebAuthn (fingerprint/face) is available for all portals including `admin`.

| Method | Path | Allowed Roles / Access | Auth Guard | Rate Limit | Flag / Reason if Unauthenticated or Unthrottled |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/auth/unlock/status` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | None | **Flagged (no rate limit):** Lightweight read-only query of current user's WebAuthn / voice enrollment status. |
| `POST` | `/api/auth/unlock/webauthn/register-options` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | `sensitiveOpsRateLimiter` | Authenticated passkey registration challenge generator. |
| `POST` | `/api/auth/unlock/webauthn/register-verify` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | `sensitiveOpsRateLimiter` | Authenticated CBOR/COSE WebAuthn attestation verification. |
| `POST` | `/api/auth/unlock/webauthn/auth-options` | Public (per identifier + portal) | Identifier + portal match | `loginRateLimiter` | **Flagged (no bearer auth):** Pre-login step issuing cryptographic WebAuthn challenge for an existing account. |
| `POST` | `/api/auth/unlock/webauthn/verify` | Public (with signed assertion) | WebAuthn P-256/RS256 signature + challenge | `loginRateLimiter` | **Flagged (no bearer auth):** Verifies cryptographic device assertion to issue a portal-bound session token. |
| `POST` | `/api/auth/unlock/voice/enroll` | `shopper`, `staff` only (`owner` & `admin` blocked) | `requireAuth` | `sensitiveOpsRateLimiter` | Authenticated passphrase enrollment (role-restricted). |
| `POST` | `/api/auth/unlock/voice/verify` | Public (`shopper`, `staff` portals only; `owner` & `admin` blocked) | Scrypt/timing-safe passphrase + lockout | `loginRateLimiter` | **Flagged (no bearer auth):** Pre-login spoken passphrase verification for shopper/staff accounts only. |
| `DELETE` | `/api/auth/unlock/methods/:method` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | `sensitiveOpsRateLimiter` | Authenticated deletion of user's quick-unlock method(s). |

---

## 3. Supermarket Chain Application & Public Store Directory

| Method | Path | Allowed Roles / Access | Auth Guard | Rate Limit | Flag / Reason if Unauthenticated or Unthrottled |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/supermarket/apply` (alias `/api/supermarkets/apply`) | Public (new supermarket chain applicants) | None (`25mb` JSON or multipart payload, file validation) | `sensitiveOpsRateLimiter` + `checkApplyEmailRateLimit` | **Flagged (no bearer auth):** Onboarding form for prospective supermarket owners before an account exists; encrypts applicant National ID at rest and generates email confirmation token. |
| `GET` | `/api/supermarket/confirm-email` | Public (with emailed token) | 32–128 hex confirmation token | None | **Flagged (no bearer auth, no rate limit):** One-click email verification callback for newly submitted supermarket applications; token matches `hashVerificationToken`. |
| `GET` | `/api/supermarkets` | Public (active chains only); `admin` (all chains) | Optional `getAuthUser` | None | **Flagged (no auth, no rate limit):** Needed before login to populate store selection; strips admin/internal notes and encrypted applicant verification data for non-admins. |
| `GET` | `/api/branches` | Public (branches of active supermarkets); `admin` (all) | Optional `getAuthUser` | None | **Flagged (no auth, no rate limit):** Needed before login so shoppers can pick a nearby branch; supports optional Haversine distance sorting via query `lat`/`lng`. |

---

## 4. Shopper Browsing, Carts, Lists, Receipts & Loyalty

| Method | Path | Allowed Roles / Access | Auth Guard | Rate Limit | Flag / Reason if Unauthenticated or Unthrottled |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/shopper/branch-products/:branchId` | Public (`active` branch catalog; excludes cost/stock) | Optional `getAuthUser` (branch active check) | None | **Flagged (no auth, no rate limit):** Lets shoppers browse shelf prices and active promotions at a store before/during a trip; omits inventory stock & cost fields. |
| `POST` | `/api/shopper/scan-lookup` | Public / Guest / Signed-in | Branch status check | None | **Flagged (no auth, no rate limit):** Fast barcode lookup during live aisle scanning (guest mode supported); hides cost/stock figures from shoppers. |
| `POST` | `/api/shopper/price-check` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | `priceCheckRateLimiter` | Authenticated cross-branch price comparison by barcode or text. |
| `GET` | `/api/shopper/price-check` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | `priceCheckRateLimiter` | Authenticated query-string variant of price check & branch comparison. |
| `GET` | `/api/shopper/search` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | `shopperSearchRateLimiter` | Authenticated product search inside a branch. |
| `GET` | `/api/shopper/cart` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Supports guest scan-as-you-shop and active joined shared carts; scoped strictly to `user.id`, joined `sharedMembers`, or `x-guest-id` and strips member PII. |
| `POST` | `/api/shopper/select-branch` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + active branch check | None | **Flagged (no strict auth, no rate limit):** Records server-verified active branch selection for the caller before cart creation. |
| `POST` | `/api/shopper/missing-barcode-report` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + server branch check + barcode check | `missingBarcodeReportIpLimiter` + `missingBarcodeReportUserLimiter` | Validates EAN-13/8, UPC-A/E, Code 128, caps notes at 200 chars, rejects spoofed `branchId` (`403`), and merges repeats per `(barcode, branchId)`. |
| `GET` | `/api/shopper/coupons` | Public (`active` branch) | Branch active check | None | **Flagged (no auth, no rate limit):** Lists active non-hidden branch coupons for shoppers (`hiddenCodeOnly` excluded). |
| `POST` | `/api/shopper/cart/coupon` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | `couponApplyIpLimiter` + `couponApplyUserLimiter` | Evaluates coupon code on active cart (`400 { error: "This code can't be used" }` on all invalid cases); till-only discount/bonus points. |
| `DELETE` | `/api/shopper/cart/coupon` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Removes an applied coupon from an open cart and recalculates totals. |
| `POST` | `/api/shopper/cart/:cartId/share` | `shopper` (cart owner) | `requireAuth`, `requireRole(['shopper'])` + owner check | None | **Flagged (no rate limit):** Generates/returns a 2-hour shared family cart invite code (max 5 members). |
| `DELETE` | `/api/shopper/cart/:cartId/share` | `shopper` (cart owner) | `requireAuth`, `requireRole(['shopper'])` + owner check | None | **Flagged (no rate limit):** Revokes active invite and optionally removes joined members (`endSharing`). |
| `POST` | `/api/shopper/cart/join` | `shopper` | `requireAuth`, `requireRole(['shopper'])` | `sharedCartJoinIpLimiter` + `sharedCartJoinUserLimiter` | Joins an active shared cart via expiring invite code (enforces max 5 members & strips PII). |
| `POST` | `/api/shopper/cart/:cartId/leave` | `shopper` (joined member) | `requireAuth`, `requireRole(['shopper'])` + member check | None | **Flagged (no rate limit):** Allows a non-owner member to leave a shared family cart. |
| `POST` | `/api/shopper/cart/new` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` | None | **Flagged (no strict auth, no rate limit):** Starts a fresh open cart in a branch for a shopper or isolated guest ID. |
| `GET` | `/api/shopper/cart/summary` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Returns live item totals, promo discounts, and budget alerts scoped to caller's cart. |
| `POST` | `/api/shopper/cart/add` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Server resolves price from DB (never trusts client price); scoped to caller's cart. |
| `PUT` | `/api/shopper/cart/quantity` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Updates line-item quantity (`<= 0` removes) on caller's unlocked cart. |
| `GET` | `/api/shopper/default-budget` | `shopper` | `requireAuth`, `requireRole(['shopper'])` | None | **Flagged (no rate limit):** Reads authenticated shopper's saved default trip budget. |
| `PUT` | `/api/shopper/default-budget` | `shopper` | `requireAuth`, `requireRole(['shopper'])` | None | **Flagged (no rate limit):** Updates authenticated shopper's saved default trip budget. |
| `GET` | `/api/v1/app-config` | Public (Mobile app startup config) | None | None | **Flagged (no auth, no rate limit):** Non-secret mobile compatibility, maintenance message, supported languages, and Privacy/Terms version. |
| `GET` | `/api/shopper/account/export` | `shopper` | `requireAuth`, `requireRole(['shopper'])` | None | **Flagged (no rate limit):** Kenya DPA data portability export scoped exclusively to authenticated shopper's own records. |
| `POST` | `/api/shopper/account/delete` (alias `DELETE /api/shopper/account`) | `shopper` (non-shoppers blocked) | `requireAuth` (password confirm + `shopper` check) | `sensitiveOpsRateLimiter` | Authenticated self-service account deletion/anonymization with password confirmation and push-token removal. |
| `GET` | `/api/shopper/push-tokens` | `shopper` | `requireAuth`, `requireRole(['shopper'])` | None | Lists caller's registered push notification device IDs and platforms (never returns raw push tokens). |
| `POST` | `/api/shopper/push-tokens` | `shopper` | `requireAuth`, `requireRole(['shopper'])` | `pushTokenRateLimiter` | Registers/updates a per-device Android or iOS push token (`15 req / hour`). |
| `DELETE` | `/api/shopper/push-tokens` (alias `/api/shopper/push-tokens/:deviceId`) | `shopper` | `requireAuth`, `requireRole(['shopper'])` | `pushTokenRateLimiter` | Revokes a stored device push token (`15 req / hour`). |
| `POST` | `/api/shopper/cart/budget` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Sets trip budget ceiling on caller's cart. |
| `POST` | `/api/shopper/cart/lock` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Locks active cart for cashier inspection and issues `SC-XXXX` short code. |
| `POST` | `/api/shopper/cart/finish` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Finalizes cart for physical cashier till verification (no in-app payment). |
| `POST` | `/api/shopper/cart/sync` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Reconciles offline IndexedDB queued barcode scans using authoritative DB prices. |
| `DELETE` | `/api/shopper/cart/:id` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + `canAccessCart` | None | **Flagged (no strict auth, no rate limit):** Cancels/deletes an unlocked cart owned by the caller. |
| `GET` | `/api/shopper/receipts` | Signed-in `shopper` | `requireAuth` | None | **Flagged (no rate limit):** Lists past completed/verified receipts for `user.id`. |
| `POST` | `/api/shopper/receipts/:cartId/buy-again` | Signed-in `shopper` | `requireAuth` | None | **Flagged (no rate limit):** Re-adds items from a user's own past receipt into an active cart using current branch prices. |
| `GET` | `/api/shopper/history` | Signed-in `shopper` | `requireAuth` | None | **Flagged (no rate limit):** Returns caller's completed/verified trip history. |
| `GET` | `/api/shopper/past-purchases` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` | None | **Flagged (no strict auth, no rate limit):** Scoped strictly to `callerId` completed/verified carts. |
| `GET` | `/api/shopper/product-history` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` | None | **Flagged (no strict auth, no rate limit):** Aggregates caller's past purchased products with current prices at target branch. |
| `POST` | `/api/shopper/cart/re-add` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` | None | **Flagged (no strict auth, no rate limit):** Re-populates active cart from caller's own past cart ID. |
| `GET` | `/api/shopper/favourites` | Signed-in | `requireAuth` | None | **Flagged (no rate limit):** Lists caller's saved favourite products with branch prices. |
| `POST` | `/api/shopper/favourites/toggle` | Signed-in | `requireAuth` | None | **Flagged (no rate limit):** Toggles a product in caller's favourites list. |
| `POST` | `/api/shopper/favourites` | Signed-in | `requireAuth` | None | **Flagged (no rate limit):** Alias for `/api/shopper/favourites/toggle`. |
| `GET` | `/api/shopper/shopping-lists` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` | None | **Flagged (no strict auth, no rate limit):** Lists shopping lists created/joined by `callerId`. |
| `POST` | `/api/shopper/shopping-lists` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` | None | **Flagged (no strict auth, no rate limit):** Creates a new shareable shopping list under `callerId`. |
| `POST` | `/api/shopper/shopping-lists/join` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` | None | **Flagged (no strict auth, no rate limit):** Joins an existing collaborative shopping list via unguessable `shareCode`. |
| `PUT` | `/api/shopper/shopping-lists/:id` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + collaborator check | None | **Flagged (no strict auth, no rate limit):** Updates items/title on a list where `callerId` is owner or collaborator. |
| `DELETE` | `/api/shopper/shopping-lists/:id` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + list owner check | None | **Flagged (no strict auth, no rate limit):** Deletes a shopping list owned by `callerId`. |
| `GET` | `/api/shopper/shopping-lists/share/:shareCode` | Public (with `shareCode`) | `shareCode` lookup | None | **Flagged (no auth, no rate limit):** Read-only preview of a shared list prior to joining via share code. |
| `POST` | `/api/shopper/shopping-lists/convert-to-cart` | Signed-in user or Guest (`x-guest-id`) | `getShopperOrGuestId` + collaborator check | None | **Flagged (no strict auth, no rate limit):** Converts matched items from caller's list into an active cart at a branch. |
| `GET` | `/api/shopper/loyalty-points` | Signed-in `shopper` (returns empty guest summary otherwise) | `getAuthUser` | None | **Flagged (no strict auth, no rate limit):** Guests receive zero balance placeholder; signed-in shoppers see their personal ledger summary. |
| `POST` | `/api/shopper/loyalty/claim` (alias `/api/shopper/receipts/import`) | Signed-in (always blocked `403`) | `requireAuth` | None | **Flagged (no rate limit):** Defensive honeypot route blocking forged client-side loyalty point claims and writing audit logs. |
| `GET` | `/api/rewards` | Public | None | None | **Flagged (no auth, no rate limit):** Read-only public catalogue of active merchandise rewards (`status === 'active'`) so shoppers can browse incentives. |
| `GET` | `/api/shopper/rewards/redemptions` | `shopper` | `requireAuth`, `requireRole(['shopper'])` | None | **Flagged (no rate limit):** Lists shopper's own point redemption orders. |
| `POST` | `/api/shopper/rewards/redeem` | `shopper` (`active` status) | `requireAuth`, `requireRole(['shopper'])` | `redemptionRateLimiter` | Authenticated atomic points deduction + stock reservation (points only; zero payment). |

---

## 5. Cashier & Branch Verification

| Method | Path | Allowed Roles / Access | Auth Guard | Rate Limit | Flag / Reason if Unauthenticated or Unthrottled |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/cashier/lookup/:shortCode` | `staff` (`verifyCarts`), `owner` (own chain), `admin` | `requireAuth` + role/branch/permission check | None | **Flagged (no rate limit):** High-frequency till lookup workflow; shoppers strictly rejected (`403`). |
| `POST` | `/api/cashier/toggle-check` | `staff` (`verifyCarts`), `owner` (own chain), `admin` | `requireAuth` + role/branch/permission check | None | **Flagged (no rate limit):** Authenticated till item check-off toggle during physical inspection. |
| `POST` | `/api/cashier/flag` | `staff` (`verifyCarts`), `owner` (own chain), `admin` | `requireAuth` + role/branch/permission check | None | **Flagged (no rate limit):** Records mismatch reason on a locked/flagged cart. |
| `POST` | `/api/cashier/verify` | `staff` (`verifyCarts`), `owner` (own chain), `admin` | `requireAuth` + role/branch/permission check | None | **Flagged (no rate limit):** Marks verified count and records cashier confirmation prior to till completion. |
| `POST` | `/api/cashier/complete` | `staff` (`verifyCarts`), `owner` (own chain), `admin` | `requireAuth` + role/branch/permission check | None | **Flagged (no rate limit):** Idempotently completes cart (deducts branch stock & awards loyalty points once after physical payment at till). |

---

## 6. Supermarket Owner & Staff Operations

| Method | Path | Allowed Roles / Access | Auth Guard | Rate Limit | Flag / Reason if Unauthenticated or Unthrottled |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/owner/overview` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Authenticated dashboard summary scoped by supermarket ID. |
| `POST` | `/api/owner/branches` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Authenticated branch creation (validates optional coordinates) scoped to owner's chain. |
| `PUT` | `/api/owner/branches/:branchId` (alias `/api/owner/branches/:branchId/location`) | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Updates branch profile & GPS location scoped to owner's chain. |
| `POST` | `/api/owner/staff` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Creates branch staff user with temporary password & permission preset. |
| `PUT` | `/api/owner/staff/:id` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Updates staff active status, role label, branch assignment, or permissions. |
| `POST` | `/api/owner/staff/:id/temp-password` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Issues 24-hour temporary reset password for staff in owner's chain. |
| `POST` | `/api/owner/branch-product-override` | `staff` (branch permission), `owner` (own chain), `admin` | `requireAuth` + `canAccessBranch` | None | **Flagged (no rate limit):** Updates branch price, stock, threshold, or aisle/shelf placement. |
| `POST` | `/api/owner/products` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Adds/updates base catalogue product scoped to owner's chain. |
| `GET` | `/api/owner/issues` | `staff` (catalog/stock perm), `owner` (own chain), `admin` | `requireAuth` + scope/perm check | None | **Flagged (no rate limit):** Lists branch product discrepancies (unknown barcode, missing-barcode reports with notes, missing price/location). |
| `POST` | `/api/owner/issues/dismiss` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Marks a branch product issue as dismissed/resolved. |
| `POST` | `/api/owner/issues/already-added` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Marks a missing-barcode report resolved as already added when product exists in branch catalogue. |
| `GET` | `/api/owner/products/csv-export` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Exports chain catalog CSV with formula-injection sanitization (`safeCsvCell`). |
| `POST` | `/api/owner/products/csv-preview` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Validates uploaded product CSV prior to import commit. |
| `POST` | `/api/owner/products/csv-import` | `owner`, `admin` | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Bulk-imports validated product rows into owner's chain catalog (and auto-resolves matching missing-barcode reports). |
| `GET` | `/api/owner/audit-logs` | `owner` | `requireAuth`, `requireRole(['owner'])` | None | **Flagged (no rate limit):** Returns audit events scoped strictly to `user.supermarketId`. |
| `GET` | `/api/owner/audit-logs/csv` | `owner` | `requireAuth`, `requireRole(['owner'])` | None | **Flagged (no rate limit):** CSV download of owner's supermarket audit log. |
| `GET` | `/api/owner/promotions` | `staff` (own chain), `owner` (own chain), `admin` | `requireAuth` + supermarket scope | None | **Flagged (no rate limit):** Lists promotions for authorized supermarket. |
| `POST` | `/api/owner/promotions` | `staff` (`managePromotions`), `owner`, `admin` | `requireAuth` + role/perm check | None | **Flagged (no rate limit):** Creates branch or chain-wide promotion. |
| `PUT` | `/api/owner/promotions/:id/toggle` | `staff` (`managePromotions`), `owner`, `admin` | `requireAuth` + role/perm check | None | **Flagged (no rate limit):** Toggles active state on a supermarket promotion. |
| `GET` | `/api/owner/coupons` | `owner`, `admin` (`staff` blocked `403`) | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Lists coupons & usage metrics scoped strictly to `user.supermarketId`. |
| `POST` | `/api/owner/coupons` | `owner`, `admin` (`staff` blocked `403`) | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Creates a validated coupon (`percent_cart`, `fixed_kes_cart`, `bonus_points`, `percent_product`) for owner's chain. |
| `PUT` | `/api/owner/coupons/:id` | `owner`, `admin` (`staff` blocked `403`) | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Updates or pauses/resumes an owned coupon. |
| `DELETE` | `/api/owner/coupons/:id` | `owner`, `admin` (`staff` blocked `403`) | `requireAuth`, `requireRole(['owner', 'admin'])` | None | **Flagged (no rate limit):** Deletes an owned coupon after writing audit log. |
| `GET` | `/api/reports` | `staff` (`viewReports`), `owner`, `admin` | `requireAuth` + role/perm/scope | None | **Flagged (no rate limit):** Sales & verified cart reporting scoped by role/branch/chain. |
| `GET` | `/api/reports/csv` | `staff` (`viewReports`), `owner`, `admin` | `requireAuth` + role/perm/scope | None | **Flagged (no rate limit):** CSV export of sales & verified cart reports. |
| `GET` | `/api/owner/analytics` | `owner` | `requireAuth`, `requireRole(['owner'])` | `ownerAnalyticsRateLimiter` | Scoped chain analytics JSON (`60 req / 5 min`). |
| `GET` | `/api/owner/analytics/csv` | `owner` | `requireAuth`, `requireRole(['owner'])` | `ownerAnalyticsRateLimiter` | Scoped chain analytics CSV export (`60 req / 5 min`). |

---

## 7. System Administration, Health, Backups, Announcements, Support & Loyalty Admin

| Method | Path | Allowed Roles / Access | Auth Guard | Rate Limit | Flag / Reason if Unauthenticated or Unthrottled |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/admin/metrics` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only (2h session); lightweight overview counters. |
| `GET` | `/api/admin/analytics` | `admin` | `requireAuth`, `requireRole(['admin'])` | `adminAnalyticsRateLimiter` | Platform-wide analytics JSON (`60 req / 5 min`). |
| `GET` | `/api/admin/analytics/csv` | `admin` | `requireAuth`, `requireRole(['admin'])` | `adminAnalyticsRateLimiter` | Platform-wide analytics CSV (`60 req / 5 min`). |
| `GET` | `/api/admin/supermarkets/:id` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; includes redacted applicant ID status for verification review. |
| `PUT` | `/api/admin/supermarkets/:id/checklist` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; updates application verification checklist. |
| `PUT` | `/api/admin/supermarkets/:id/verify-contact` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; marks owner phone/email contact verified. |
| `GET` | `/api/admin/supermarkets/:id/documents/:docId` | `admin` | `requireAuth`, `requireRole(['admin'])` | `adminDocDownloadLimiter` | Protected download of uploaded business registration/KRA/ID files (`30 req / 15 min`). |
| `PUT` | `/api/admin/supermarkets/:id/status` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; approves/rejects/suspends supermarket chains and emails owner temp password. |
| `GET` | `/api/admin/users` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; user directory for account management. |
| `PUT` | `/api/admin/users/:id/status` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; updates user status (`active`/`suspended`, prevents promoting second `admin`). |
| `POST` | `/api/admin/users/:id/reset-password` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; resets user password and invalidates sessions. |
| `POST` | `/api/admin/supermarkets/:id/reset-password` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; resets owner account password. |
| `PUT` | `/api/admin/account` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; requires current password to update admin email/password/name. |
| `GET` | `/api/announcements` | Public / Any Signed-in | `getAuthUser` (filters by target chain) | None | **Flagged (no auth, no rate limit):** Guests/public only receive global non-expired broadcasts; chain announcements scoped by `user.supermarketId`. |
| `POST` | `/api/admin/announcements` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; publishes global or chain announcement. |
| `POST` | `/api/announcements/:id/read` | Signed-in | `requireAuth` | None | **Flagged (no rate limit):** Marks announcement read by `user.id`. |
| `GET` | `/api/support` | Signed-in (own tickets) / `admin` (all tickets) | `requireAuth` | None | **Flagged (no rate limit):** Returns caller's support tickets (`admin` sees all including reset-request matches). |
| `POST` | `/api/support` | Signed-in | `requireAuth` | None | **Flagged (no rate limit):** Submits an authenticated support ticket. |
| `PUT` | `/api/support/:id/reply` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; posts reply / updates ticket status. |
| `POST` | `/api/feedback` | `shopper`, `staff`, `owner` | `requireAuth`, `requireRole(['shopper', 'staff', 'owner'])` | `feedbackRateLimiter` | In-app user feedback submission (`5 req / 15 min`). |
| `PUT` | `/api/admin/feedback/:id/read` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; toggles admin read badge on feedback. |
| `GET` | `/api/admin/feedback/export` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; exports sanitized CSV of feedback. |
| `GET` | `/api/admin/health` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; reports DB storage persistence (`/var/data` check in prod), backups, email, and AI quota status. |
| `GET` | `/api/admin/backups` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; lists JSON snapshots stored in `<dirname(DB_PATH)>/backups`. |
| `POST` | `/api/admin/backups` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; triggers manual DB backup snapshot. |
| `GET` | `/api/admin/backups/:filename/download` | `admin` | `requireAuth`, `requireRole(['admin'])` | `adminBackupDownloadLimiter` | Rate-limited (`10 / hr`) backup JSON download after path-traversal sanitization. |
| `POST` | `/api/admin/backups/restore` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; verifies current admin password, saves pre-restore backup, validates single-admin invariant, restores DB, and revokes all sessions. |
| `PUT` | `/api/support/:id/verify-identity` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; marks identity verified on a manual password-reset request. |
| `POST` | `/api/support/:id/generate-temp-password` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; generates 24-hour temporary password for verified non-admin user. |
| `PUT` | `/api/support/:id/reject` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; rejects a password-reset ticket with reason. |
| `GET` | `/api/audit-logs` | `owner`, `admin` | `requireAuth` + role check (`403` otherwise) | None | **Flagged (no rate limit):** Admin sees latest 150 platform logs; Owner sees latest 150 logs scoped to own supermarket. |
| `GET` | `/api/admin/loyalty/settings` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; reads global points conversion & cap settings. |
| `PUT` | `/api/admin/loyalty/settings` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; updates loyalty earn rules & caps. |
| `POST` | `/api/admin/carts/:id/reverse-points` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; reverses awarded loyalty points on disputed carts. |
| `GET` | `/api/admin/rewards` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; lists full rewards catalogue (including drafts/archived). |
| `POST` | `/api/admin/rewards` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; adds a loyalty reward item. |
| `PUT` | `/api/admin/rewards/:id` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; edits a loyalty reward item. |
| `DELETE` | `/api/admin/rewards/:id` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; deletes/archives a reward item. |
| `GET` | `/api/admin/redemptions` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; lists shopper reward redemption orders. |
| `PUT` | `/api/admin/redemptions/:id/status` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; updates fulfillment status (`fulfilled`/`cancelled` with auto points refund). |
| `GET` | `/api/admin/redemptions/export-csv` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; exports sanitized redemption fulfillment CSV. |
| `GET` | `/api/admin/coupons` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; aggregate platform coupon stats and moderation list (zero shopper PII). |
| `PUT` | `/api/admin/coupons/:id/pause` | `admin` | `requireAuth`, `requireRole(['admin'])` | None | **Flagged (no rate limit):** Single-admin only; pauses or resumes any supermarket coupon with audit log reason. |

---

## 8. Protected Gemini AI Endpoints

| Method | Path | Allowed Roles / Access | Auth Guard | Rate Limit | Flag / Reason if Unauthenticated or Unthrottled |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/api/ai/maps-grounding` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | `consumeAiQuota` (global daily + per-user hourly & daily caps) | Authenticated + strict AI usage quotas; requires server `GEMINI_API_KEY`. |
| `POST` | `/api/ai/chat` | `shopper`, `staff`, `owner`, `admin` | `requireAuth` | `consumeAiQuota` (global daily + per-user hourly & daily caps) + `32kb` body cap | Authenticated + strict AI usage quotas; requires server `GEMINI_API_KEY`. |

---

## 9. Mobile Shopper API (`/api/v1`) Developer Reference

All shopper mobile endpoints are served under `/api/v1/*` (versioned prefix alias to the shopper API) using HTTPS JSON and `Authorization: Bearer <token>`.

- **Base URL (Production):** `https://smart-scan-cart.onrender.com`
- **No In-App Payment:** Smart Cart NEVER processes card, M-Pesa, or cash payments inside the API or mobile app. All cart totals and coupons calculate display savings/loyalty points only; cashiers collect payment physically at the till.
- **Mobile Bearer Tokens & `sessionVersion`:** Signing in or registering via `/api/v1/auth/*` (or supplying `clientType: "mobile"` / `X-Client-Type: mobile`) issues a shopper-scoped `mob_...` bearer token bound to `portal: "shopper"` and the user's `sessionVersion`. Changing passwords, resetting passwords, suspending an account, deleting an account, or calling logout increments `sessionVersion` or revokes the session immediately (`401`). Admin, owner, and staff portals refuse mobile tokens (`403`).
- **Offline Queue Support:** Queued mobile barcode scans must never compute or override prices locally; send them via `POST /api/v1/shopper/cart/sync` and treat any local pre-sync sum strictly as an estimate until the server recalculates authoritative KES totals.

### 9.1 Startup & Auth Endpoints

#### `GET /api/v1/app-config`
- **Auth:** Public (`None`) | **Rate Limit:** None
- **Response (`200`):**
```json
{
  "minSupportedAppVersion": "1.0.0",
  "currentAppVersion": "1.0.0",
  "maintenanceMessage": "",
  "supportedLanguages": ["en", "sw"],
  "privacyVersion": "1.0.0",
  "termsVersion": "1.0.0",
  "noPaymentInApp": true
}
```
- **Errors:** `500` unexpected server error.

#### `POST /api/v1/auth/register`
- **Auth:** Public (creates `shopper` only; `admin`/`owner`/`staff` rejected `403`) | **Rate Limit:** `sensitiveOpsRateLimiter` (`10 / hour / IP`)
- **Request:**
```json
{
  "name": "Wanjiku Kamau",
  "email": "wanjiku@example.com",
  "phone": "+254712345678",
  "password": "StrongPassword123!",
  "acceptedTerms": true,
  "acceptedPrivacy": true
}
```
- **Response (`200`):**
```json
{
  "token": "mob_a1b2c3...",
  "user": {
    "id": "usr_shopper_1730000000000",
    "name": "Wanjiku Kamau",
    "email": "wanjiku@example.com",
    "phone": "+254712345678",
    "role": "shopper",
    "status": "active",
    "acceptedTermsVersion": "1.0.0",
    "acceptedPrivacyVersion": "1.0.0",
    "sessionVersion": 1
  }
}
```
- **Errors:** `400` missing fields / password `< 8` chars / Privacy & Terms unchecked / duplicate email or phone; `403` attempting non-shopper role; `429` rate limit exceeded.

#### `POST /api/v1/auth/login`
- **Auth:** Public (`portal` restricted to `"shopper"` on `/api/v1` and mobile tokens) | **Rate Limit:** `loginRateLimiter` (`30 / 10 min / IP`) + 5-attempt / 15-min account lockout
- **Request:**
```json
{
  "identifier": "wanjiku@example.com",
  "password": "StrongPassword123!",
  "portal": "shopper",
  "clientType": "mobile"
}
```
- **Response (`200`):**
```json
{
  "token": "mob_f8e7d6...",
  "user": {
    "id": "usr_shopper_1730000000000",
    "name": "Wanjiku Kamau",
    "email": "wanjiku@example.com",
    "phone": "+254712345678",
    "role": "shopper",
    "status": "active",
    "mustChangePassword": false
  },
  "supermarket": null,
  "branch": null
}
```
- **Errors:** `400` missing credentials; `401` `"Incorrect details or wrong sign-in page."` or expired/used temp password; `403` suspended account or attempting non-shopper portal with mobile token; `429` lockout or IP limit.

#### `GET /api/v1/auth/me`
- **Auth:** `Authorization: Bearer <token>` | **Rate Limit:** None
- **Response (`200`):** `{ "user": { ... }, "supermarket": null, "branch": null }`
- **Errors:** `401` missing/expired/revoked bearer token.

#### `POST /api/v1/auth/logout`
- **Auth:** `Authorization: Bearer <token>` (optional `deviceId` to also revoke device push token) | **Rate Limit:** None
- **Request:** `{ "deviceId": "android-pixel7-abc123" }`
- **Response (`200`):** `{ "success": true, "message": "Logged out successfully." }`

#### `POST /api/v1/auth/password-reset-request`
- **Auth:** Public (free admin-assisted reset request; anti-enumeration) | **Rate Limit:** `passwordResetRequestIpRateLimiter` (`3 / hour / IP` and `3 / hour / identifier`)
- **Request:**
```json
{
  "identifier": "+254712345678",
  "fullName": "Wanjiku Kamau",
  "note": "Lost phone access",
  "portal": "shopper"
}
```
- **Response (`200`):** `{ "success": true, "message": "If we find your account, support will contact you shortly." }`
- **Errors:** `400` invalid identifier/name/note; `429` rate limit exceeded.

#### `POST /api/v1/auth/forgot-password` & `POST /api/v1/auth/reset-password`
- **Auth:** Public | **Rate Limit:** `forgotPasswordIpRateLimiter` (`5 / hour / IP`) / `sensitiveOpsRateLimiter` (`10 / hour / IP`)
- **Request (`/forgot-password`):** `{ "identifier": "wanjiku@example.com", "language": "en" }` -> **Response (`200`):** `{ "success": true, "message": "If an account exists, a recovery message has been sent." }`
- **Request (`/reset-password`):** `{ "identifier": "wanjiku@example.com", "code": "123456", "newPassword": "NewPassword123!" }` -> **Response (`200`):** `{ "success": true, "message": "Password reset successfully. You can now log in." }`
- **Errors:** `400` invalid/expired OTP (locked after 5 wrong attempts) or weak password; `429` rate limit exceeded.

#### `POST /api/v1/auth/change-required-password`
- **Auth:** `Authorization: Bearer <token>` | **Rate Limit:** None
- **Request:** `{ "currentPassword": "Sc!TempPass123", "newPassword": "NewPassword123!" }`
- **Response (`200`):** `{ "success": true, "message": "Your password has been updated.", "user": { ... } }`
- **Errors:** `400` invalid/same password; `401` wrong temporary password or expired session.

### 9.2 Stores, Branches, Search & Price Check

#### `GET /api/v1/supermarkets`
- **Auth:** Public / Bearer optional | **Rate Limit:** None
- **Response (`200`):** `[{ "id": "sm_...", "name": "Savanna Mart", "code": "SAV", "city": "Nairobi", "currency": "KES", "status": "active" }]`

#### `GET /api/v1/branches?supermarketId=&lat=&lng=`
- **Auth:** Public / Bearer optional | **Rate Limit:** None
- **Notes:** Pass device `lat` and `lng` (only after user taps "Find nearest branch") to receive sorted `distanceKm` distances.
- **Response (`200`):** `[{ "id": "br_...", "supermarketId": "sm_...", "name": "Westlands", "city": "Nairobi", "address": "Woodvale Grove", "latitude": -1.2647, "longitude": 36.8049, "distanceKm": 0.6, "isActive": true }]`

#### `POST /api/v1/shopper/select-branch`
- **Auth:** `Authorization: Bearer <token>` (or `x-guest-id`) | **Rate Limit:** None
- **Request:** `{ "branchId": "br_westlands" }`
- **Response (`200`):** `{ "success": true, "branchId": "br_westlands", "supermarketId": "sm_..." }`
- **Errors:** `400` missing `branchId`; `401` expired/invalid bearer header; `404` branch inactive/not found.

#### `GET /api/v1/shopper/branch-products/:branchId`
- **Auth:** Public / Bearer optional (`401` if invalid/expired bearer sent) | **Rate Limit:** None
- **Response (`200`):** `{ "supermarket": { ... }, "branch": { ... }, "products": [{ "id": "...", "barcode": "6161100001014", "name": "Fresh Milk 1L", "effectivePrice": 150, "aisle": "1", "shelf": "A", "activePromotion": null, "isFavourite": false }] }`

#### `POST /api/v1/shopper/scan-lookup`
- **Auth:** Public / Bearer optional (`401` if invalid/expired bearer sent) | **Rate Limit:** None
- **Request:** `{ "branchId": "br_westlands", "barcode": "6161100001014" }`
- **Response (`200`):** `{ "product": { ... }, "effectivePrice": 150, "activePromotion": null }`
- **Errors:** `400` invalid barcode check digit/format; `401` invalid bearer token; `404` product not in branch catalogue (`{ "error": "...", "barcode": "..." }`).

#### `GET /api/v1/shopper/search?branchId=&q=`
- **Auth:** `Authorization: Bearer <token>` (`shopper`) | **Rate Limit:** `shopperSearchRateLimiter` (`25 / min / user or IP`)
- **Response (`200`):** `{ "products": [{ "id": "...", "barcode": "...", "name": "Fresh Milk 1L", "effectivePrice": 150, "finalPrice": 150, "aisleShelf": "1, A", "activePromotion": null }] }`
- **Errors:** `400` missing `branchId` or query `> 80` chars; `401`/`403`; `404` branch unavailable; `429` rate limit.

#### `GET` / `POST /api/v1/shopper/price-check`
- **Auth:** `Authorization: Bearer <token>` (`shopper`) | **Rate Limit:** `priceCheckRateLimiter` (`25 / min / IP`)
- **Request (`POST`):** `{ "branchId": "br_westlands", "barcode": "6161100001014" }` (or query params on `GET`)
- **Response (`200`):** `{ "product": { ... }, "branchPrice": 150, "effectivePrice": 150, "finalPrice": 120, "activePromotion": { ... }, "compareBranches": [{ "branchId": "br_kilimani", "branchName": "Kilimani", "city": "Nairobi", "branchPrice": 155, "finalPrice": 155, "isCurrentBranch": false }] }`
- **Errors:** `400` invalid barcode; `401`/`403`; `404` missing product; `429` rate limit.

#### `POST /api/v1/shopper/missing-barcode-report`
- **Auth:** `Authorization: Bearer <token>` (`shopper`) or `x-guest-id` | **Rate Limit:** `missingBarcodeReportIpLimiter` (`30 / day / IP`) & `missingBarcodeReportUserLimiter` (`20 / day / shopper`)
- **Request:** `{ "barcode": "6169999999992", "note": "500ml yoghurt" }`
- **Response (`200`/`201`):** `{ "success": true, "reportId": "iss_...", "occurrenceCount": 1 }`
- **Errors:** `400` invalid barcode / note `> 200` chars; `401` expired bearer; `403` mismatched server-selected branch; `429` daily limit reached.

### 9.3 Cart, Coupons, Sync, Shared Family Cart & Finish

#### `GET /api/v1/shopper/cart?branchId=&cartId=`
- **Auth:** `Authorization: Bearer <token>` (`shopper`) or `x-guest-id` | **Rate Limit:** None
- **Response (`200`):**
```json
{
  "id": "cart_1730000001",
  "shortCode": "SC-4821",
  "branchId": "br_westlands",
  "status": "active",
  "items": [
    {
      "id": "ci_1",
      "productId": "prod_1",
      "barcode": "6161100001014",
      "name": "Fresh Milk 1L",
      "quantity": 2,
      "lockedPrice": 150,
      "discount": 0,
      "effectiveTotal": 300,
      "addedByName": "Wanjiku"
    }
  ],
  "subtotal": 300,
  "promoDiscountTotal": 0,
  "couponDiscountKes": 30,
  "couponBonusPoints": 0,
  "appliedCouponCode": "SAVE10",
  "totalDiscount": 30,
  "finalTotal": 270,
  "budgetLimit": 1000,
  "budgetSummary": { "limit": 1000, "spent": 270, "remaining": 730, "percentUsed": 27, "status": "ok" }
}
```
- **Errors:** `401` invalid/expired bearer; `403` attempting to read another shopper's cart.

#### `POST /api/v1/shopper/cart/new`
- **Auth:** `Authorization: Bearer <token>` or `x-guest-id` | **Request:** `{ "branchId": "br_westlands" }` | **Response (`200`):** New `Cart` object.

#### `POST /api/v1/shopper/cart/add`
- **Auth:** `Authorization: Bearer <token>` or `x-guest-id` | **Rate Limit:** None
- **Request:** `{ "branchId": "br_westlands", "barcode": "6161100001014", "quantity": 1, "cartId": "cart_..." }`
- **Response (`200`):** Updated `Cart` object with server-locked prices and recalculated totals.
- **Errors:** `400` invalid barcode / cart closed; `401` expired bearer; `403` unauthorized cart; `404` product/branch not found.

#### `PUT /api/v1/shopper/cart/quantity`
- **Auth:** `Authorization: Bearer <token>` or `x-guest-id` | **Request:** `{ "cartId": "cart_...", "itemId": "ci_1", "quantity": 3 }` (<= 0 deletes item) | **Response (`200`):** Updated `Cart`.
- **Errors:** `400` cart closed; `403` trying to edit another member's item in a shared cart.

#### `DELETE /api/v1/shopper/cart/:id`
- **Auth:** `Authorization: Bearer <token>` or `x-guest-id` | **Response (`200`):** Cleared `Cart` (cart owner only).

#### `POST /api/v1/shopper/cart/budget` / `GET` & `PUT /api/v1/shopper/default-budget`
- **Auth:** `budget` supports bearer or guest (`cartOwner` only); `default-budget` requires `shopper` bearer (`requireAuth`, `requireRole(['shopper'])`).
- **Request (`POST /cart/budget`):** `{ "cartId": "cart_...", "budgetLimit": 2500 }` | **Response (`200`):** Updated `Cart` with `budgetSummary`.
- **Request (`PUT /default-budget`):** `{ "defaultBudgetKes": 2500 }` | **Response (`200`):** `{ "defaultBudgetKes": 2500 }`.

#### `GET /api/v1/shopper/coupons?branchId=`
- **Auth:** Public / Bearer optional (`401` if invalid bearer sent) | **Response (`200`):** Active public branch coupons (`hiddenCodeOnly` excluded).

#### `POST /api/v1/shopper/cart/coupon` & `DELETE /api/v1/shopper/cart/coupon`
- **Auth:** Bearer or `x-guest-id` | **Rate Limit:** `couponApplyIpLimiter` (`20 / 10 min / IP`) + `couponApplyUserLimiter` (`12 / 10 min / shopper`)
- **Request (`POST`):** `{ "cartId": "cart_...", "code": "SAVE10" }` | **Request (`DELETE`):** `?cartId=cart_...` or JSON body `{ "cartId": "cart_..." }`
- **Response (`200`):** Updated `Cart` with `couponDiscountKes`, `couponBonusPoints`, `finalTotal`.
- **Errors:** `400` `{ "error": "This code can't be used" }` (identical generic error for invalid/expired/paused/min-spend/wrong-branch/limit-reached); `429` coupon rate limit exceeded.

#### `POST /api/v1/shopper/cart/sync`
- **Auth:** Bearer or `x-guest-id` | **Rate Limit:** None
- **Request:** `{ "branchId": "br_westlands", "cartId": "cart_...", "items": [{ "barcode": "6161100001014", "quantity": 2 }] }`
- **Response (`200`):** Authoritative server-priced `Cart` (`total` recomputed strictly from server catalogue prices & promotions).

#### `POST /api/v1/shopper/cart/finish` (and `POST /api/v1/shopper/cart/lock`)
- **Auth:** Bearer or `x-guest-id` (cart owner only) | **Rate Limit:** None
- **Request:** `{ "cartId": "cart_..." }`
- **Response (`200`):** `{ "success": true, "alreadyClosed": false, "cart": { "shortCode": "SC-4821", "status": "locked", ... }, "summary": { "itemCount": 2, "finalTotal": 270, "estimatedPoints": 15, "noPaymentInApp": true } }`
- **Errors:** `400` empty or cancelled cart; `403` non-owner in shared cart.

#### Shared Family Cart (`POST`/`DELETE /api/v1/shopper/cart/:cartId/share`, `POST /api/v1/shopper/cart/join`, `POST /api/v1/shopper/cart/:cartId/leave`)
- **Auth:** `shopper` bearer required (`401` for guests) | **Rate Limit on `/join`:** `sharedCartJoinIpLimiter` (`20 / 15 min / IP`) + `sharedCartJoinUserLimiter` (`12 / 15 min / shopper`)
- **Create invite (`POST /:cartId/share`):** `{ "inviteCode": "FAM-7K9P2Q", "expiresAt": "...", "maxMembers": 5 }`
- **Join (`POST /cart/join`):** `{ "inviteCode": "FAM-7K9P2Q" }` -> `{ "cart": { ... } }` (strips owner PII; max 5 members)
- **Leave (`POST /:cartId/leave`) / Revoke (`DELETE /:cartId/share`):** `{ "success": true }`.

### 9.4 Shopping Lists, Favourites, Receipts, Loyalty & Push Notifications

#### Shopping Lists (`/api/v1/shopper/shopping-lists*`)
- `GET /api/v1/shopper/shopping-lists` — list caller's lists.
- `POST /api/v1/shopper/shopping-lists` — create list `{ "title": "Weekly", "branchId": "...", "items": [...] }`.
- `POST /api/v1/shopper/shopping-lists/join` — join via `{ "shareCode": "LIST-1234" }`.
- `PUT /api/v1/shopper/shopping-lists/:id` — update `{ "title", "items", "canEdit" }`.
- `DELETE /api/v1/shopper/shopping-lists/:id` — delete owned list.
- `POST /api/v1/shopper/shopping-lists/convert-to-cart` — `{ "listId": "...", "branchId": "..." }` -> `{ "success": true, "matchedCount": 3, "cart": { ... } }`.

#### Favourites & Receipts & Buy Again
- `GET /api/v1/shopper/favourites?branchId=` (`shopper` bearer) -> `{ "barcodes": [...], "products": [...] }`
- `POST /api/v1/shopper/favourites/toggle` (`shopper` bearer) -> `{ "barcode": "6161100001014" }` -> `{ "success": true, "isFavourite": true, "barcodes": [...] }`
- `GET /api/v1/shopper/receipts` (`shopper` bearer) -> `{ "receipts": [...] }` (`noPaymentInApp: true`)
- `POST /api/v1/shopper/receipts/:cartId/buy-again` (`shopper` bearer) -> `{ "branchId": "br_westlands" }` -> `{ "success": true, "shoppingList": { ... }, "availableItems": [...], "unavailableItems": [...] }`

#### Loyalty Points & Rewards
- `GET /api/v1/shopper/loyalty-points` (`shopper` bearer) -> `{ "totalPoints": 240, "tier": "bronze", "history": [...], "ledger": [...] }`
- `GET /api/v1/rewards` -> Public list of active rewards (`RewardItem[]`).
- `GET /api/v1/shopper/rewards/redemptions` (`shopper` bearer) -> Caller's redemption orders.
- `POST /api/v1/shopper/rewards/redeem` (`shopper` bearer, `redemptionRateLimiter` `12 / 15 min / IP`) -> `{ "rewardId": "rew_smartcart_cap", "size": "M", "color": "Emerald Green", "fulfillmentMethod": "collection", "branchId": "br_westlands", "contactPhone": "+254712345678" }` -> `{ "success": true, "order": { ... }, "summary": { ... } }`.

#### Push Tokens (Per Device, Revocable, Shopper Only)
- `GET /api/v1/shopper/push-tokens` (`shopper` bearer) -> `{ "devices": [{ "id": "push_...", "deviceId": "pixel7-abc", "platform": "android", "updatedAt": "..." }] }`
- `POST /api/v1/shopper/push-tokens` (`shopper` bearer, `pushTokenRateLimiter` `15 / hour / user or IP`)
  - **Request:** `{ "token": "fcm_device_token_string_16_plus_chars", "deviceId": "pixel7-abc", "platform": "android" }`
  - **Response (`201`):** `{ "success": true, "deviceId": "pixel7-abc", "platform": "android", "updatedAt": "..." }`
  - **Errors:** `400` invalid token/deviceId/platform; `401` unauthenticated; `403` non-shopper; `429` rate limit.
- `DELETE /api/v1/shopper/push-tokens` or `DELETE /api/v1/shopper/push-tokens/:deviceId` (`shopper` bearer, `pushTokenRateLimiter`)
  - **Response (`200`):** `{ "success": true, "revokedCount": 1 }`.

#### Privacy Data Export & Account Deletion (Kenya DPA)
- `GET /api/v1/shopper/account/export` (`shopper` bearer) -> Downloads complete shopper JSON portability bundle.
- `POST /api/v1/shopper/account/delete` (or `DELETE /api/v1/shopper/account`) (`shopper` bearer, `sensitiveOpsRateLimiter` `10 / hour / IP`)
  - **Request:** `{ "password": "StrongPassword123!" }`
  - **Response (`200`):** `{ "success": true, "message": "Your account has been permanently deleted and your personal data has been removed." }`
  - **Errors:** `400` missing password; `401` wrong password; `403` non-shopper/admin; `429` rate limit.

