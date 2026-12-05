package expo.modules.quranlabtajweed

import ai.quranlab.tajweedformer.Microphone
import ai.quranlab.tajweedformer.TajweedChunk
import ai.quranlab.tajweedformer.TajweedClient
import ai.quranlab.tajweedformer.TajweedEvent
import ai.quranlab.tajweedformer.TajweedHead
import ai.quranlab.tajweedformer.TajweedHeads
import ai.quranlab.tajweedformer.TajweedModel
import ai.quranlab.tajweedformer.TajweedSession
import ai.quranlab.tajweedformer.TajweedSessionOptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/** The heads the feedback engine reads, named in the session options. */
private val FEEDBACK_HEADS = listOf(
  "log_probs",
  "inter1_log_probs",
  "timing_log_probs",
  "attr_qalqalah",
  "gem",
)

/**
 * JS bridge for Quran Lab's TajweedFormer SDK.
 *
 * The SDK owns the microphone and the recogniser: `start` opens one take with
 * `model.listen()`, every recognised chunk is pushed to JS as an `onChunk`
 * event carrying `chunk.decoded.text`, and the session events arrive as
 * `onEvent`. Values cross the bridge as JSON strings and flat maps.
 *
 * `finish` also returns the whole take's heads, the calibration and the
 * reference units, so the app can build its own feedback on what was heard.
 *
 * The key is read once from `BuildConfig.QURANLAB_KEY` (filled by Gradle from
 * the git-ignored `local.properties` / Gradle property) and the client is made
 * once per process, as the SDK requires.
 */
class QuranlabTajweedModule : Module() {
  private var client: TajweedClient? = null
  private var session: TajweedSession? = null
  private var chunksPump: Job? = null
  private var eventsPump: Job? = null

  private fun clientOrNull(): TajweedClient? {
    client?.let { return it }
    val context = appContext.reactContext?.applicationContext ?: return null
    return try {
      // One client per process; reuse the SDK's own singleton if it exists.
      val created = TajweedClient.current ?: TajweedClient(context, BuildConfig.QURANLAB_KEY)
      client = created
      created
    } catch (error: Throwable) {
      null
    }
  }

  /**
   * Downloads and verifies the model (about 55 MB the first time). Called once
   * at first launch, not at the first recitation, so a learner never waits for
   * it mid-take.
   */
  private suspend fun prefetch(): Boolean {
    val active = clientOrNull() ?: return false
    return try {
      active.prefetch { done, total ->
        sendEvent("onProgress", mapOf("done" to done, "total" to total))
      }
      true
    } catch (error: Throwable) {
      false
    }
  }

  /** What the served model is: id, version, contexts, sample clips, backend. */
  private suspend fun modelInfo(): String {
    val active = clientOrNull() ?: return ""
    return try {
      val model = active.model()
      val samples = JSONArray()
      for (clip in model.sampleClips) {
        samples.put(
          JSONObject().apply {
            put("name", clip.name)
            put("kind", clip.kind)
            put("durationMs", clip.durationMs)
          },
        )
      }
      JSONObject().apply {
        put("id", model.id)
        put("version", model.version)
        put("build", model.build)
        put("contexts", JSONArray(model.contexts))
        put("defaultContext", model.defaultContext)
        put("chunkMs", model.chunkMs())
        put("backend", model.backend.name)
        put("hasCalibration", model.calibration != null)
        put("hasReference", model.reference != null)
        put("sampleClips", samples)
        put("microphoneSampleRate", Microphone.sampleRate)
      }.toString()
    } catch (error: Throwable) {
      ""
    }
  }

  /** Session options naming the heads the feedback engine reads, at the model's context. */
  private fun feedbackOptions(model: TajweedModel) = TajweedSessionOptions(
    context = model.defaultContext,
    heads = FEEDBACK_HEADS,
  )

  /** Opens one take from the microphone; chunks and events follow as they come. */
  private suspend fun startTake(): Boolean {
    val active = clientOrNull() ?: return false
    return try {
      val model = active.model()
      val started = model.listen(feedbackOptions(model))
      session = started
      chunksPump = appContext.backgroundCoroutineScope.launch {
        var reported = false
        started.chunks.collect { chunk ->
          // One chunk that cannot cross the bridge must never stop the stream:
          // the take goes on and the learner keeps hearing it.
          try {
            sendEvent("onChunk", chunkPayload(chunk))
          } catch (error: Throwable) {
            if (!reported) {
              reported = true
              sendEvent("onEvent", mapOf("type" to "error", "message" to (error.message ?: "")))
            }
          }
        }
      }
      appContext.backgroundCoroutineScope.launch {
        started.events.collect { event -> sendEvent("onEvent", eventPayload(event)) }
      }.also { eventsPump = it }
      true
    } catch (error: Throwable) {
      sendEvent("onEvent", mapOf("type" to "error", "message" to (error.message ?: "")))
      false
    }
  }

