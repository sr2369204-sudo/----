// onnxruntime-react-native ships a legacy `unimodule.json`, so Expo autolinking
// treats it as an Expo module and skips the React Native link: `NativeModules.
// Onnxruntime` is then null on Android and the recitation engine cannot start.
// Pointing React Native autolinking at its android folder fixes the link.
module.exports = {
  dependencies: {
    'onnxruntime-react-native': { platforms: { android: { sourceDir: 'android' } } },
  },
};
