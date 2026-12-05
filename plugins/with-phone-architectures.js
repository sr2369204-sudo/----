const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

/**
 * Builds the APK for phones, with the native libraries compressed.
 *
 * The recitation engine carries its own native runtime (onnxruntime), about
 * 35 MB per architecture, and every architecture in the APK is one more copy of
 * it. The two emulator architectures (x86, x86_64) are never installed on a
 * phone, so they only made the download bigger: with them the APK was 310 MB.
 * arm64-v8a covers current phones and armeabi-v7a the older 32-bit ones.
 *
 * Android also stores native libraries uncompressed by default so they can be
 * loaded straight out of the archive. That leaves the runtime at full size in
 * the download; compressed it is about a third as big, and the installer
 * unpacks it once, at install time.
 */
function withPhoneArchitectures(config) {
  const architectures = ['arm64-v8a', 'armeabi-v7a'];
  return withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter(
      (entry) => !(entry.type === 'property' && entry.key === 'reactNativeArchitectures'),
    );
    mod.modResults.push({
      type: 'property',
      key: 'reactNativeArchitectures',
      value: architectures.join(','),
    });
    return mod;
  });
}

function withCompressedNativeLibs(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') return mod;
    if (mod.modResults.contents.includes('useLegacyPackaging')) return mod;
    mod.modResults.contents += `
android {
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
}
`;
    return mod;
  });
}

module.exports = function withPhoneBuild(config) {
  return withCompressedNativeLibs(withPhoneArchitectures(config));
};
