---
name: verify
description: Verify a change to the Fitness × Health app on the fitness_pixel10 emulator in the T3 Device panel, covering types, tests, build, screenshot against the design board, and haptics from the vibrator log. Use after every change and before ticking a requirement ID.
---

# Verify (Fitness × Health)

Run every step that applies to the change. A step that fails means the change is not done.

1. **Types and tests.** `npx tsc --noEmit` and `npx jest --ci`. Both must be clean.
2. **Emulator.** If it isn't open in this thread yet, call `device_list`, then `device_open` on `fitness_pixel10`, as AGENTS.md describes. Keep the returned `agent-device` command. `export ANDROID_SERIAL=<its device id>` for adb.
3. **Build and install.** `npx expo run:android` (dev build). At each milestone, also run `npx expo run:android --variant release`. Then `adb logcat -d '*:E' | grep -i -E 'fitnesshealth|ReactNativeJS'` must show no new errors.
4. **Drive the screen.** Use the `agent-device` command from `device_open` for launching, tapping, typing, swiping and going back. Run its `help` to see the options. Every control has an `accessibilityLabel`; target controls by it.
5. **Screenshot and compare.** Take a screenshot with `agent-device` (or `device_screenshot`) and save it under `.verify/<ID>-<screen>.png`. Compare it with the matching `design/canvas/s-*.dc.html` board: layout, spacing, sizes, copy, colours and states. Boards are 390 pt wide and the emulator is about 411 dp, so compare proportions and values, not pixels. Fix drift before ticking.
6. **Haptics.** Trigger the interaction with `agent-device`, then run `scripts/haptics.sh 5`. The newest line must show the effect the AGENTS.md row expects: `performHapticFeedback(constant=N)` for expo-haptics Android effects, or `Primitive=LOW_TICK(...)`, `QUICK_RISE`, `CLICK` and so on for the composition module. Then check what must *not* fire: scroll the screen and reopen it, and confirm no new line appears. Record the line you saw as the evidence.
7. **Data safety (any DB or backup change).** Run a migration from the previous schema with data in it, then `adb shell pm clear com.fitnesshealth.app`, restore the backup and confirm the counts match.
