# Smart Cart Mobile App (Flutter)

Native shopper companion app for **Smart Cart** (`Scan. Know. Shop smart.`).
This app strictly supports the **shopper** portal via the `/api/v1` API endpoints. Store management, cashier verification, and platform administration stay exclusively on the web application. **No payment is processed inside this app** — shoppers scan items, track their KES total against a budget, apply till coupons, and show their checkout code (`SC-XXXX` / QR) to the cashier at the till.

---

## 1. Prerequisites

- **Flutter SDK** (`>=3.19.0`, stable channel) with **Dart SDK** (`>=3.3.0`)
- **Android Studio / Android SDK** (API level 35 recommended, minSdk 23)
- For iOS builds: **macOS + Xcode 15+** and **CocoaPods**

---

## 2. Running Locally

```bash
cd mobile
flutter pub get

# Run against production backend (default):
flutter run

# Run against a custom staging HTTPS URL:
flutter run --dart-define=SMARTCART_BASE_URL=https://your-staging-host.example.com

# Local Android emulator development against localhost/10.0.2.2 only:
flutter run \
  --dart-define=SMARTCART_BASE_URL=http://10.0.2.2:3000 \
  --dart-define=ALLOW_LOCAL_HTTP=true
```

> Non-localhost `http://` URLs are rejected by `AppConfig.resolveSafeBaseUrl()` and `network_security_config.xml`.

---

## 3. Running Flutter Tests

```bash
cd mobile
flutter test
flutter analyze
```

Unit tests cover KES two-decimal formatting (`MoneyFormatter`), persistent offline queue merging (`OfflineQueueStore`), HTTPS endpoint guards, bearer token injection, and automatic sign-out on `401`. Widget tests cover `ScanScreen` and `CartScreen` budget alerts, offline `"estimated until synced"` banners, coupon till disclaimers, and no-payment messaging.

---

## 4. Building Release APK & App Bundle (Android)

Set up a release upload keystore (never commit `.jks`/passwords to source control):

```bash
keytool -genkey -v -keystore smartcart-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias smartcart
```

Export signing environment variables and build:

```bash
export ANDROID_KEYSTORE_PATH=/path/to/smartcart-upload.jks
export ANDROID_KEYSTORE_PASSWORD=your_store_password
export ANDROID_KEY_ALIAS=smartcart
export ANDROID_KEY_PASSWORD=your_key_password

cd mobile
flutter build apk --release --dart-define=SMARTCART_BASE_URL=https://smart-scan-cart.onrender.com
flutter build appbundle --release --dart-define=SMARTCART_BASE_URL=https://smart-scan-cart.onrender.com
```

Outputs:
- APK: `mobile/build/app/outputs/flutter-apk/app-release.apk`
- AAB (Google Play): `mobile/build/app/outputs/bundle/release/app-release.aab`

---

## 5. Google Play Store Release Checklist

- [ ] **Play App Signing** enrolled in Google Play Console using an upload keystore backed up securely offline.
- [ ] **App ID & Versioning**: Confirm `applicationId "com.smartcart.app"` and increment `version:` in `pubspec.yaml` (`1.0.0+1`, `+2`, ...).
- [ ] **API Target Level**: `compileSdk = 35`, `targetSdk = 35` verified against current Google Play Policy.
- [ ] **Privacy Policy URL**: Publicly accessible HTTPS URL matching the web app's Privacy Notice (`/legal/privacy`).
- [ ] **Account Deletion URL / Flow**: Verified in-app (`Settings -> Delete my account` calling `DELETE /api/v1/shopper/account`) and public support instructions matching Google Play's Account Deletion policy.
- [ ] **Google Play Data Safety Form**:
  - Personal info: Name, email address, Kenyan phone number (account creation & support).
  - Location (Approximate/Precise, Optional): Collected **only** when the user taps *"Find nearest branch"*; not tracked in the background.
  - Camera permission: Used strictly on-device for barcode scanning.
  - Device ID / Push tokens: Per-device revocable token for order/cart notifications.
  - Financial / Payment info: **None collected** (app does not process payments).
- [ ] **Permissions Declaration**: Confirm why `CAMERA`, `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`, and `USE_BIOMETRIC` are requested (`AndroidManifest.xml`).
- [ ] **Store Listing Assets**:
  - App icon (512x512 PNG using official `#0B1220` + teal `#34D399/#14B8A6` + gold `#FBBF24` mark).
  - Feature graphic (`1024x500`).
  - Phone screenshots (at least 2–4: Welcome, Scan + Running Total, Cart + Budget, Cashier QR Checkout Code) plus tablet screenshots if supporting tablets.
- [ ] **CORS Config on Backend**: Keep `MOBILE_ALLOWED_ORIGINS` empty for pure native Android/iOS builds, or list specific web-wrapper origins if publishing a companion PWA/TWA web view.
