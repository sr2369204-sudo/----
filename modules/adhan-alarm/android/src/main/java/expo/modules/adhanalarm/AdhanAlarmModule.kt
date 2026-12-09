package expo.modules.adhanalarm

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS bridge for the adhan alarms. Every call returns a small JSON string, or
 * an empty one when something failed, so the JS side can fall back to its
 * ordinary scheduled notifications.
 */
class AdhanAlarmModule : Module() {
  private val context: Context?
    get() = appContext.reactContext

  override fun definition() = ModuleDefinition {
    Name("AdhanAlarm")

    Function("schedule") { json: String ->
      val ctx = context
      if (ctx == null) "" else AdhanScheduler.schedule(ctx, json)
    }

    Function("cancelAll") {
      val ctx = context
      if (ctx != null) {
        AdhanScheduler.cancelAll(ctx)
      }
      true
    }

    Function("adhanDiagnostics") {
      val ctx = context
      if (ctx == null) "" else AdhanScheduler.diagnostics(ctx)
    }

    Function("showBar") { json: String ->
      val ctx = context
      if (ctx == null) {
        false
      } else {
        try {
          PrayerBar.show(ctx, json)
        } catch (e: Throwable) {
          false
        }
      }
    }

    Function("barDiagnostics") {
      val ctx = context
      if (ctx == null) "" else PrayerBar.diagnostics(ctx)
    }

    Function("hideBar") {
      val ctx = context
      if (ctx != null) {
        PrayerBar.hide(ctx)
      }
      true
    }

    Function("adhanPlayback") {
      AdhanService.playback()
    }

    Function("stopAdhan") {
      val ctx = context
      if (ctx != null) {
        AdhanService.stop(ctx)
      }
      true
    }

    Function("recordScreen") { via: String, prayer: String ->
      val ctx = context
      if (ctx != null) {
        AdhanScheduler.recordScreen(ctx, via, prayer)
      }
      true
    }

    Function("setImmersive") { enable: Boolean ->
      val activity = appContext.currentActivity
      if (activity == null) {
        false
      } else {
        activity.runOnUiThread {
          try {
            Immersive.apply(activity, enable)
          } catch (e: Throwable) {
            // The navigation bar simply stays as it is.
          }
        }
        true
      }
    }

    Function("setShowOverLockScreen") { enable: Boolean ->
      val activity = appContext.currentActivity
      if (activity == null) {
        false
      } else {
        activity.runOnUiThread {
          try {
            LockScreen.apply(activity, enable)
          } catch (e: Throwable) {
            // The lock screen stays as it is.
          }
        }
        true
      }
    }

    Function("scheduleTest") { json: String ->
      val ctx = context
      if (ctx == null) "" else AdhanScheduler.scheduleTest(ctx, json)
    }

    Function("status") {
      val ctx = context
      if (ctx == null) "" else AdhanScheduler.status(ctx)
    }
  }
}
