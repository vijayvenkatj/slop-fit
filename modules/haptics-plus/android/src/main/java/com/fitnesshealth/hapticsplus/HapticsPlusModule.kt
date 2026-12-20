package com.fitnesshealth.hapticsplus

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HapticsPlusModule : Module() {
  private val vibrator: Vibrator?
    get() = try {
      val context = appContext.reactContext
      if (context == null) null
      else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
      } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
      }
    } catch (e: Exception) {
      null
    }

  private fun feedbackEnabled(): Boolean {
    return try {
      val context = appContext.reactContext ?: return true
      Settings.System.getInt(
        context.contentResolver,
        Settings.System.HAPTIC_FEEDBACK_ENABLED,
        1
      ) != 0
    } catch (e: Exception) {
      true
    }
  }

  override fun definition() = ModuleDefinition {
    Name("HapticsPlus")

    Function("isSystemFeedbackEnabled") {
      feedbackEnabled()
    }

    Function("isSupported") { kind: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        false
      } else {
        val v = vibrator
        if (v == null || !v.hasVibrator()) {
          false
        } else {
          when (kind) {
            "gauge" -> v.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_LOW_TICK)
            "crossed" -> v.areAllPrimitivesSupported(
              VibrationEffect.Composition.PRIMITIVE_QUICK_RISE,
              VibrationEffect.Composition.PRIMITIVE_CLICK
            )
            "newPhase" -> v.areAllPrimitivesSupported(
              VibrationEffect.Composition.PRIMITIVE_THUD,
              VibrationEffect.Composition.PRIMITIVE_CLICK
            )
            else -> false
          }
        }
      }
    }

    Function("playGaugeTicks") { ticks: Int ->
      if (!feedbackEnabled()) {
        true
      } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        false
      } else {
        val v = vibrator
        val primitive = VibrationEffect.Composition.PRIMITIVE_LOW_TICK
        if (v == null || !v.hasVibrator() || !v.areAllPrimitivesSupported(primitive)) {
          false
        } else {
          // Each primitive lasts ~100 ms, so a full 29-tick gauge would buzz for
          // over 3 seconds and cancel the confirm click. Play a crisp burst of
          // at most 8 ticks ramped 0.3 -> 0.5 to match the gauge animation.
          val count = ticks.coerceIn(0, 8)
          if (count == 0) {
            true
          } else {
            val comp = VibrationEffect.startComposition()
            val span = (count - 1).coerceAtLeast(1).toFloat()
            for (i in 0 until count) {
              val scale = 0.3f + 0.2f * (i.toFloat() / span)
              // Delay is a pause after the previous primitive, so keep it constant.
              val pause = if (i == 0) 0 else 12
              comp.addPrimitive(primitive, scale, pause)
            }
            v.vibrate(comp.compose())
            true
          }
        }
      }
    }

    Function("playTargetCrossed") {
      if (!feedbackEnabled()) {
        true
      } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        false
      } else {
        val v = vibrator
        val rise = VibrationEffect.Composition.PRIMITIVE_QUICK_RISE
        val click = VibrationEffect.Composition.PRIMITIVE_CLICK
        if (v == null || !v.hasVibrator() || !v.areAllPrimitivesSupported(rise, click)) {
          false
        } else {
          val comp = VibrationEffect.startComposition()
          comp.addPrimitive(rise, 0.6f, 0)
          comp.addPrimitive(click, 0.5f, 80)
          v.vibrate(comp.compose())
          true
        }
      }
    }

    Function("playNewPhase") {
      if (!feedbackEnabled()) {
        true
      } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        false
      } else {
        val v = vibrator
        val thud = VibrationEffect.Composition.PRIMITIVE_THUD
        val click = VibrationEffect.Composition.PRIMITIVE_CLICK
        if (v == null || !v.hasVibrator() || !v.areAllPrimitivesSupported(thud, click)) {
          false
        } else {
          val comp = VibrationEffect.startComposition()
          comp.addPrimitive(thud, 0.6f, 0)
          comp.addPrimitive(click, 0.5f, 80)
          v.vibrate(comp.compose())
          true
        }
      }
    }
  }
}
