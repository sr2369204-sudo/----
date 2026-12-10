// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/*',
      // Vendored copy of guideway 0.4.1 (see guideway/PATCHES.md): third-party
      // source we patch instead of lint, the way node_modules is skipped.
      'src/features/onboarding/guideway/**',
    ],
  },
]);
