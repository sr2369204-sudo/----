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
    val result = JSONObject()
    result.put("count", count)
    result.put("exact", canExact(context))
    result.put("fullScreen", canFullScreen(context))
    return result.toString()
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
