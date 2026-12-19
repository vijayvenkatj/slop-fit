#!/bin/sh
# Prints the app's most recent haptics from the emulator's vibrator log, oldest first.
# Each line shows what triggered it and what played, e.g.
#   performHapticFeedback(constant=16) | Prebaked=CLICK   or   Primitive=LOW_TICK(scale=0.4, ...)
# Usage: scripts/haptics.sh [count]   (needs ANDROID_SERIAL set to the fitness_pixel10 device id)
PATH="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools:$PATH"
adb shell dumpsys vibrator_manager | grep "com.fitnesshealth.app" | tail -n "${1:-10}" \
  | sed -E 's/^ *([0-9-]+ [0-9:.]+).*reason: ([^|]*)\| played: ([^|]*).*/\1 | \2| \3/'
