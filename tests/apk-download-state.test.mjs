import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  apkDownloadProgress,
  formatDownloadPercent,
  formatDownloadSize,
  parseSavedApkDownload,
  planApkDownload,
} from '../src/features/release/apk-download-state.ts';

const RELEASE = {
  version: '1.5.0',
  apkUrl: 'https://github.com/sr2369204-sudo/----/releases/download/v1.5.0/mushaf.apk',
};

function saved(overrides = {}) {
  return {
    version: RELEASE.version,
    apkUrl: RELEASE.apkUrl,
    pauseState: {
      url: RELEASE.apkUrl,
      fileUri: 'file:///data/user/0/app/files/mushaf-update/mushaf-update.apk',
      isDirectory: false,
      resumeData: '113000000',
    },
    bytesWritten: 113_000_000,
    totalBytes: 166_599_256,
    complete: false,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

test('parses a saved download and rejects malformed state', () => {
  assert.deepEqual(parseSavedApkDownload(saved()), saved());
  assert.equal(parseSavedApkDownload(null), null);
  assert.equal(parseSavedApkDownload({}), null);
  assert.equal(parseSavedApkDownload(saved({ version: '' })), null);
  assert.equal(parseSavedApkDownload(saved({ bytesWritten: -1 })), null);
  assert.equal(parseSavedApkDownload(saved({ complete: 'yes' })), null);
  const badResume = saved();
  badResume.pauseState = { ...badResume.pauseState, resumeData: '' };
  assert.equal(parseSavedApkDownload(badResume), null);
});

test('resumes only a partial file for exactly this release', () => {
  assert.equal(planApkDownload(saved(), RELEASE, true, 113_000_000), 'resume');
  // Different version or URL: never append one APK onto another.
  assert.equal(
    planApkDownload(saved({ version: '1.4.0' }), RELEASE, true, 113_000_000),
    'restart',
  );
  assert.equal(
    planApkDownload(saved({ apkUrl: 'https://github.com/x/y.apk' }), RELEASE, true, 10),
    'restart',
  );
  // File gone or empty: nothing to resume.
  assert.equal(planApkDownload(saved(), RELEASE, false, 0), 'restart');
  assert.equal(planApkDownload(saved(), RELEASE, true, 0), 'restart');
  assert.equal(planApkDownload(null, RELEASE, true, 113_000_000), 'restart');
});

test('a finished download goes straight to install, a killed one resumes from size', () => {
  assert.equal(
    planApkDownload(saved({ complete: true }), RELEASE, true, 166_599_256),
    'install',
  );
  // App killed before pause state was saved: partial file + known total
  // still resumes (offset derived from on-disk size with a safety margin).
  const killed = saved();
  killed.pauseState = { ...killed.pauseState, resumeData: undefined };
  assert.equal(planApkDownload(killed, RELEASE, true, 113_000_000), 'resume');
  // Unknown total: cannot trust the partial file as a resume point.
  assert.equal(
    planApkDownload({ ...killed, totalBytes: 0 }, RELEASE, true, 113_000_000),
    'restart',
  );
});

test('progress, percent and size labels are sane and RTL-safe', () => {
  assert.equal(apkDownloadProgress(50, 100), 0.5);
  assert.equal(apkDownloadProgress(150, 100), 1);
  assert.equal(apkDownloadProgress(50, 0), null);
  assert.equal(formatDownloadPercent(0.68), '68٪');
  assert.equal(formatDownloadPercent(0), '0٪');
  assert.equal(formatDownloadPercent(1), '100٪');
  assert.equal(formatDownloadPercent(null), null);
  assert.equal(formatDownloadSize(113_500_000, 166_599_256), '113.5 من 166.6 ميجا');
  assert.equal(formatDownloadSize(10, 0), null);
});

test('installer persists pause state in documents and resumes via DownloadTask', () => {
  const source = readFileSync('src/features/release/apk-installer.ts', 'utf8');
  assert.match(source, /Paths\.document/);
  assert.doesNotMatch(source, /Paths\.cache/);
  assert.match(source, /DownloadTask\.fromSavable/);
  assert.match(source, /task\.savable\(\)/);
  assert.match(source, /pauseAsync\(\)/);
  assert.match(source, /restoreSavedApkDownload/);
});

test('banner hides the download button while downloading and offers the browser', () => {
  const source = readFileSync('src/components/app-update-banner.tsx', 'utf8');
  assert.match(source, /جاري التحميل/);
  assert.match(source, /progressbar/);
  assert.match(source, /فتح في المتصفح/);
  assert.match(source, /استكمال التحميل/);
  // The old flipped percent ("٪68") must not come back.
  assert.doesNotMatch(source, /٪\$\{/);
});
