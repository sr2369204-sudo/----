const { withAndroidManifest } = require('expo/config-plugins');

/**
 * The app must never appear over the lock screen. The adhan still plays from
 * its foreground service and shows its alarm notification; opening the app
 * itself requires unlocking the phone like any other app.
 */
module.exports = function withAdhanActivity(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    const activities = app?.activity ?? [];
    for (const activity of activities) {
      activity.$['android:showWhenLocked'] = 'false';
      activity.$['android:turnScreenOn'] = 'false';
    }
    return mod;
  });
};
