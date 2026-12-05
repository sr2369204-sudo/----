
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

/**
 * Quran Lab TajweedFormer SDK — Android wiring for the generated (CNG) project.
 *
 * `android/` is generated and never edited by hand, so the build-time bits the
 * SDK's Android guide asks for are applied here at prebuild:
 *
 *  - `android.minSdkVersion = 26`: the SDK needs Android 8.0 (API 26) and Expo's
 *    default is 24. Expo maps this Gradle property onto the shared
 *    `minSdkVersion` used by the app and every module.
 *  - `ndk { abiFilters ... }` in the `release` build type: the SDK ships an
 *    x86_64 library for emulators only, so release keeps the phone ABIs.
 *  - `QURANLAB_KEY`: the app key is never in the repository. It is written to
 *    the generated, git-ignored `android/gradle.properties` from the
 *    `QURANLAB_KEY` environment variable, and the Quran Lab module's Gradle
 *    build reads it into `BuildConfig.QURANLAB_KEY` (see
 *    `modules/quranlab-tajweed/android/build.gradle`). On EAS, set
 *    `QURANLAB_KEY` as a secret for the build profile.
 *
 * The dependency itself (`ai.quranlab:tajweedformer`) and the JS bridge live in
 * the local module `modules/quranlab-tajweed`, which Expo autolinks.
 */

const MIN_SDK = 26;

function setProperty(properties, key, value) {
  const existing = properties.find(
    (entry) => entry.type === 'property' && entry.key === key,
  );

  if (existing) {
    existing.value = value;
  } else {
    properties.push({ type: 'property', key, value });
  }
}

module.exports = function withQuranlabSdk(config) {
  config = withGradleProperties(config, (mod) => {
    setProperty(mod.modResults, 'android.minSdkVersion', String(MIN_SDK));

    const key = process.env.QURANLAB_KEY;

    if (key) {
      setProperty(mod.modResults, 'QURANLAB_KEY', key);
    }

    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    if (mod.modResults.contents.includes('quranlab-abiFilters')) {
      return mod;
    }

    mod.modResults.contents = mod.modResults.contents.replace(
      /release\s*\{/,
      (match) =>
        `${match}
            // quranlab-abiFilters: keep the emulator-only x86_64 library out of release.
            ndk {
                abiFilters "arm64-v8a", "armeabi-v7a"
            }`,
    );

    return mod;
  });

  return config;
};
