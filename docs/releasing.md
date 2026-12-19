# Releasing

> One-time setup: the workflow change that publishes releases is saved as
> `docs/release-workflow.patch` because the push token cannot edit workflow files. Apply it once:
> `git apply docs/release-workflow.patch` and commit it (or paste steps 8 and 9 and the
> `permissions: contents: write` lines into `.github/workflows/main.yml` on GitHub). Until then,
> upload `mushaf.apk` to a GitHub Release named `v<version>` by hand and edit `latest-release.json`.

## CI gate: nothing ships unless `verify` is green
The workflow's `verify` job runs on every push to `main` and on manual dispatch
(`workflow_dispatch`): checkout, Node 24 with the npm cache, `npm ci`, `npm test`,
`npx tsc --noEmit`, and `npm run lint`. Both `publish-update` (the OTA publish on push) and
`build` (the manual APK build) declare `needs: verify`, so a red gate means no OTA update is
published and no APK is built.

Lint is currently red (61 errors, as of 2026-12-19), so the gate will stop OTA publishing —
and manual APK builds — until the lint errors are fixed. That freeze is intentional and safe:
it is better to ship nothing than to push unchecked code to every reader's phone. Fix the lint
errors to unfreeze releases; do not bypass the gate by removing `needs: verify` or adding
`continue-on-error`. The gate also does not replace OTA code signing, which is not configured
yet, or branch protection on `main`.

## Normal change (screens, text, logic, images)
Push to `main`. Once the `verify` gate above is green, the workflow publishes an over-the-air
update. Keep `version` in `app.json` unchanged: with the `appVersion` runtime policy an update
only reaches
phones whose installed APK has the same version. Phones check for the update when
the app opens and ask the reader to install it.

## Change that needs a new APK (new native library, new permission, icon, Expo upgrade)

> Pending native change (branch `feat/native-pager`): the reader pager now uses
> `react-native-pager-view`, a native library the 1.3.0 APK does not contain.
> `version` is already bumped to 1.4.0 in `app.json` and `package.json`, and
> with the `appVersion` runtime policy that keeps any OTA published from this
> code away from 1.3.0 phones. Merge, build the 1.4.0 APK, and publish the
> release (steps below) as one sequence: never merge this code with the
> version set back to 1.3.0, or the OTA would reach phones whose APK lacks
> the native pager and the reader would crash on open.
1. Bump `version` in `app.json` and `package.json` (for example 1.0.2 to 1.0.3). Merge to `main`.
2. Actions > "Build Mushaf APK" > Run workflow, branch `main`.
3. The workflow builds the APK, attaches it to a GitHub Release named `v<version>`, and
   commits `latest-release.json` with the new version (message ends with `[skip ci]`).
   The APK link never changes:
   https://github.com/sr2369204-sudo/----/releases/latest/download/mushaf.apk
4. Done. Installed apps that open and are older than `latest-release.json`'s version show the
   "new version" banner. The button downloads the APK inside the app and opens Android's installer.

Do not bump the version until the APK is ready to build: an update published under a new version
reaches only phones that already have that version's APK.

If the workflow cannot push to `main` (branch protection), edit `latest-release.json` by hand:
set `version` to the new version. Keep `apkUrl` as is. `fallbackUrl` (MediaFire page) is opened
only if the in-app download fails; keep it pointing at a copy of the latest APK, or remove the
key to reuse `apkUrl`.

## What the reader sees
- First time: Android asks to allow "install from this app" (permission REQUEST_INSTALL_PACKAGES),
  then shows its own Install screen. Android never installs silently.
- If the direct download fails, the app opens the fallback page in the browser instead.

## Which phones get what
- Phones on a build older than the first one with this code (1.0.1 before the update notice
  reached them) can't see the banner. 1.0.1 phones get the banner through a normal update first.
- The new APK must be signed with the same key as the old one or Android refuses to install over
  it. EAS keeps the Android keystore: https://docs.expo.dev/app-signing/managed-credentials
  Do not delete or regenerate it.

## Which link the app uses
`latest-release.json` has `apkUrl` (main link) and `fallbackUrl`. Today `apkUrl` is the MediaFire
page (fast for readers in Egypt) and `fallbackUrl` is the GitHub release file. A main link that is a
page opens in the browser. A main link that ends in `.apk` (a direct file) is downloaded and installed
inside the app, and if that fails the app opens `fallbackUrl` in the browser.

## Trusted hosts and the APK fingerprint (`sha256`)
The app only accepts `apkUrl`/`fallbackUrl` links that are `https` on a trusted host:
`mediafire.com`, `www.mediafire.com`, MediaFire's direct-download servers
(`download1234.mediafire.com` and the like), `github.com`, or `www.github.com` — with no userinfo
(`https://user@host/…`) and no non-standard port. Look-alike hosts such as
`mediafire.com.evil.example` or `evilmediafire.com` are rejected, as is any other host,
including `objects.githubusercontent.com`: keep the stable
`github.com/…/releases/latest/download/mushaf.apk` link in the JSON and let GitHub redirect at
download time. A present-but-untrusted `fallbackUrl` rejects the whole release file; omitting
`fallbackUrl` reuses `apkUrl`. Note that a trusted host alone does not prove the file is ours —
anyone can upload to MediaFire or GitHub — so the fingerprint below is what actually pins the APK.

`latest-release.json` may carry an optional `sha256`: the SHA-256 of the APK file as 64 hex
characters (either case; the app normalises it to lowercase). A malformed `sha256` rejects the
whole release file, and omitting it is still accepted for now. When releasing, compute the real
fingerprint of the exact APK being published (for example `sha256sum mushaf.apk`) and put it in
the JSON; never copy a fingerprint from anywhere else.

Still required before this channel can be called safe: publishing the real `sha256` for the
current APK (none is published yet, and none should be invented), and making the app verify the
downloaded APK against it before opening the installer. Today the app only validates the
fingerprint's format when parsing the JSON; it does not yet check the downloaded file.