  /**
   * Ends the take and returns the whole take: the settled text and the heads
   * the feedback engine reads. The heads are read once, after the take has
   * ended, as the engine requires.
   */
  private suspend fun finishTake(): String {
    val current = session ?: return ""
    return try {
      val heads = current.finish()
      val encoded = JSONObject()
      for (name in heads.names) {
        val head = heads[name] ?: continue
        encoded.put(name, encodeHead(head))
      }
      val decoded = heads.decoded()
      JSONObject().apply {
        put("text", decoded.text)
        put("settled", decoded.settled)
        put("isFinal", decoded.isFinal)
        put("heads", encoded)
      }.toString()
    } catch (error: Throwable) {
      ""
    } finally {
      session = null
      chunksPump?.cancel()
      chunksPump = null
      eventsPump?.cancel()
      eventsPump = null
    }
  }

  private fun cancelTake(): Boolean {
    chunksPump?.cancel()
    chunksPump = null
    eventsPump?.cancel()
    eventsPump = null
    val current = session
    session = null
    return try {
      current?.cancel()
      true
    } catch (error: Throwable) {
      false
    }
  }

  /**
   * Plays the model's first sample clip through `model.listen(clip)`, with no
   * microphone. This is what proves the whole pipeline on a device with no one
   * reciting; it ends by itself at the end of the clip. Returns the settled
   * text of the clip, plus the heads and calibration of the run for the live
   * engine check.
   */
  private suspend fun playFirstSample(): String {
    val active = clientOrNull() ?: return ""
    return try {
      val model = active.model()
      val clip = model.sampleClips.firstOrNull() ?: return ""
      val started = model.listen(clip, feedbackOptions(model))
      session = started
      var text = ""
      started.chunks.collect { chunk ->
        text = chunk.decoded.text
        sendEvent("onChunk", chunkPayload(chunk))
      }
      val heads = started.finish()
      session = null
      val encoded = JSONObject()
      for (name in heads.names) {
        val head = heads[name] ?: continue
        encoded.put(name, encodeHead(head))
      }
      JSONObject().apply {
        put("text", text)
        put("heads", encoded)
        put("context", model.defaultContext)
        put("calibration", calibrationJson(model))
      }.toString()
    } catch (error: Throwable) {
      ""
    }
  }

  /** What the model's thresholds come with: the calibration text and its identity. */
  private fun calibrationJson(model: TajweedModel): JSONObject? {
    val calibration = model.calibration ?: return null
    return JSONObject().apply {
      put("json", calibration.json)
      put("sha256", calibration.sha256)
      put("format", calibration.format)
      put("modelId", calibration.modelId)
      put("tokensSha256", calibration.tokensSha256)
      put("defaultContext", calibration.defaultContext)
      put("defaultPreset", calibration.defaultPreset)
      put("classes", JSONArray(calibration.classes))
      put("presets", JSONArray(calibration.presets))
      put("contexts", JSONArray(calibration.contexts))
    }
  }

  /** The loaded model's calibration, for the app's feedback engine. */
  private suspend fun calibration(): String {
    val active = clientOrNull() ?: return ""
    return try {
      calibrationJson(active.model())?.toString() ?: ""
    } catch (error: Throwable) {
      ""
    }
  }

  /** The expected units of one ayah, from `model.reference` (fetched if needed). */
  private suspend fun reference(surah: Int, ayah: Int): String {
    val active = clientOrNull() ?: return ""
    return try {
      val reference = active.model().reference ?: return ""
      reference.fetch()
      val units = JSONArray()
      for (unit in reference.units(surah, ayah)) {
        units.put(unit)
      }
      JSONObject().apply { put("units", units) }.toString()
    } catch (error: Throwable) {
      ""
    }
  }

