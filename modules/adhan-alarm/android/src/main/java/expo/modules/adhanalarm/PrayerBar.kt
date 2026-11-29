package expo.modules.adhanalarm

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * The always-visible prayer notification: next prayer with a live countdown,
 * the last prayer with time since, a progress line, and the Hijri date.
 * Plain Android APIs only. If the custom layout fails for any reason, a plain
 * two-line notification with the same facts is posted instead.
 */
object PrayerBar {
  private const val PREFS = "prayer_bar"
  private const val KEY_DATA = "data"
  private const val KEY_DISMISSED = "dismissed"
  private const val KEY_DIAG = "diag"
  private const val CHANNEL = "prayer-bar-v1"
  private const val NOTIFICATION_ID = 4417
  private const val REFRESH_MS = 15 * 60_000L

  private val COLORS = mapOf(
    "fajr" to "#7FB3E6",
    "dhuhr" to "#E6C46E",
    "asr" to "#E9A35C",
    "maghrib" to "#E07A8A",
    "isha" to "#9A8FE0",
  )

  private class Marker(val id: String, val name: String, val at: Long)

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** Saves the schedule sent by the app and shows the bar. [json] has markers and hijri. */
  fun show(context: Context, json: String): Boolean {
    JSONObject(json)
    prefs(context).edit().putString(KEY_DATA, json).putBoolean(KEY_DISMISSED, false).apply()
    // Build and post on the main thread: views are inflated here, and the JS thread has no Looper.
    Handler(Looper.getMainLooper()).post {
      try {
        refresh(context)
      } catch (e: Throwable) {
        saveDiagnostics(context, "none", false, "refresh: " + e.toString(), 0, 0L)
      }
    }
    return true
  }

  fun hide(context: Context) {
    prefs(context).edit().remove(KEY_DATA).apply()
    cancelRefresh(context)
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.cancel(NOTIFICATION_ID)
  }

  fun dismissed(context: Context) {
    prefs(context).edit().putBoolean(KEY_DISMISSED, true).apply()
    cancelRefresh(context)
  }

  /** Rebuilds the notification from the saved schedule and arms the next refresh. */
  fun refresh(context: Context) {
    val saved = prefs(context).getString(KEY_DATA, null) ?: return
    if (prefs(context).getBoolean(KEY_DISMISSED, false)) return
    val data = JSONObject(saved)
    val now = System.currentTimeMillis()
    val list = data.getJSONArray("markers")
    val markers = ArrayList<Marker>()
    for (i in 0 until list.length()) {
      val item = list.getJSONObject(i)
      markers.add(Marker(item.getString("id"), item.getString("name"), item.getLong("at")))
    }
    markers.sortBy { it.at }
    val next = markers.firstOrNull { it.at > now }
    val prev = markers.lastOrNull { it.at <= now }
    var mode = "custom"
    var error = ""
    try {
      post(context, buildCustom(context, data, now, next, prev))
    } catch (e: Throwable) {
      error = "custom: " + e.toString()
      mode = "plain"
      try {
        post(context, buildPlain(context, now, next, prev))
      } catch (e2: Throwable) {
        mode = "none"
        error = error + " | plain: " + e2.toString()
      }
    }
    saveDiagnostics(context, mode, isPosted(context), error, markers.size, next?.at ?: 0L)
    scheduleRefresh(context, now, next)
  }

  private fun isPosted(context: Context): Boolean {
    return try {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.activeNotifications.any { it.id == NOTIFICATION_ID }
    } catch (e: Throwable) {
      false
    }
  }

