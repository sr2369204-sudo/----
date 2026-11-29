package expo.modules.adhanalarm

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build

/**
 * Fires at adhan time. App open: start the adhan screen directly. Otherwise
 * post an alarm notification with the adhan sound and a full-screen intent,
 * which opens the screen by itself when the phone is locked or off. If the
 * full-screen part fails, a plain notification with the sound is posted, and a
 * tap still opens the screen.
 */
class AdhanAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val prayer = intent.getStringExtra("prayer") ?: ""
    val at = intent.getLongExtra("at", 0L)
    // The bar's countdown reaches zero now: roll it over to the next prayer.
    try {
      PrayerBar.refresh(context)
    } catch (e: Throwable) {
      // The bar refreshes itself later.
    }
    val open = appIsOpen(context)
    if (!open && !intent.getBooleanExtra("noservice", false)) {
      try {
        val service = Intent(context, AdhanService::class.java)
        service.putExtras(intent)
        service.action = "expo.modules.adhanalarm.ADHAN_PLAY"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(service)
        } else {
          context.startService(service)
        }
        AdhanScheduler.recordFire(context, prayer, at, false, "service", "")
        return
      } catch (e: Throwable) {
        AdhanScheduler.recordFire(context, prayer, at, false, "service-failed", e.toString())
      }
    }
    try {
      fire(context, intent, true)
      AdhanScheduler.recordFire(context, prayer, at, appIsOpen(context), "ok", "")
    } catch (e: Throwable) {
      try {
        fire(context, intent, false)
        AdhanScheduler.recordFire(context, prayer, at, appIsOpen(context), "no-full-screen", e.toString())
      } catch (e2: Throwable) {
        AdhanScheduler.recordFire(context, prayer, at, false, "failed", e.toString() + " | " + e2.toString())
        // Nothing left to try; the next alarm is independent.
      }
    }
  }

  private fun screenIntent(context: Context, prayer: String, at: Long, via: String): Intent {
    val uri = Uri.parse("mushaf://adhan?prayer=" + Uri.encode(prayer) + "&at=" + at + "&via=" + via)
    val launch = Intent(Intent.ACTION_VIEW, uri)
    launch.setPackage(context.packageName)
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    return launch
  }

  private fun appIsOpen(context: Context): Boolean {
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val processes = manager.runningAppProcesses ?: return false
    for (process in processes) {
      if (process.processName == context.packageName &&
        process.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
      ) {
        return true
      }
    }
    return false
  }

  private fun soundUri(context: Context, sound: String): Uri {
    val name = sound.substringBeforeLast('.')
    return Uri.parse("android.resource://" + context.packageName + "/raw/" + name)
  }

  private fun ensureChannel(context: Context, channel: String, sound: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(channel) != null) return
    val created = NotificationChannel(channel, "الأذان", NotificationManager.IMPORTANCE_HIGH)
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
      .build()
    created.setSound(soundUri(context, sound), attributes)
    created.enableVibration(false)
    created.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    manager.createNotificationChannel(created)
  }

  @Suppress("DEPRECATION")
  private fun fire(context: Context, intent: Intent, withFullScreen: Boolean) {
    val prayer = intent.getStringExtra("prayer") ?: ""
    val title = intent.getStringExtra("title") ?: "حان الآن موعد الأذان"
    val body = intent.getStringExtra("body") ?: ""
    val channel = intent.getStringExtra("channel") ?: "adhan-calm-v1"
    val sound = intent.getStringExtra("sound") ?: "adhan_calm.ogg"
    val at = intent.getLongExtra("at", 0L)
    val launch = screenIntent(context, prayer, at, if (withFullScreen) "auto" else "tap")

    if (withFullScreen && appIsOpen(context)) {
      try {
        context.startActivity(launch)
        return
      } catch (e: Throwable) {
        // Fall through to the notification.
      }
    }

    ensureChannel(context, channel, sound)
    val requestCode = (prayer + at).hashCode()
    val tap = PendingIntent.getActivity(
      context,
      requestCode,
      launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, channel)
    } else {
      Notification.Builder(context).setSound(soundUri(context, sound)).setPriority(Notification.PRIORITY_MAX)
    }
    builder
      .setSmallIcon(smallIcon(context))
      .setContentTitle(title)
      .setContentText(body)
      .setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setAutoCancel(true)
      .setContentIntent(tap)
    if (withFullScreen) {
      builder.setFullScreenIntent(tap, true)
    }
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.notify(requestCode, builder.build())
  }

  private fun smallIcon(context: Context): Int {
    val id = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    return if (id != 0) id else android.R.drawable.ic_lock_idle_alarm
  }
}
