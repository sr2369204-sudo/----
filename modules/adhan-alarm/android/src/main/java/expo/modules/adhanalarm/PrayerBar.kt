package expo.modules.adhanalarm

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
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
      post(context, buildCustom(context, data, now, next, prev, markers))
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

  private fun smallIcon(context: Context): Int {
    val id = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    return if (id != 0) id else android.R.drawable.ic_menu_recent_history
  }

  private fun isNight(context: Context): Boolean {
    val mode = context.resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
    return mode == android.content.res.Configuration.UI_MODE_NIGHT_YES
  }

  /** Text colors follow the phone's light or dark mode, which is the notification card's mode. */
  private fun applyTheme(views: RemoteViews, night: Boolean, withDay: Boolean) {
    val primary = if (night) Color.WHITE else Color.parseColor("#1B1B1B")
    val secondary = if (night) Color.parseColor("#B3FFFFFF") else Color.parseColor("#99000000")
    views.setTextColor(R.id.bar_next, primary)
    views.setTextColor(R.id.bar_prev, secondary)
    views.setTextColor(R.id.bar_day, primary)
    views.setTextColor(R.id.bar_month, secondary)
    views.setTextColor(R.id.bar_year, secondary)
    if (withDay) {
      val names = intArrayOf(R.id.pr_name_0, R.id.pr_name_1, R.id.pr_name_2, R.id.pr_name_3, R.id.pr_name_4)
      val times = intArrayOf(R.id.pr_time_0, R.id.pr_time_1, R.id.pr_time_2, R.id.pr_time_3, R.id.pr_time_4)
      for (i in 0 until 5) {
        views.setTextColor(names[i], secondary)
        views.setTextColor(times[i], primary)
      }
    }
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
      .setSmallIcon(smallIcon(context))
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

  private fun colorOf(id: String?): Int = Color.parseColor(COLORS[id] ?: "#E6C46E")

  private fun barViews(): Map<String, Int> = mapOf(
    "fajr" to R.id.bar_p_fajr,
    "dhuhr" to R.id.bar_p_dhuhr,
    "asr" to R.id.bar_p_asr,
    "maghrib" to R.id.bar_p_maghrib,
    "isha" to R.id.bar_p_isha,
  )

  private fun arabicTime(at: Long): String {
    val cal = java.util.Calendar.getInstance()
    cal.timeInMillis = at
    val hour = cal.get(java.util.Calendar.HOUR_OF_DAY)
    val twelve = if (hour % 12 == 0) 12 else hour % 12
    val text = twelve.toString() + ":" + cal.get(java.util.Calendar.MINUTE).toString().padStart(2, '0') +
      (if (hour < 12) " ص" else " م")
    val digits = "٠١٢٣٤٥٦٧٨٩"
    val out = StringBuilder()
    for (ch in text) out.append(if (ch in '0'..'9') digits[ch - '0'] else ch)
    return out.toString()
  }

  /** The five prayers of today in the expanded layout; the next one is highlighted. */
  private fun fillDay(views: RemoteViews, markers: List<Marker>, now: Long, next: Marker?) {
    val today = java.util.Calendar.getInstance()
    val ids = listOf("fajr", "dhuhr", "asr", "maghrib", "isha")
    val dots = intArrayOf(R.id.pr_dot_0, R.id.pr_dot_1, R.id.pr_dot_2, R.id.pr_dot_3, R.id.pr_dot_4)
    val names = intArrayOf(R.id.pr_name_0, R.id.pr_name_1, R.id.pr_name_2, R.id.pr_name_3, R.id.pr_name_4)
    val times = intArrayOf(R.id.pr_time_0, R.id.pr_time_1, R.id.pr_time_2, R.id.pr_time_3, R.id.pr_time_4)
    for (i in ids.indices) {
      val found = markers.firstOrNull {
        val c = java.util.Calendar.getInstance()
        c.timeInMillis = it.at
        it.id == ids[i] &&
          c.get(java.util.Calendar.YEAR) == today.get(java.util.Calendar.YEAR) &&
          c.get(java.util.Calendar.DAY_OF_YEAR) == today.get(java.util.Calendar.DAY_OF_YEAR)
      }
      if (found == null) {
        views.setTextViewText(names[i], "")
        views.setTextViewText(times[i], "")
        views.setTextViewText(dots[i], "")
        continue
      }
      val isNext = next != null && next.id == found.id && next.at == found.at
      views.setTextViewText(dots[i], "●")
      views.setTextColor(dots[i], colorOf(found.id))
      views.setTextViewText(names[i], found.name)
      views.setTextViewText(times[i], arabicTime(found.at))
      if (isNext) views.setTextColor(times[i], colorOf(found.id))
    }
  }

  private fun fill(
    views: RemoteViews,
    data: JSONObject,
    now: Long,
    next: Marker?,
    prev: Marker?,
  ) {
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
    val barId = prev?.id ?: "dhuhr"
    for ((id, view) in barViews()) {
      views.setViewVisibility(view, if (id == barId) View.VISIBLE else View.GONE)
    }
    barViews()[barId]?.let { views.setProgressBar(it, 1000, (fraction.coerceIn(0f, 1f) * 1000).toInt(), false) }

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
  }

  private fun buildCustom(
    context: Context,
    data: JSONObject,
    now: Long,
    next: Marker?,
    prev: Marker?,
    markers: List<Marker>,
  ): Notification {
    // Collapsed notifications clip custom content to about 48dp, so the compact layout
    // is used there; the roomy layout shows when the notification is expanded.
    val compact = RemoteViews(context.packageName, R.layout.prayer_bar_compact)
    val expanded = RemoteViews(context.packageName, R.layout.prayer_bar)
    val night = isNight(context)
    fill(compact, data, now, next, prev)
    fill(expanded, data, now, next, prev)
    applyTheme(compact, night, false)
    applyTheme(expanded, night, true)
    fillDay(expanded, markers, now, next)

    // The system inflates the layouts later and drops the notification silently if that
    // fails, so inflate both here once: an error throws and the plain fallback is posted.
    compact.apply(context, android.widget.FrameLayout(context))
    expanded.apply(context, android.widget.FrameLayout(context))

    return builder(context)
      .setStyle(Notification.DecoratedCustomViewStyle())
      .setCustomContentView(compact)
      .setCustomBigContentView(expanded)
      .build()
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
    if (next != null && next.at + 500L < at) at = next.at + 500L
    try {
      val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
      if (exact) {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, refreshIntent(context))
      } else {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, refreshIntent(context))
      }
    } catch (e: Throwable) {
      // The app refreshes the bar whenever it opens.
    }
  }
}
