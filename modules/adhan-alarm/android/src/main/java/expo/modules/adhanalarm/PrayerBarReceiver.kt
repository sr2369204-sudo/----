package expo.modules.adhanalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class PrayerBarReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    try {
      if (intent.action == ACTION_DISMISSED) {
        PrayerBar.dismissed(context)
      } else {
        PrayerBar.refresh(context)
      }
    } catch (e: Throwable) {
      // The app puts the bar back the next time it is opened.
    }
  }

  companion object {
    const val ACTION_REFRESH = "expo.modules.adhanalarm.BAR_REFRESH"
    const val ACTION_DISMISSED = "expo.modules.adhanalarm.BAR_DISMISSED"
  }
}
