package expo.modules.adhanalarm

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/** Keeps the adhan alarms in the system AlarmManager and in SharedPreferences (for reboots). */
object AdhanScheduler {
  private const val PREFS = "adhan_alarm"
  private const val KEY_ITEMS = "items"

  private fun canExact(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    return alarms.canScheduleExactAlarms()
  }

  private fun canFullScreen(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return true
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    return manager.canUseFullScreenIntent()
  }

  fun status(context: Context): String {
    val json = JSONObject()
    json.put("exact", canExact(context))
    json.put("fullScreen", canFullScreen(context))
    return json.toString()
  }

  private fun pendingFor(context: Context, item: JSONObject): PendingIntent {
    val intent = Intent(context, AdhanAlarmReceiver::class.java)
    intent.action = "expo.modules.adhanalarm.FIRE"
    intent.putExtra("prayer", item.optString("prayer"))
    intent.putExtra("title", item.optString("title"))
    intent.putExtra("body", item.optString("body"))
    intent.putExtra("channel", item.optString("channel"))
    intent.putExtra("sound", item.optString("sound"))
    intent.putExtra("soundPath", item.optString("soundPath"))
    intent.putExtra("at", item.optLong("at"))
    return PendingIntent.getBroadcast(
      context,
      item.optString("id").hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun register(context: Context, item: JSONObject): Boolean {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val at = item.optLong("at")
    if (at <= System.currentTimeMillis()) return false
    val pending = pendingFor(context, item)
    // An alarm-clock alarm fires on time even in Doze and needs no exact-alarm permission.
    try {
      val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val show = PendingIntent.getActivity(
        context, 0, open ?: Intent(), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      alarms.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), pending)
      return true
    } catch (e: Throwable) {
      // Fall back to the other kinds below.
    }
    return try {
      if (canExact(context)) {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
      } else {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
      }
      true
    } catch (e: SecurityException) {
      try {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
        true
      } catch (e2: Throwable) {
        false
      }
    } catch (e: Throwable) {
      false
    }
  }

  /** One extra alarm for the settings screen's test button; not saved, so a re-sync leaves it alone. */
  fun scheduleTest(context: Context, json: String): String {
    val result = JSONObject()
    try {
      val ok = register(context, JSONObject(json))
      result.put("ok", ok)
      result.put("error", if (ok) "" else "register-failed")
    } catch (e: Throwable) {
      result.put("ok", false)
      result.put("error", e.toString())
    }
    return result.toString()
  }

  private fun cancelItem(context: Context, item: JSONObject) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    alarms.cancel(pendingFor(context, item))
  }

  fun cancelAll(context: Context) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val old = prefs.getString(KEY_ITEMS, null)
    if (old != null) {
      try {
        val array = JSONArray(old)
        for (i in 0 until array.length()) {
          cancelItem(context, array.getJSONObject(i))
        }
      } catch (e: Throwable) {
        // A damaged record: nothing more to cancel.
      }
    }
    prefs.edit().remove(KEY_ITEMS).apply()
  }

  /** Replaces all alarms with the list in [json]; returns {"count":n,"exact":b,"fullScreen":b}. */
  fun schedule(context: Context, json: String): String {
    cancelAll(context)
    val array = JSONArray(json)
    val kept = JSONArray()
    var count = 0
    for (i in 0 until array.length()) {
      val item = array.getJSONObject(i)
      if (register(context, item)) {
        kept.put(item)
        count += 1
      }
    }
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit().putString(KEY_ITEMS, kept.toString()).apply()
    recordSchedule(context, count, array.length())
    val result = JSONObject()
    result.put("count", count)
    result.put("exact", canExact(context))
    result.put("fullScreen", canFullScreen(context))
    return result.toString()
  }

  private fun recordSchedule(context: Context, count: Int, asked: Int) {
    try {
      val json = JSONObject()
      json.put("at", System.currentTimeMillis())
      json.put("count", count)
      json.put("asked", asked)
      json.put("exact", canExact(context))
      json.put("method", "alarmClock")
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit().putString("last_schedule", json.toString()).apply()
    } catch (e: Throwable) {
      // Diagnostics only.
    }
  }

  fun recordFire(context: Context, prayer: String, scheduledAt: Long, appOpen: Boolean, path: String, error: String) {
    try {
      val json = JSONObject()
      json.put("at", System.currentTimeMillis())
      json.put("prayer", prayer)
      json.put("scheduledAt", scheduledAt)
      json.put("delayMs", System.currentTimeMillis() - scheduledAt)
      json.put("appOpen", appOpen)
      json.put("path", path)
      json.put("error", error)
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit().putString("last_fire", json.toString()).apply()
    } catch (e: Throwable) {
      // Diagnostics only.
    }
  }

  fun recordService(context: Context, state: String, error: String) {
    try {
      val json = JSONObject()
      json.put("at", System.currentTimeMillis())
      json.put("state", state)
      json.put("error", error)
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit().putString("last_service", json.toString()).apply()
    } catch (e: Throwable) {
      // Diagnostics only.
    }
  }

  /** The adhan screen opened; [via] is "auto" (full-screen intent), "tap" or "app". */
  fun recordScreen(context: Context, via: String, prayer: String) {
    try {
      val json = JSONObject()
      json.put("at", System.currentTimeMillis())
      json.put("via", via)
      json.put("prayer", prayer)
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .edit().putString("last_screen", json.toString()).apply()
    } catch (e: Throwable) {
      // Diagnostics only.
    }
  }

  /** What was last scheduled and the last time an alarm fired, for the settings screen. */
  fun diagnostics(context: Context): String {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val json = JSONObject()
    json.put("schedule", prefs.getString("last_schedule", "") ?: "")
    json.put("fire", prefs.getString("last_fire", "") ?: "")
    json.put("service", prefs.getString("last_service", "") ?: "")
    json.put("screen", prefs.getString("last_screen", "") ?: "")
    json.put("exact", canExact(context))
    json.put("fullScreen", canFullScreen(context))
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val next = alarms.nextAlarmClock
    json.put("nextAlarmClock", next?.triggerTime ?: 0L)
    return json.toString()
  }

  /** After a reboot or an app update: put back every alarm still in the future. */
  fun restore(context: Context) {
    val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .getString(KEY_ITEMS, null) ?: return
    val array = JSONArray(saved)
    for (i in 0 until array.length()) {
      register(context, array.getJSONObject(i))
    }
  }
}
