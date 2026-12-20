package com.fitnesshealth.healthconnectplus

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.widget.TextView

/** Shown when the Health Connect permission screen links to the privacy rationale. */
class HealthRationaleActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val view = TextView(this).apply {
      text = "SlopFit reads only your daily steps from Health Connect to split your daily burn and adjust step targets. All data stays on this phone."
      textSize = 18f
      setTextColor(Color.parseColor("#111111"))
      setBackgroundColor(Color.parseColor("#F2F2F0"))
      setPadding(64, 120, 64, 64)
    }
    setContentView(view)
  }
}
