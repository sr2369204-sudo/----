package expo.modules.adhanalarm

import android.app.Activity
import android.os.Build
import android.view.WindowManager

/**
 * Lets the adhan screen show over the lock screen, but only while it is open.
 * The manifest used to ask for this on the main activity, which put every
 * screen, the mushaf included, on top of the lock screen whenever the phone
 * was woken.
 */
object LockScreen {
  @Suppress("DEPRECATION")
  fun apply(activity: Activity, enable: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      activity.setShowWhenLocked(enable)
      activity.setTurnScreenOn(enable)
      return
    }
    val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
      WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
    if (enable) {
      activity.window.addFlags(flags)
    } else {
      activity.window.clearFlags(flags)
    }
  }
}
