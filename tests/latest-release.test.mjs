import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  compareVersions,
  isDirectApkLink,
  isNewerRelease,
  parseLatestRelease,
  RELEASE_CHECK_MIN_INTERVAL_MS,
  releaseCheckRetryDelay,
  shouldStartReleaseCheck,
} from '../src/features/release/latest-release.ts';

test('compares dotted versions numerically, not as text', () => {
  assert.ok(compareVersions('1.0.10', '1.0.9') > 0);
  assert.ok(compareVersions('1.0.0', '1.0.1') < 0);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('abc', '1.0.0'), null);
});

test('any older build is told about the newest release directly', () => {
  const latest = {
    version: '1.0.9',
    apkUrl: 'https://example.com/a.apk',
    fallbackUrl: 'https://example.com/page',
  };
  assert.equal(isNewerRelease('1.0.0', latest), true);
  assert.equal(isNewerRelease('1.0.8', latest), true);
  assert.equal(isNewerRelease('1.0.9', latest), false);
  assert.equal(isNewerRelease('2.0.0', latest), false);
  assert.equal(isNewerRelease(null, latest), false);
});

const MEDIAFIRE_PAGE = 'https://www.mediafire.com/file/yzoh3katv3avd2r/mushaf.apk/file';
const GITHUB_APK =
  'https://github.com/sr2369204-sudo/----/releases/latest/download/mushaf.apk';

test('rejects a malformed or unsafe release file', () => {
  assert.equal(parseLatestRelease(null), null);
  assert.equal(parseLatestRelease({ version: 'x', apkUrl: MEDIAFIRE_PAGE }), null);
  assert.equal(
    parseLatestRelease({ version: '1.0.1', apkUrl: 'http://www.mediafire.com/file/x/mushaf.apk/file' }),
    null,
  );
  assert.equal(parseLatestRelease({ version: '1.0.1', apkUrl: 'javascript:alert(1)' }), null);
  // No fallback in the file: the main link doubles as the fallback.
  assert.deepEqual(parseLatestRelease({ version: '1.0.1', apkUrl: MEDIAFIRE_PAGE }), {
    version: '1.0.1',
    apkUrl: MEDIAFIRE_PAGE,
    fallbackUrl: MEDIAFIRE_PAGE,
  });
  assert.deepEqual(
    parseLatestRelease({ version: '1.0.1', apkUrl: MEDIAFIRE_PAGE, fallbackUrl: GITHUB_APK }),
    { version: '1.0.1', apkUrl: MEDIAFIRE_PAGE, fallbackUrl: GITHUB_APK },
  );
  // A fallback that is present but unsafe rejects the whole file; it is not
  // silently dropped in favour of the main link.
  assert.equal(
    parseLatestRelease({
      version: '1.0.1',
      apkUrl: MEDIAFIRE_PAGE,
      fallbackUrl: 'http://github.com/o/r/releases/latest/download/mushaf.apk',
    }),
    null,
  );
});

test('accepts only the real MediaFire and GitHub release hosts', () => {
  const accepted = [
    MEDIAFIRE_PAGE,
    'https://mediafire.com/file/abc/mushaf.apk/file',
    // MediaFire direct-download servers.
    'https://download.mediafire.com/abc/mushaf.apk',
    'https://download1234.mediafire.com/abc/mushaf.apk',
    GITHUB_APK,
    'https://www.github.com/sr2369204-sudo/----/releases/latest/download/mushaf.apk',
    // The standard https port written out is still the standard port.
    'https://github.com:443/sr2369204-sudo/----/releases/latest/download/mushaf.apk',
  ];
  for (const apkUrl of accepted) {
    assert.ok(parseLatestRelease({ version: '1.0.1', apkUrl }), `should accept ${apkUrl}`);
    assert.ok(
      parseLatestRelease({ version: '1.0.1', apkUrl: MEDIAFIRE_PAGE, fallbackUrl: apkUrl }),
      `should accept fallback ${apkUrl}`,
    );
  }
});

test('rejects look-alike, untrusted, or credentialed release hosts', () => {
  const rejected = [
    'https://evil.example/mushaf.apk',
    'https://mediafire.com.evil.example/file/abc/mushaf.apk/file',
    'https://evilmediafire.com/file/abc/mushaf.apk/file',
    'https://www.mediafire.com.evil.example/file/abc/mushaf.apk/file',
    'https://github.com.evil.example/o/r/releases/latest/download/mushaf.apk',
    'https://evilgithub.com/o/r/releases/latest/download/mushaf.apk',
    // Real GitHub/MediaFire subdomains the release file never needs.
    'https://api.github.com/repos/o/r/releases/latest',
    'https://raw.githubusercontent.com/o/r/main/mushaf.apk',
    'https://objects.githubusercontent.com/github-production-release-asset/mushaf.apk',
    'https://files.mediafire.com/abc/mushaf.apk',
    // Userinfo, in both directions, and a non-standard port.
    'https://user:pass@github.com/o/r/releases/latest/download/mushaf.apk',
    'https://github.com@evil.example/mushaf.apk',
    'https://@github.com/o/r/releases/latest/download/mushaf.apk',
    'https://github.com:8443/o/r/releases/latest/download/mushaf.apk',
    'https://www.mediafire.com:8080/file/abc/mushaf.apk/file',
    // Trailing dot, embedded whitespace, and a backslash authority trick.
    'https://github.com./o/r/releases/latest/download/mushaf.apk',
    'https://github.com/o/r/releases/latest/download/mushaf .apk',
    'https://github.com\\@evil.example/mushaf.apk',
    'not a url',
    '',
    42,
    null,
  ];
  for (const apkUrl of rejected) {
    assert.equal(
      parseLatestRelease({ version: '1.0.1', apkUrl }),
      null,
      `should reject apkUrl ${String(apkUrl)}`,
    );
    assert.equal(
      parseLatestRelease({ version: '1.0.1', apkUrl: MEDIAFIRE_PAGE, fallbackUrl: apkUrl }),
      null,
      `should reject fallbackUrl ${String(apkUrl)}`,
    );
  }
});

