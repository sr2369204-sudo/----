package expo.modules.adhanalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import org.json.JSONObject

/**
 * Plays the adhan by itself when the alarm fires and the app is closed. It runs
 * as a foreground service, so the system lets it start the sound, and its
 * notification carries the full-screen intent that opens the adhan screen over
 * the lock screen. If anything fails, the receiver falls back to the ordinary
 * notification with the channel sound.
 */
class AdhanService : Service() {
  private var player: MediaPlayer? = null
  private var wake: PowerManager.WakeLock? = null
  private var focus: AudioFocusRequest? = null
  private var prayer = ""
  private var sound = ""
  private var soundPath = ""
  private val handler = Handler(Looper.getMainLooper())

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null || intent.action == ACTION_STOP) {
      stopAll()
      return START_NOT_STICKY
    }
    prayer = intent.getStringExtra("prayer") ?: ""
    sound = intent.getStringExtra("sound") ?: "adhan_calm.ogg"
    soundPath = intent.getStringExtra("soundPath") ?: ""
    val at = intent.getLongExtra("at", 0L)
    try {
      startInForeground(intent, at)
    } catch (e: Throwable) {
      AdhanScheduler.recordService(this, "foreground-failed", e.toString())
      fallback(intent)
      return START_NOT_STICKY
    }
    try {
      play()
    } catch (e: Throwable) {
      AdhanScheduler.recordService(this, "player-failed", e.toString())
      fallback(intent)
      return START_NOT_STICKY
    }
    current = this
    // A safety stop in case the recording never reports its end.
    handler.postDelayed({ stopAll() }, MAX_MS)
    return START_NOT_STICKY
  }

  private fun screenIntent(via: String, at: Long): Intent {
    val uri = Uri.parse("mushaf://adhan?prayer=" + Uri.encode(prayer) + "&at=" + at + "&via=" + via)
    val launch = Intent(Intent.ACTION_VIEW, uri)
    launch.setPackage(packageName)
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    return launch
  }

  @Suppress("DEPRECATION")
  private fun startInForeground(intent: Intent, at: Long) {
    val title = intent.getStringExtra("title") ?: "حان الآن موعد الأذان"
    val body = intent.getStringExtra("body") ?: ""
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
      val channel = NotificationChannel(CHANNEL, "تشغيل الأذان", NotificationManager.IMPORTANCE_HIGH)
      channel.setSound(null, null)
      channel.enableVibration(false)
      channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      manager.createNotificationChannel(channel)
    }
    val code = (prayer + at).hashCode()
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val tap = PendingIntent.getActivity(this, code, screenIntent("tap", at), flags)
    val full = PendingIntent.getActivity(this, code + 1, screenIntent("auto", at), flags)
    val stopIntent = Intent(this, AdhanService::class.java)
    stopIntent.action = ACTION_STOP
    val stop = PendingIntent.getService(this, code + 2, stopIntent, flags)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL)
    } else {
      Notification.Builder(this).setPriority(Notification.PRIORITY_MAX)
    }
    builder
      .setSmallIcon(smallIcon())
      .setContentTitle(title)
      .setContentText(body)
      .setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setContentIntent(tap)
      .setFullScreenIntent(full, true)
      .addAction(Notification.Action.Builder(null, "إيقاف", stop).build())
    val notification = builder.build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun smallIcon(): Int {
    val id = resources.getIdentifier("notification_icon", "drawable", packageName)
    return if (id != 0) id else android.R.drawable.ic_lock_idle_alarm
  }

  private fun play() {
    // A downloaded voice plays from its file when it is there; otherwise the bundled sound.
    val file = if (soundPath.isNotEmpty()) java.io.File(soundPath) else null
    val useFile = file != null && file.isFile && file.length() > 0
    val name = sound.substringBeforeLast('.')
    val id = if (useFile) 0 else resources.getIdentifier(name, "raw", packageName)
    if (!useFile && id == 0) throw IllegalStateException("raw resource not found: " + name)
    if (useFile) sound = soundPath
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
      .build()
    try {
      val power = getSystemService(Context.POWER_SERVICE) as PowerManager
      wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mushaf:adhan")
      wake?.acquire(MAX_MS)
    } catch (e: Throwable) {
      // The foreground service keeps the process alive anyway.
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
          .setAudioAttributes(attributes)
          .build()
        focus = request
        (getSystemService(Context.AUDIO_SERVICE) as AudioManager).requestAudioFocus(request)
      }
    } catch (e: Throwable) {
      // Playing without focus is fine.
    }
    val mp = MediaPlayer()
    mp.setAudioAttributes(attributes)
    if (useFile) {
      mp.setDataSource(soundPath)
    } else {
      val afd = resources.openRawResourceFd(id)
      try {
        mp.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
      } finally {
        afd.close()
      }
    }
    mp.setOnPreparedListener {
      try {
        it.start()
        AdhanScheduler.recordService(this, "playing", "")
      } catch (e: Throwable) {
        AdhanScheduler.recordService(this, "start-failed", e.toString())
        stopAll()
      }
    }
    mp.setOnCompletionListener {
      AdhanScheduler.recordService(this, "finished", "")
      stopAll()
    }
    mp.setOnErrorListener { _, what, extra ->
      AdhanScheduler.recordService(this, "error", "what=$what extra=$extra")
      stopAll()
      true
    }
    player = mp
    mp.prepareAsync()
  }

  private fun fallback(intent: Intent) {
    try {
      val again = Intent(this, AdhanAlarmReceiver::class.java)
      again.action = "expo.modules.adhanalarm.FIRE"
      again.putExtras(intent)
      again.putExtra("noservice", true)
      sendBroadcast(again)
    } catch (e: Throwable) {
      // Nothing more to try.
    }
    release()
    stopSelf()
  }

  private fun release() {
    handler.removeCallbacksAndMessages(null)
    try {
      player?.stop()
    } catch (e: Throwable) {
      // Not started.
    }
    try {
      player?.release()
    } catch (e: Throwable) {
      // Already released.
    }
    player = null
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        focus?.let { (getSystemService(Context.AUDIO_SERVICE) as AudioManager).abandonAudioFocusRequest(it) }
      }
    } catch (e: Throwable) {
      // Focus is released with the process anyway.
    }
    try {
      if (wake?.isHeld == true) wake?.release()
    } catch (e: Throwable) {
      // Timed out already.
    }
    wake = null
    if (current === this) current = null
  }

  fun stopAll() {
    release()
    try {
      stopForeground(true)
    } catch (e: Throwable) {
      // Not in the foreground.
    }
    stopSelf()
  }

  override fun onDestroy() {
    release()
    super.onDestroy()
  }

  companion object {
    const val ACTION_STOP = "expo.modules.adhanalarm.ADHAN_STOP"
    private const val CHANNEL = "adhan-play-v1"
    private const val NOTIFICATION_ID = 4418
    private const val MAX_MS = 8 * 60_000L

    @Volatile
    var current: AdhanService? = null

    /** {"playing":bool,"positionMs":n,"sound":s,"prayer":p} for the adhan screen to take over. */
    fun playback(): String {
      val json = JSONObject()
      val service = current
      var playing = false
      var position = 0
      try {
        val mp = service?.player
        if (mp != null) {
          playing = mp.isPlaying
          position = mp.currentPosition
        }
      } catch (e: Throwable) {
        playing = false
      }
      json.put("playing", playing)
      json.put("positionMs", position)
      json.put("sound", service?.sound ?: "")
      json.put("prayer", service?.prayer ?: "")
      return json.toString()
    }

    fun stop(context: Context) {
      val service = current
      if (service != null) {
        service.stopAll()
      } else {
        try {
          context.stopService(Intent(context, AdhanService::class.java))
        } catch (e: Throwable) {
          // Not running.
        }
      }
    }
  }
}
