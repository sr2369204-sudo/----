package expo.modules.adhanalarm

import android.app.Activity
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController

/** Hides the Android navigation bar; a swipe from the edge shows it briefly and it hides again. */
object Immersive {
  @Suppress("DEPRECATION")
  fun apply(activity: Activity, enable: Boolean) {
    val window = activity.window
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val controller = window.insetsController ?: return
      if (enable) {
        controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsets.Type.navigationBars())
      } else {
        controller.show(WindowInsets.Type.navigationBars())
      }
    } else {
      val decor = window.decorView
      val flags = View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
      decor.systemUiVisibility = if (enable) {
        decor.systemUiVisibility or flags
      } else {
        decor.systemUiVisibility and flags.inv()
      }
    }
  }
}
