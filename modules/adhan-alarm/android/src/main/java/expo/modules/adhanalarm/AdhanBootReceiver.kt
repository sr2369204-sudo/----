package expo.modules.adhanalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class AdhanBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    try {
      AdhanScheduler.restore(context)
    } catch (e: Throwable) {
      // The app puts the alarms back the next time it is opened.
    }
    try {
      PrayerBar.refresh(context)
    } catch (e: Throwable) {
      // The app puts the bar back the next time it is opened.
    }
  }
}
