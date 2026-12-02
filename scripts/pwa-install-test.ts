import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  detectPWAEnvironment,
  persistPWABannerDismissed,
  readPWABannerDismissedRecently,
} from '../src/hooks/usePWAInstall';

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name} -> ${err?.message || err}`);
    throw err;
  }
}

try {
  check('1. Detects installed standalone mode across Chromium, iOS Safari, and Android TWA', () => {
    // Chromium standalone display-mode
    const standaloneRes = detectPWAEnvironment({
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' } as any,
      matchMedia: ((q: string) => ({ matches: q === '(display-mode: standalone)' })) as any,
    });
    assert.equal(standaloneRes.isStandalone, true);
    assert.equal(standaloneRes.isAndroid, true);

    // iOS Safari navigator.standalone === true
    const iosInstalled = detectPWAEnvironment({
      navigator: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)',
        standalone: true,
      } as any,
      matchMedia: (() => ({ matches: false })) as any,
    });
    assert.equal(iosInstalled.isStandalone, true);
    assert.equal(iosInstalled.isIOS, true);

    // Android TWA referrer
    const twaInstalled = detectPWAEnvironment({
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' } as any,
      document: { referrer: 'android-app://com.google.android.apps.smartcart' } as any,
      matchMedia: (() => ({ matches: false })) as any,
    });
    assert.equal(twaInstalled.isStandalone, true);
  });

  check('2. Distinguishes iPhone, iPadOS desktop mode, Android, and desktop correctly', () => {
    const iphone = detectPWAEnvironment({
      navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' } as any,
      matchMedia: (() => ({ matches: false })) as any,
    });
    assert.equal(iphone.platform, 'ios');
    assert.equal(iphone.isIOS, true);
    assert.equal(iphone.isAndroid, false);
    assert.equal(iphone.isStandalone, false);

    const ipadDesktop = detectPWAEnvironment({
      navigator: {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      } as any,
      matchMedia: (() => ({ matches: false })) as any,
    });
    assert.equal(ipadDesktop.platform, 'ios');
    assert.equal(ipadDesktop.isIOS, true);

    const android = detectPWAEnvironment({
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' } as any,
      matchMedia: (() => ({ matches: false })) as any,
    });
    assert.equal(android.platform, 'android');
    assert.equal(android.isAndroid, true);
    assert.equal(android.isIOS, false);

    const desktop = detectPWAEnvironment({
      navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' } as any,
      matchMedia: (() => ({ matches: false })) as any,
    });
    assert.equal(desktop.platform, 'desktop');
    assert.equal(desktop.isIOS, false);
    assert.equal(desktop.isAndroid, false);
  });

  check('3. Dismiss cooldown persists cleanly inside try/catch without breaking when storage throws', () => {
    const store: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    };
    const now = 1_750_000_000_000;
    assert.equal(readPWABannerDismissedRecently(mockStorage, now), false);
    persistPWABannerDismissed(mockStorage, now);
    assert.equal(readPWABannerDismissedRecently(mockStorage, now + 1000), true);
    assert.equal(readPWABannerDismissedRecently(mockStorage, now + 8 * 24 * 60 * 60 * 1000), false);

    const throwingStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    assert.equal(readPWABannerDismissedRecently(throwingStorage, now), false);
    assert.doesNotThrow(() => persistPWABannerDismissed(throwingStorage, now));
  });

  check('4. Custom Install App banner handles beforeinstallprompt, appinstalled, iOS/Android guides, and mounts in App.tsx', () => {
    const hookSrc = fs.readFileSync(path.join(process.cwd(), 'src/hooks/usePWAInstall.ts'), 'utf8');
    assert.ok(hookSrc.includes("'beforeinstallprompt'"));
    assert.ok(hookSrc.includes("'appinstalled'"));
    assert.ok(hookSrc.includes('getInstalledRelatedApps'));

    const bannerSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/PWAInstallBanner.tsx'), 'utf8');
    assert.ok(bannerSrc.includes('if (isInstalled || !shouldShowBanner)'));
    assert.ok(bannerSrc.includes('canPromptNative'));
    assert.ok(bannerSrc.includes('pwaIosStep1'));
    assert.ok(bannerSrc.includes('pwaAndroidStep1'));

    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.ok(appSrc.includes('<PWAInstallBanner />'));
  });

  console.log(`\n[pwa-install-test] Summary: ${passed} PASSED, ${failed} FAILED.`);
} catch (err) {
  console.error('\n[pwa-install-test] FAILURE:', err);
  process.exit(1);
}
