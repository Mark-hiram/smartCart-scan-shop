import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EXPECTED_PORTAL_PHOTO_SLOTS,
  getMissingPhotoFilenames,
  getPortalPhotoOptions,
  pickRandomPortalPhoto,
} from '../src/config/backgrounds';
import { PHOTO_CREDITS, isSafeCreditUrl } from '../src/config/photoCredits';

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
  check('1. Old AI-style jpg files deleted and removed from backgrounds.ts', () => {
    const imgDir = path.join(process.cwd(), 'src/assets/images');
    const files = fs.readdirSync(imgDir);
    const oldJpgs = files.filter((f) => /\.jpe?g$/i.test(f));
    assert.equal(oldJpgs.length, 0, `Expected 0 jpg files in src/assets/images, found: ${oldJpgs.join(', ')}`);

    const bgSrc = fs.readFileSync(path.join(process.cwd(), 'src/config/backgrounds.ts'), 'utf8');
    assert.equal(/\.jpe?g/i.test(bgSrc), false, 'backgrounds.ts must not reference any .jpg files');
    assert.ok(bgSrc.includes('/src/assets/images/photos/*.webp'), 'backgrounds.ts must load WebP files from src/assets/images/photos/');
  });

  check('2. Missing WebP photos fall back cleanly to plain brand-colour gradient (no generated fallback image)', () => {
    assert.deepEqual(
      [...EXPECTED_PORTAL_PHOTO_SLOTS],
      ['shopper-bg', 'shopper-banner', 'supermarket-bg', 'supermarket-banner', 'admin-bg', 'admin-banner']
    );

    const portals = ['shopper', 'staff', 'management', 'admin'] as const;
    const variants = ['backdrop', 'banner'] as const;
    const missing = getMissingPhotoFilenames();

    if (missing.length === 12) {
      for (const p of portals) {
        for (const v of variants) {
          assert.deepEqual(getPortalPhotoOptions(p, v), []);
          assert.equal(pickRandomPortalPhoto(p, v), null);
        }
      }
    }

    const compSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/PortalBackgroundImage.tsx'), 'utf8');
    assert.ok(compSrc.includes('var(--portal-bg-gradient)'), 'Fallback must use --portal-bg-gradient');
    assert.ok(compSrc.includes('var(--portal-banner-gradient)'), 'Banner fallback must use --portal-banner-gradient');
    assert.ok(compSrc.includes("loading={priority ? 'eager' : 'lazy'}"), 'Must preserve lazy loading for non-priority images');
    assert.ok(compSrc.includes('800w') && compSrc.includes('1600w'), 'Must preserve 800w mobile and 1600w desktop sizes');
    assert.ok(compSrc.includes('scrimClass'), 'Must preserve dark scrim overlay for readable text');
  });

  check('3. photoCredits.ts defines all 6 entries and AboutView renders Photo credits list cleanly', () => {
    assert.equal(PHOTO_CREDITS.length, 6);
    const ids = PHOTO_CREDITS.map((c) => c.id);
    assert.deepEqual(ids, [
      'shopper-bg',
      'shopper-banner',
      'supermarket-bg',
      'supermarket-banner',
      'admin-bg',
      'admin-banner',
    ]);

    for (const entry of PHOTO_CREDITS) {
      assert.equal(entry.files.length, 2);
      assert.ok(entry.files[0].endsWith('-800.webp'));
      assert.ok(entry.files[1].endsWith('-1600.webp'));
      assert.ok(entry.photographer.trim().length > 0);
      assert.ok(entry.sourceSite.trim().length > 0);
      assert.ok(entry.sourceUrl.trim().length > 0);
      assert.ok(entry.license.trim().length > 0);
    }

    assert.equal(isSafeCreditUrl('[https://source-url-to-fill]'), false);
    assert.equal(isSafeCreditUrl('javascript:alert(1)'), false);
    assert.equal(isSafeCreditUrl('https://unsplash.com/photos/example'), true);

    const aboutSrc = fs.readFileSync(path.join(process.cwd(), 'src/views/AboutView.tsx'), 'utf8');
    assert.ok(aboutSrc.includes('PHOTO_CREDITS'), 'AboutView must import and render PHOTO_CREDITS');
    assert.ok(aboutSrc.includes('t.photoCreditsTitle'), 'AboutView must display Photo credits heading');
  });

  console.log(`\n[photo-backgrounds-test] Summary: ${passed} PASSED, ${failed} FAILED.`);
} catch (err) {
  console.error('\n[photo-backgrounds-test] FAILURE:', err);
  process.exit(1);
}