  /** One head over the whole take: its shape, class names and values. */
  private fun encodeHead(head: TajweedHead): JSONObject {
    val values = JSONArray()
    for (value in head.values) {
      values.put(value.toDouble())
    }
    return JSONObject().apply {
      put("name", head.name)
      put("kind", head.kind.name)
      put("frameMs", head.frameMs)
      put("frames", head.frames)
      put("classes", head.classes)
      put("classNames", JSONArray(head.classNames))
      put("values", values)
    }
  }

  private suspend fun diagnose(): String {
    val active = clientOrNull() ?: return ""
    return try {
      active.diagnose().toJson()
    } catch (error: Throwable) {
      ""
    }
  }

  private fun reportRecited(surah: Int, ayahFrom: Int, ayahTo: Int): Boolean {
    val current = session ?: return false
    return try {
      current.reportRecited(surah, ayahFrom, ayahTo)
      true
    } catch (error: Throwable) {
      false
    }
  }

  private fun reportChecks(rule: String, checked: Int, flagged: Int): Boolean {
    val active = clientOrNull() ?: return false
    return try {
      active.analytics.reportChecks(rule, checked, flagged)
      true
    } catch (error: Throwable) {
      false
    }
  }

  private fun chunkPayload(chunk: TajweedChunk): Map<String, Any?> = mapOf(
    "index" to chunk.index,
    "startMs" to chunk.startMs,
    "endMs" to chunk.endMs,
    "firstFrame" to chunk.firstFrame,
    "speech" to chunk.speech,
    "text" to chunk.decoded.text,
    "settled" to chunk.decoded.settled,
    "isFinal" to chunk.decoded.isFinal,
    // The SDK splits what was heard into words itself (every chunk carries the
    // whole take decoded), so the app follows the learner's place in the text
    // from the model's own count instead of guessing it from the tokens.
    "wordCount" to chunk.decoded.words.size,
    "tokens" to tokensJson(chunk),
  )

  private fun tokensJson(chunk: TajweedChunk): String {
    val tokens = JSONArray()
    for (token in chunk.decoded.tokens) {
      tokens.put(
        JSONObject().apply {
          put("id", token.id)
          put("name", token.name)
          put("firstMs", token.firstMs)
          put("lastMs", token.lastMs)
          put("confidence", token.confidence.toDouble())
        },
      )
    }
    return tokens.toString()
  }

  private fun eventPayload(event: TajweedEvent): Map<String, Any?> = when (event) {
    is TajweedEvent.SpeechStarted -> mapOf("type" to "speech_started", "atMs" to event.atMs)
    is TajweedEvent.SpeechEnded -> mapOf(
      "type" to "speech_ended",
      "atMs" to event.atMs,
      "silenceMs" to event.silenceMs,
    )
    is TajweedEvent.Interrupted -> mapOf("type" to "interrupted")
    is TajweedEvent.Resumed -> mapOf("type" to "resumed")
    is TajweedEvent.BackendChanged -> mapOf(
      "type" to "backend_changed",
      "backend" to event.backend.name,
      "fromChunk" to event.fromChunk,
    )
    is TajweedEvent.Ended -> mapOf(
      "type" to "ended",
      "reason" to event.reason.name,
      "error" to (event.error?.code ?: ""),
      "fix" to (event.error?.fix ?: ""),
    )
    else -> mapOf("type" to "unknown")
  }

  override fun definition() = ModuleDefinition {
    Name("QuranlabTajweed")

    Events("onChunk", "onEvent", "onProgress")

    OnDestroy {
      cancelTake()
    }

    AsyncFunction("prefetch") Coroutine { -> prefetch() }
    AsyncFunction("modelInfo") Coroutine { -> modelInfo() }
    AsyncFunction("start") Coroutine { -> startTake() }
    AsyncFunction("finish") Coroutine { -> finishTake() }
    AsyncFunction("playSample") Coroutine { -> playFirstSample() }
    AsyncFunction("diagnose") Coroutine { -> diagnose() }
    AsyncFunction("calibration") Coroutine { -> calibration() }
    AsyncFunction("reference") Coroutine { surah: Int, ayah: Int -> reference(surah, ayah) }

    Function("cancel") { cancelTake() }
    Function("reportRecited") { surah: Int, ayahFrom: Int, ayahTo: Int ->
      reportRecited(surah, ayahFrom, ayahTo)
    }
    Function("reportChecks") { rule: String, checked: Int, flagged: Int ->
      reportChecks(rule, checked, flagged)
    }
  }
}