test('validates the optional sha256 fingerprint format', () => {
  const lower = 'a'.repeat(64);
  // Absent: accepted, and no fingerprint is invented.
  const without = parseLatestRelease({ version: '1.0.1', apkUrl: GITHUB_APK });
  assert.deepEqual(without, { version: '1.0.1', apkUrl: GITHUB_APK, fallbackUrl: GITHUB_APK });
  assert.equal('sha256' in without, false);
  // Present and well-formed: kept, with uppercase normalised to lowercase.
  assert.equal(
    parseLatestRelease({ version: '1.0.1', apkUrl: GITHUB_APK, sha256: lower }).sha256,
    lower,
  );
  assert.equal(
    parseLatestRelease({
      version: '1.0.1',
      apkUrl: GITHUB_APK,
      sha256: '0123456789ABCDEF'.repeat(4),
    }).sha256,
    '0123456789abcdef'.repeat(4),
  );
  // Present but malformed: the whole file is rejected.
  const malformed = [
    'a'.repeat(63),
    'a'.repeat(65),
    'g'.repeat(64),
    `${'a'.repeat(63)} `,
    '',
    'sha256:' + lower,
    42,
    null,
    true,
  ];
  for (const sha256 of malformed) {
    assert.equal(
      parseLatestRelease({ version: '1.0.1', apkUrl: GITHUB_APK, sha256 }),
      null,
      `should reject sha256 ${String(sha256)}`,
    );
  }
});

test('the committed latest-release.json is valid and not ahead of app.json', () => {
  const file = parseLatestRelease(JSON.parse(readFileSync('latest-release.json', 'utf8')));
  assert.ok(file, 'latest-release.json must have a version and an https apkUrl');
  const app = JSON.parse(readFileSync('app.json', 'utf8')).expo.version;
  assert.ok(compareVersions(file.version, app) <= 0, 'release file version is ahead of app.json');
});

test('tells a direct APK link from a download page', () => {
  assert.equal(isDirectApkLink('https://github.com/o/r/releases/latest/download/mushaf.apk'), true);
  assert.equal(isDirectApkLink('https://www.mediafire.com/file/abc/mushaf.apk/file'), false);
  assert.equal(isDirectApkLink('not a url'), false);
});

test('the committed release file has an https main link and fallback', () => {
  const file = parseLatestRelease(JSON.parse(readFileSync('latest-release.json', 'utf8')));
  assert.match(file.apkUrl, /^https:\/\//);
  assert.match(file.fallbackUrl, /^https:\/\//);
});

test('the workflow patch attaches the built APK to a release', () => {
  const patch = readFileSync('docs/release-workflow.patch', 'utf8');
  assert.match(patch, /gh release (create|upload)/);
  assert.match(patch, /contents: write/);
});

test('release checks re-run on foreground/focus but are throttled', () => {
  const start = 1_000_000;
  // First ever check, and one after the throttle window, may start.
  assert.equal(
    shouldStartReleaseCheck({ now: start, lastStartedAt: null, inFlight: false }),
    true,
  );
  assert.equal(
    shouldStartReleaseCheck({
      now: start + RELEASE_CHECK_MIN_INTERVAL_MS,
      lastStartedAt: start,
      inFlight: false,
    }),
    true,
  );
  // Rapid focus/foreground flapping inside the window may not refetch.
  assert.equal(
    shouldStartReleaseCheck({ now: start + 1_000, lastStartedAt: start, inFlight: false }),
    false,
  );
  // Never duplicate a check that is already in flight, even for a retry.
  assert.equal(
    shouldStartReleaseCheck({ now: start + 60_000, lastStartedAt: start, inFlight: true }),
    false,
  );
  assert.equal(
    shouldStartReleaseCheck({
      now: start + 1_000,
      lastStartedAt: start,
      inFlight: true,
      force: true,
    }),
    false,
  );
  // A backoff retry may bypass the throttle once nothing is in flight.
  assert.equal(
    shouldStartReleaseCheck({
      now: start + 5_000,
      lastStartedAt: start,
      inFlight: false,
      force: true,
    }),
    true,
  );
});

test('failed release checks retry with bounded backoff', () => {
  assert.equal(releaseCheckRetryDelay(1), 5_000);
  assert.equal(releaseCheckRetryDelay(2), 15_000);
  assert.equal(releaseCheckRetryDelay(3), 45_000);
  // Exhausted: wait for the next foreground/focus trigger instead of polling.
  assert.equal(releaseCheckRetryDelay(4), null);
  assert.equal(releaseCheckRetryDelay(0), null);
  assert.equal(releaseCheckRetryDelay(-1), null);
  assert.equal(releaseCheckRetryDelay(1.5), null);
});