  private fun saveDiagnostics(
    context: Context,
    mode: String,
    posted: Boolean,
    error: String,
    markers: Int,
    nextAt: Long,
  ) {
    try {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val json = JSONObject()
      json.put("at", System.currentTimeMillis())
      json.put("mode", mode)
      json.put("posted", posted)
      json.put("error", error)
      json.put("markers", markers)
      json.put("nextAt", nextAt)
      json.put("sdk", Build.VERSION.SDK_INT)
      json.put("device", Build.MANUFACTURER + " " + Build.MODEL)
      json.put("enabled", manager.areNotificationsEnabled())
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val channel = manager.getNotificationChannel(CHANNEL)
        json.put("channelImportance", channel?.importance ?: -1)
      }
      prefs(context).edit().putString(KEY_DIAG, json.toString()).apply()
    } catch (e: Throwable) {
      // Diagnostics must never break the notification.
    }
  }

  /** The result of the last build, for the settings screen. */
  fun diagnostics(context: Context): String {
    return prefs(context).getString(KEY_DIAG, null) ?: ""
  }

  private fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL) != null) return
    val channel = NotificationChannel(CHANNEL, "شريط الصلاة", NotificationManager.IMPORTANCE_LOW)
    channel.setSound(null, null)
    channel.enableVibration(false)
    channel.setShowBadge(false)
    channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    manager.createNotificationChannel(channel)
  }

  private fun builder(context: Context): Notification.Builder {
    ensureChannel(context)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, CHANNEL)
    } else {
      Notification.Builder(context).setPriority(Notification.PRIORITY_LOW)
    }
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
    if (open != null) {
      builder.setContentIntent(
        PendingIntent.getActivity(
          context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ),
      )
    }
    val dismissIntent = Intent(context, PrayerBarReceiver::class.java)
    dismissIntent.action = PrayerBarReceiver.ACTION_DISMISSED
    builder.setDeleteIntent(
      PendingIntent.getBroadcast(
        context, 1, dismissIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      ),
    )
    return builder
      .setSmallIcon(android.R.drawable.ic_menu_recent_history)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setCategory(Notification.CATEGORY_STATUS)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
  }

  private fun post(context: Context, notification: Notification) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.notify(NOTIFICATION_ID, notification)
  }

  private fun progressBitmap(fraction: Float, color: Int): Bitmap {
    val width = 600
    val height = 8
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.color = Color.argb(64, 255, 255, 255)
    canvas.drawRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), 4f, 4f, paint)
    val filled = (width * fraction.coerceIn(0f, 1f))
    if (filled > 0f) {
      paint.color = color
      // Right to left, like the Arabic layout.
      canvas.drawRoundRect(RectF(width - filled, 0f, width.toFloat(), height.toFloat()), 4f, 4f, paint)
    }
    return bitmap
  }

  private fun colorOf(id: String?): Int = Color.parseColor(COLORS[id] ?: "#E6C46E")

  private fun buildCustom(
    context: Context,
    data: JSONObject,
    now: Long,
    next: Marker?,
    prev: Marker?,
  ): Notification {
    val views = RemoteViews(context.packageName, R.layout.prayer_bar)
    val elapsed = SystemClock.elapsedRealtime()
    if (next != null) {
      views.setViewVisibility(R.id.bar_next, View.VISIBLE)
      views.setChronometerCountDown(R.id.bar_next, true)
      views.setChronometer(R.id.bar_next, elapsed + (next.at - now), next.name + " · باقي %s", true)
      views.setTextColor(R.id.bar_dot_next, colorOf(next.id))
    } else {
      views.setViewVisibility(R.id.bar_next, View.GONE)
    }
    if (prev != null) {
      views.setViewVisibility(R.id.bar_prev_row, View.VISIBLE)
      views.setChronometerCountDown(R.id.bar_prev, false)
      views.setChronometer(R.id.bar_prev, elapsed - (now - prev.at), prev.name + " · مضى %s", true)
      views.setTextColor(R.id.bar_dot_prev, colorOf(prev.id))
    } else {
      views.setViewVisibility(R.id.bar_prev_row, View.GONE)
    }
    var fraction = 0f
    if (next != null && prev != null && next.at > prev.at) {
      fraction = (now - prev.at).toFloat() / (next.at - prev.at).toFloat()
    }
    views.setImageViewBitmap(R.id.bar_progress, progressBitmap(fraction, colorOf(prev?.id)))

    val hijri = data.optJSONArray("hijri")
    var picked: JSONObject? = null
    if (hijri != null) {
      for (i in 0 until hijri.length()) {
        val entry = hijri.getJSONObject(i)
        if (entry.optLong("from") <= now) picked = entry
      }
    }
    views.setTextViewText(R.id.bar_day, picked?.optString("day") ?: "")
    views.setTextViewText(R.id.bar_month, picked?.optString("month") ?: "")
    views.setTextViewText(R.id.bar_year, picked?.optString("year") ?: "")

    // The system inflates the layout later and drops the notification silently if that
    // fails, so inflate it here once: an error throws and the plain fallback is posted.
    views.apply(context, android.widget.FrameLayout(context))

    val b = builder(context)
      .setStyle(Notification.DecoratedCustomViewStyle())
      .setCustomContentView(views)
      .setCustomBigContentView(views)
    return b.build()
  }

  private fun span(ms: Long): String {
    val minutes = (ms / 60_000L).coerceAtLeast(0)
    return (minutes / 60).toString() + ":" + (minutes % 60).toString().padStart(2, '0')
  }

  private fun buildPlain(context: Context, now: Long, next: Marker?, prev: Marker?): Notification {
    val title = if (next != null) next.name + " · باقي " + span(next.at - now) else "افتح المصحف لتحديث المواقيت"
    val text = if (prev != null) prev.name + " · مضى " + span(now - prev.at) else ""
    return builder(context).setContentTitle(title).setContentText(text).build()
  }

  private fun refreshIntent(context: Context): PendingIntent {
    val intent = Intent(context, PrayerBarReceiver::class.java)
    intent.action = PrayerBarReceiver.ACTION_REFRESH
    return PendingIntent.getBroadcast(
      context, 2, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun cancelRefresh(context: Context) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    alarms.cancel(refreshIntent(context))
  }

  /** Next refresh: just after the next prayer, or in 15 minutes for the progress line. */
  private fun scheduleRefresh(context: Context, now: Long, next: Marker?) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    var at = now + REFRESH_MS
    if (next != null && next.at + 1_500L < at) at = next.at + 1_500L
    try {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, refreshIntent(context))
    } catch (e: Throwable) {
      // The app refreshes the bar whenever it opens.
    }
  }
}
