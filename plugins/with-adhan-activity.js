const { withAndroidManifest } = require('expo/config-plugins');

/** Lets the main activity open over the lock screen and wake the screen, for the adhan. */
module.exports = function withAdhanActivity(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    const activities = app?.activity ?? [];
    for (const activity of activities) {
      if (activity.$['android:name'] === '.MainActivity') {
        activity.$['android:showWhenLocked'] = 'true';
        activity.$['android:turnScreenOn'] = 'true';
      }
    }
    return mod;
  });
};
