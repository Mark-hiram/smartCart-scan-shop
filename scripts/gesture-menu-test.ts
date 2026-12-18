// Copyright (c) 2026 SmartCart Owner. All rights reserved.
// Unit tests for Hand-Gesture Hologram Menu, Clap-to-Deploy, Cursor Smoothing,
// Hand-Size-Relative Pinch Detection, Role-Scoped Menu Permissions, and Mocked Camera Capability.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AdaptiveFpsController,
  CursorSmoother,
  NormalizedPoint,
  PinchHoldTracker,
  computeHandScale,
  evaluatePinch,
} from '../src/utils/gestureMath';
import {
  ClapPatternAnalyzer,
  computeAudioFrameMetrics,
} from '../src/utils/clapDetector';
import {
  buildGestureMenuForUser,
  classifyCameraError,
  detectGestureDeviceCapability,
} from '../src/utils/gestureMenuConfig';
import { STAFF_PRESETS } from '../src/types';
import { translations } from '../src/utils/i18n';

/**
 * Helper: build a synthetic 21-landmark hand at a given scale and thumb-index separation ratio.
 */
function buildMockHand(scale: number, thumbIndexRatio: number): NormalizedPoint[] {
  const pts: NormalizedPoint[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  // Wrist (0) and Middle MCP (9) define hand scale
  pts[0] = { x: 0.5, y: 0.5 + scale };
  pts[9] = { x: 0.5, y: 0.5 };
  // Palm width (5 to 17)
  pts[5] = { x: 0.5 - scale * 0.4, y: 0.52 };
  pts[17] = { x: 0.5 + scale * 0.4, y: 0.52 };
  // Index tip (8) and Thumb tip (4) separated by scale * thumbIndexRatio
  pts[8] = { x: 0.5, y: 0.5 - scale * 0.6 };
  pts[4] = { x: 0.5 + scale * thumbIndexRatio, y: 0.5 - scale * 0.6 };
  return pts;
}

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name} -> ${err?.message || err}`);
  }
}

async function run() {
  console.log('[gesture-menu-test] Running Hand-Gesture Hologram Menu & Clap-to-Deploy unit tests...');

  await test('Pinch detection scales relative to hand size (far small hand vs close large hand)', () => {
    const smallOpen = buildMockHand(0.08, 0.7);
    const largeOpen = buildMockHand(0.32, 0.7);
    assert.ok(Math.abs(computeHandScale(smallOpen) - 0.08) < 1e-6);
    assert.ok(Math.abs(computeHandScale(largeOpen) - 0.32) < 1e-6);

    assert.equal(evaluatePinch(smallOpen, false).isPinching, false);
    assert.equal(evaluatePinch(largeOpen, false).isPinching, false);

    const smallPinch = buildMockHand(0.08, 0.25);
    const largePinch = buildMockHand(0.32, 0.25);
    assert.equal(evaluatePinch(smallPinch, false).isPinching, true);
    assert.equal(evaluatePinch(largePinch, false).isPinching, true);
  });

  await test('Pinch hysteresis prevents threshold chatter and hold-to-confirm rejects accidental brief pinches', () => {
    // Ratio 0.42 is between enterRatio (0.36) and exitRatio (0.48)
    const midHand = buildMockHand(0.2, 0.42);
    assert.equal(evaluatePinch(midHand, false).isPinching, false, 'Should not enter pinch at 0.42');
    assert.equal(evaluatePinch(midHand, true).isPinching, true, 'Should remain pinched at 0.42 via hysteresis');

    const releasedHand = buildMockHand(0.2, 0.55);
    assert.equal(evaluatePinch(releasedHand, true).isPinching, false, 'Should release past exitRatio');

    // Hold-to-confirm tracker (420ms dwell)
    const tracker = new PinchHoldTracker(420);
    // Brief accidental pinch (150ms) does not confirm
    assert.equal(tracker.update('shopper:cart', true, 1000).confirmedId, null);
    const mid = tracker.update('shopper:cart', true, 1150);
    assert.equal(mid.confirmedId, null);
    assert.ok(mid.progress > 0.3 && mid.progress < 0.4);
    // Released early -> resets cleanly
    assert.equal(tracker.update('shopper:cart', false, 1200).progress, 0);

    // Sustained hold >= 420ms confirms exactly once until released
    assert.equal(tracker.update('shopper:scan', true, 2000).confirmedId, null);
    const confirmed = tracker.update('shopper:scan', true, 2430);
    assert.equal(confirmed.confirmedId, 'shopper:scan');
    assert.equal(confirmed.progress, 1);
    // Continuing to hold must not re-fire
    assert.equal(tracker.update('shopper:scan', true, 2600).confirmedId, null);
  });

  await test('CursorSmoother applies low-pass filtering, deadzone jitter damping, and X mirroring', () => {
    const smoother = new CursorSmoother({ alpha: 0.3, deadzone: 0.005, mirrorX: true });
    // Raw x=0.2 mirrors to 0.8
    const p0 = smoother.update({ x: 0.2, y: 0.3 });
    assert.ok(Math.abs(p0.x - 0.8) < 1e-6);
    assert.ok(Math.abs(p0.y - 0.3) < 1e-6);

    // Tiny jitter inside deadzone (0.002) is ignored
    const pJitter = smoother.update({ x: 0.201, y: 0.301 });
    assert.equal(pJitter.x, p0.x);
    assert.equal(pJitter.y, p0.y);

    // Large step input to raw x=0.8 (mirrored 0.2) converges smoothly without overshoot
    const p1 = smoother.update({ x: 0.8, y: 0.7 });
    assert.ok(p1.x < p0.x && p1.x > 0.2, `Expected smoothed X between 0.2 and 0.8, got ${p1.x}`);
    assert.ok(p1.y > p0.y && p1.y < 0.7, `Expected smoothed Y between 0.3 and 0.7, got ${p1.y}`);

    // Out-of-bounds clamped to [0, 1]
    smoother.reset();
    const clamped = smoother.update({ x: -0.5, y: 1.8 });
    assert.equal(clamped.x, 1);
    assert.equal(clamped.y, 1);
  });

  await test('ClapPatternAnalyzer deploys on double-clap, ignores echo & steady noise, and supports single-clap', () => {
    const analyzer = new ClapPatternAnalyzer({ requiredClaps: 2 });

    // Ambient quiet baseline frames
    for (let t = 0; t < 200; t += 20) {
      const r = analyzer.processFrame({ peak: 0.03, rms: 0.015, highBandRatio: 0.2 }, t);
      assert.equal(r.deployed, false);
    }

    // Steady loud non-transient noise (low crest factor peak/rms = 1.2) must NOT trigger
    for (let t = 220; t < 400; t += 20) {
      const r = analyzer.processFrame({ peak: 0.45, rms: 0.38, highBandRatio: 0.5 }, t);
      assert.equal(r.clapDetected, false);
      assert.equal(r.deployed, false);
    }

    // Reset baseline and perform crisp clap 1 at t=1000
    analyzer.reset();
    const c1 = analyzer.processFrame({ peak: 0.65, rms: 0.14, highBandRatio: 0.55 }, 1000);
    assert.equal(c1.clapDetected, true);
    assert.equal(c1.state, 'first_clap');
    assert.equal(c1.deployed, false);

    // Room echo 60ms later must be ignored by refractory guard
    const echo = analyzer.processFrame({ peak: 0.5, rms: 0.12, highBandRatio: 0.5 }, 1060);
    assert.equal(echo.clapDetected, false);
    assert.equal(echo.deployed, false);

    // Second crisp clap 320ms after first -> DEPLOYS!
    const c2 = analyzer.processFrame({ peak: 0.72, rms: 0.15, highBandRatio: 0.6 }, 1320);
    assert.equal(c2.clapDetected, true);
    assert.equal(c2.state, 'deployed');
    assert.equal(c2.deployed, true);

    // Immediate clap during deploy cooldown must not double-deploy
    const duringCooldown = analyzer.processFrame({ peak: 0.75, rms: 0.14, highBandRatio: 0.6 }, 1700);
    assert.equal(duringCooldown.deployed, false);

    // Single-clap mode deploys on first sharp clap
    const single = new ClapPatternAnalyzer({ requiredClaps: 1 });
    const s1 = single.processFrame({ peak: 0.6, rms: 0.12, highBandRatio: 0.5 }, 2000);
    assert.equal(s1.deployed, true);

    // Audio frame metrics helper extracts valid peak/rms/highBandRatio
    const td = new Uint8Array(64).fill(128);
    td[10] = 255; // sharp peak ~ 1.0
    const fd = new Uint8Array(32).fill(10);
    fd[20] = 200;
    const metrics = computeAudioFrameMetrics(td, fd);
    assert.ok(metrics.peak > 0.95);
    assert.ok((metrics.highBandRatio ?? 0) > 0.5);
  });

  await test('Role-scoped gesture menu enforces permission matrix and never includes destructive actions', () => {
    const forbiddenPattern = /\b(delete|remove|approve|reject|transfer|sign[\s-]?out|logout|suspend|reset|revoke)\b/i;

    // Signed-out or forced-password-change user gets empty menu
    assert.equal(buildGestureMenuForUser(null).length, 0);
    assert.equal(buildGestureMenuForUser({ role: 'shopper', mustChangePassword: true }).length, 0);

    // Shopper menu
    const shopperItems = buildGestureMenuForUser({ role: 'shopper' });
    const shopperTabs = shopperItems.filter((i) => i.kind === 'section').map((i) => i.targetTab);
    assert.deepEqual(shopperTabs, ['scan', 'cart', 'lists', 'price_check', 'rewards', 'history']);

    // Staff: cashier preset (only verifyCarts)
    const cashierItems = buildGestureMenuForUser({ role: 'staff', permissions: STAFF_PRESETS.cashier });
    assert.deepEqual(
      cashierItems.filter((i) => i.kind === 'section').map((i) => i.targetTab),
      ['till']
    );

    // Staff: stock_clerk preset (only viewStock)
    const clerkItems = buildGestureMenuForUser({ role: 'staff', permissions: STAFF_PRESETS.stock_clerk });
    assert.deepEqual(
      clerkItems.filter((i) => i.kind === 'section').map((i) => i.targetTab),
      ['stock']
    );

    // Staff: branch_manager preset (all 4 staff sections)
    const managerItems = buildGestureMenuForUser({ role: 'staff', permissions: STAFF_PRESETS.branch_manager });
    assert.deepEqual(
      managerItems.filter((i) => i.kind === 'section').map((i) => i.targetTab),
      ['till', 'stock', 'promotions', 'reports']
    );

    // Staff: zero permissions gets only Settings & Exit
    const restrictedStaff = buildGestureMenuForUser({
      role: 'staff',
      permissions: {
        viewStock: false,
        editStock: false,
        viewPrices: false,
        editPrices: false,
        managePromotions: false,
        verifyCarts: false,
        viewReports: false,
      },
    });
    assert.deepEqual(restrictedStaff.map((i) => i.kind), ['settings', 'exit']);

    // Owner & Admin
    const ownerItems = buildGestureMenuForUser({ role: 'owner' });
    assert.ok(ownerItems.some((i) => i.targetTab === 'branches'));
    assert.ok(!ownerItems.some((i) => i.targetTab === 'supermarkets'));

    const adminItems = buildGestureMenuForUser({ role: 'admin' });
    assert.ok(adminItems.some((i) => i.targetTab === 'supermarkets'));
    assert.ok(!adminItems.some((i) => i.targetTab === 'scan'));

    // Every item across all roles must be non-destructive
    const allItems = [...shopperItems, ...cashierItems, ...clerkItems, ...managerItems, ...ownerItems, ...adminItems];
    for (const item of allItems) {
      assert.equal(item.destructive, false);
      assert.ok(!forbiddenPattern.test(item.label), `Destructive label leaked: ${item.label}`);
      assert.ok(!forbiddenPattern.test(item.id), `Destructive id leaked: ${item.id}`);
    }
  });

  await test('Mocked camera capability, error classification, adaptive FPS downgrade, and local MediaPipe assets', async () => {
    // Desktop with camera -> visible
    const desktopCap = await detectGestureDeviceCapability(
      {
        getUserMedia: async () => ({ getTracks: () => [] } as unknown as MediaStream),
        enumerateDevices: async () => [{ kind: 'videoinput', label: 'Integrated Webcam' }],
      },
      1280
    );
    assert.equal(desktopCap.supported, true);
    assert.equal(desktopCap.showTriggerButton, true);

    // Phone with ONLY back camera -> hidden
    const phoneBackOnly = await detectGestureDeviceCapability(
      {
        getUserMedia: async () => ({ getTracks: () => [] } as unknown as MediaStream),
        enumerateDevices: async () => [{ kind: 'videoinput', label: 'Back Triple Camera' }],
      },
      390
    );
    assert.equal(phoneBackOnly.isPhoneViewport, true);
    assert.equal(phoneBackOnly.showTriggerButton, false);

    // Phone with front camera -> shown
    const phoneWithFront = await detectGestureDeviceCapability(
      {
        getUserMedia: async () => ({ getTracks: () => [] } as unknown as MediaStream),
        enumerateDevices: async () => [{ kind: 'videoinput', label: 'Front Camera' }],
      },
      390
    );
    assert.equal(phoneWithFront.showTriggerButton, true);

    // Error classifier
    assert.equal(classifyCameraError(Object.assign(new Error('nope'), { name: 'NotAllowedError' })), 'denied');
    assert.equal(classifyCameraError(Object.assign(new Error('none'), { name: 'NotFoundError' })), 'no_camera');
    assert.equal(classifyCameraError(Object.assign(new Error('busy'), { name: 'NotReadableError' })), 'in_use');

    // Adaptive FPS controller stays standard at 30fps and downgrades at ~10fps
    const fps = new AdaptiveFpsController(16);
    for (let i = 0; i < 30; i++) {
      assert.equal(fps.recordFrameDelta(33).shouldDowngrade, false);
    }
    fps.reset();
    let downgraded = false;
    for (let i = 0; i < 30; i++) {
      if (fps.recordFrameDelta(95).shouldDowngrade) downgraded = true;
    }
    assert.equal(downgraded, true);

    // Verify local bundled MediaPipe model & WASM assets exist (no third-party CDN at runtime)
    assert.ok(fs.existsSync(path.resolve('public/mediapipe/hand_landmarker.task')));
    assert.ok(fs.existsSync(path.resolve('public/mediapipe/wasm/vision_wasm_internal.wasm')));
    const overlaySrc = fs.readFileSync(path.resolve('src/components/GestureMenuOverlay.tsx'), 'utf8');
    assert.ok(!overlaySrc.includes('cdn.jsdelivr.net'), 'Overlay must load MediaPipe from local build, not CDN');
    assert.ok(!overlaySrc.includes('storage.googleapis.com'), 'Overlay must load model from local build, not CDN');

    // EN and SW translation parity
    const enKeys = Object.keys(translations.en).sort();
    const swKeys = Object.keys(translations.sw).sort();
    assert.deepEqual(enKeys, swKeys, 'English and Swahili translation keys must match');
  });

  console.log(`[gesture-menu-test] Summary: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
