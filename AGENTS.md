# AGENTS.md: standing rules for building this app

You are building **Fitness × Health**, a personal app for one person (the owner), targeting their **Google Pixel 10a** (Android). The owner's phone is **never connected**. All building and testing happens on the `fitness_pixel10` Android emulator on this Mac. Keep going until `scripts/done.sh` exits 0.

## How work runs here (pstack)
- This machine runs **pstack** in OpenCode. Load `pstack-poteto-mode`, use the **Autonomous run** playbook, and apply this repo's project playbook `.agents/playbooks/fitness-build.md` on top of it.
- You run as a **T3 Code thread** the owner is watching. If a turn ends before `scripts/done.sh` passes, the owner sends "continue". Start every turn with the **Session pickup** playbook.
- Verify with this repo's `verify` skill (`.opencode/skills/verify/SKILL.md`).
- Decision trail: `decisions.tsv` (show-me-your-work). State for humans: `PROGRESS.md`.

## Read first, every session
1. `design/requirements.md` (v1) `design/v2-coach.md` (v2 weight coach), `design/v3-training.md` (v3 training and rest days) and `design/v4-strength.md` (v4 strength) are the source of truth for behaviour. Requirement IDs (U1, F4, G3, N5, B7, ...) are the units of work.
2. `design/README.md` is the design system: tokens, radii, gauge geometry, dock, safe areas.
3. `design/canvas/s-*.dc.html`, `design/canvas/v2-*.dc.html`, `design/canvas/v3-*.dc.html` and `design/canvas/Dock.dc.html` are the screen specs. `v2-spec.dc.html` holds the coach's rules, Words table (maths term → on-screen words), colour meanings and edge states; read it before any v2 screen. `v3-spec.dc.html` does the same for training and rest days, and `v4-spec.dc.html` for strength. They are HTML with inline styles, rendered by a canvas runtime that isn't in this repo (`<sc-for>` and the like are its loop tags). Read them as source and take exact sizes, spacing, copy and colours from them. Ignore `Main`, `a-*`, `b-*`, `c-*`, `l1-*`, `l2-*` and `l3-*` (exploration rounds), except `l1-log.dc.html`: its number-pad log screen is the one to build, restyled in Gauge as `s-log` shows.
4. `PROGRESS.md` and `decisions.tsv` say what's done, what's next and what's blocked.

Do not edit `design/`, `AGENTS.md` or `scripts/done.sh`. If the spec is wrong or contradicts itself, write it under "Spec questions" in PROGRESS.md, pick the reading closest to `requirements.md`, and carry on.

## PROGRESS.md format
Create it on the first run with one line per requirement ID from `design/requirements.md` and per haptics row H1–H14 below, in build order:
```
- [ ] U1 Entering nutrition per any amount and unit
- [x] U2 Built-in units (evidence: units.test.ts "converts tbsp to g")
```
Sections: `## Next` (the exact next step), the checklist, `## Blocked`, `## Spec questions`. `scripts/done.sh` reads the `- [x] <ID>` lines, so keep that exact shape.

## Stack (fixed)
- Expo (latest stable SDK), TypeScript strict, Expo Router. Android package: `com.fitnesshealth.app` (`scripts/haptics.sh` filters on it).
- `expo-sqlite` for all data. Local only: no backend, no account, no analytics SDKs, no network calls.
- Development build (`expo-dev-client`), not Expo Go, so the local native module works.
- Font: Inter Tight via `@expo-google-fonts/inter-tight`.
- Before adding any dependency, check that Expo or React Native doesn't already cover the need. Keep the dependency list short.
- If the newest Node on this machine breaks Expo tooling, use the Node LTS Expo supports rather than patching around it.

## Personal, not generic
- One user. No sign-up, no onboarding carousel, no marketing copy, no "premium". The first run asks only for what `s-firstrun` shows.
- Defaults: kg, cm, kcal, 24-hour time, week starts Monday, meals Breakfast / Lunch / Snacks / Dinner. Food examples are Indian home food (roti, dal, rice, curd, paneer, chai). Don't seed a food database. The library starts empty apart from an optional "Load sample foods" button in Settings.
- Light theme only, exactly as specified. Ember `#F25C05` means progress: every lit tick (calories, macros, micronutrients, days logged, steps, goal and phase progress, strength gained), steps bars that reached the goal, and the best-ever dot on strength charts. Never buttons, text or trend lines. Black ink is for actions and selections, never for lit ticks.
- Fast and calm: Today opens in under a second, with no spinners for local reads. No confirmation dialogs for undoable actions; show an undo toast instead.

## Haptics (Pixel 10a): deliberate, and verified from the vibrator log
Haptics are part of the design, not decoration. The emulator has a full haptics stack: it supports `CLICK, THUD, SPIN, QUICK_RISE, SLOW_RISE, QUICK_FALL, TICK, LOW_TICK` primitives, and logs every vibration with the app name and the effect that played. `scripts/haptics.sh` prints the app's recent haptics. That log is the evidence for every H-row.

**APIs, in order of preference**
1. `Haptics.performAndroidHapticsAsync(AndroidHaptics.X)` from `expo-haptics`. It uses `View.performHapticFeedback`, needs no VIBRATE permission and respects the system touch-feedback setting. Check the enum values in the installed `node_modules/expo-haptics` types before using one, because the set varies by version.
2. For what (1) can't express, write **one small local Expo module** `modules/haptics-plus` (Kotlin) around `VibrationEffect.startComposition()`. Check `Vibrator.areAllPrimitivesSupported(...)` and fall back to (1). This path bypasses the system touch-feedback setting, so check `Settings.System.HAPTIC_FEEDBACK_ENABLED` yourself and stay silent if it's off.
3. Never use `Vibration.vibrate()` or raw durations.

All calls go through `src/lib/haptics.ts` with one named function per row. Screens never call the APIs directly.

| ID | Moment | Effect |
|---|---|---|
| H1 | Number-pad key | Keyboard tap |
| H2 | Unit pill / segmented control / meal chip change | Segment tick (or Clock tick if absent) |
| H3 | Blocked unit tapped (U9), invalid field on save | Reject |
| H4 | Food logged, weight saved, import finished | Confirm |
| H5 | Toggle on / off | Toggle on / Toggle off |
| H6 | Long-press a log row | Long press |
| H7 | Weight stepper or scrub, per 0.1 kg | Clock tick, throttled to at least 40 ms apart |
| H8 | Swipe-to-delete passes its threshold | Gesture threshold activate, once per gesture |
| H9 | Today gauge animates after a log | Composition: LOW_TICK per lit tick (scale 0.3–0.5), synced to the animation |
| H10 | Day crosses the kcal target for the first time | Composition: QUICK_RISE then CLICK, once per day |
| H11 | Weekly check-in applied (Use) | Confirm |
| H12 | First open on the day a new phase starts | Composition: THUD then CLICK, once |
| H13 | Trend reaches a phase's end weight | Composition: QUICK_RISE then CLICK, once |
| H14 | Steps pass the daily step goal, seen on the first open after | Confirm, once a day |
| H15 | Day swapped between training and rest (and its Undo) | Confirm |

**Never:** on scroll, on screen mount, on passive data refresh, or twice for one action. A Settings switch "Haptics" (on by default) mutes everything. Haptic calls are fire-and-forget and must never block the UI thread or throw. Tick an H-row only after `scripts/haptics.sh` shows the right effect *and* shows nothing extra on scroll and reopen.

## v2 weight coach
- Add a `## v2 coach` section to PROGRESS.md with one `- [ ] <ID>` line per ID in `design/v2-coach.md` (G, E, N, C, M, K) and H11–H14, in the v2 build order. Keep the v1 lines as they are.
- Coach maths lives in `src/lib/coach/` with no React imports: trend EWMA, water-shift weeks, burn estimate and blend, confidence, step split, target engine per mode, goal date. Each gets Jest tests, including the sample numbers on the boards: 2,050 eaten + 590 from a 1.61 kg trend drop over 21 days = 2,640 daily burn; 0.5 kg a week = 550 kcal below burn; PSMF 2.6 g/kg × 66.6 kg lean = 173 g protein, 30 g carbs, 20 g fat = about 990 kcal.
- No guardrails (G7): never add floors, caps, warnings or confirmation dialogs to coach inputs.
- PSMF is opt-in: it appears only when Coach settings › Advanced diets is on (off by default).
- Health Connect: read Steps only. Before adding a library, check what Expo and the installed dependencies cover; a small local Expo module in `modules/` is fine. Release builds request READ_STEPS only. WRITE_STEPS lives only in the debug build, for the N9 seeding screen. The emulator's Android image includes Health Connect.
- Screens use the on-screen words from the Words table on `v2-spec.dc.html`. "E", "TDEE", "EWMA", "deficit" and "confidence" never appear in UI text.

## v3 training and rest days
- Add a `## v3 training days` section to PROGRESS.md with one `- [ ] <ID>` line per ID in `design/v3-training.md` (B1–B10) and H15, in the v3 build order.
- v3 sits on top of the v2 target engine: it splits v2's base target, it never replaces it. Finish v2 first, unless a v2 screen is being built that v3 also changes (Today, Edit phase, check-in); then build it with v3 in mind.
- All of it is pure logic in `src/lib/coach/`, one function `weekTargets(...)` that returns the 7 day targets and macros for a check-in week. Jest tests use the sample numbers: base 2,090 with Mon Tue Thu Fri → 2,300 (carbs 262 g) and 1,810 (carbs 139 g), week 14,630; 3 days → rest 1,930; Maintain 2,640 → 2,900 / 2,290; last week 2,050 → 2,260 / 1,770; Tue 22 Dec swapped to rest → Mon 2,300, Tue 1,810, Wed 1,910, Thu 2,400, Fri 2,400, Sat 1,910, Sun 1,900. Also test refeeds outside the balance, 0 and 7 training days, a swap on the last day, carbs hitting 0, and a carb override.
- Training days are drawn in ink, never ember. Ember stays for lit ticks.
- No limits on the shift (same no-guardrails rule as v2 G7). A swap applies at once with Undo, no confirm dialog.
- Screens use the Words table on `v3-spec.dc.html`. "cycling", "shift", "base" and "balance" never appear in UI text.

## v4 strength
- Add a `## v4 strength` section to PROGRESS.md with one `- [ ] <ID>` line per ID in `design/v4-strength.md` (X1–X14), in the v4 build order. No new haptics rows: v4 uses H2, H3, H4, H5 and H7.
- All rules are pure logic in `src/lib/strength/` with no React imports: file parsing, kinds, scores, best of 90 days, groups, headline, strength line, new bests, training load, the sentence. Jest tests use the "Test numbers" in `design/v4-strength.md`.
- `.verify/v4/` holds the owner's real `workout_data.csv`, a reference implementation `ref.py` and its output `data.json`. Compare your results with `data.json`, and if they differ, find out which side breaks the written rules. **This repository has a GitHub remote: never commit the CSV, rows from it, or workout notes.** Tests on it skip when it is absent. Commit a small made-up fixture that covers every rule: all four set types and kinds, blank fields, quotes, commas, line breaks, emoji, bad dates, more than 12 reps, ties, a long break.
- To import on the emulator, push the CSV with `adb push` to `/sdcard/Download/` and pick it through the app's own file picker.
- Strength is separate: the Body side of Progress keeps its code, queries and speed. Strength loads only when it is opened.
- Total kg lifted never appears as progress, and training volume is never judged.

## Engineering rules
- Pure logic lives in `src/lib/` with no React imports: unit conversion (U1–U9), nutrient maths, CSV parse and export, recipe totals, weight trend, analytics aggregates, backup serialisation. **Each has Jest tests** (`jest-expo`). Unit conversion and CSV import are where bugs cost real data, so test them hard: every row in the requirements' CSV example, kJ↔kcal, IU→µg, density, blocked units, case-insensitive upsert, and the skipped-rows report.
- DB: plain SQL migrations in `src/db/migrations`, versioned with `PRAGMA user_version`. Nutrients are stored per 100 g. Each log row stores a nutrient snapshot (L2). Weights are keyed by date (W1). Never lose data on migration.
- Tokens live in one `src/theme.ts` built from `design/README.md`. No hard-coded colours anywhere else.
- Android edge-to-edge: use `react-native-safe-area-context` insets exactly as the safe-area rules say. Handle the Android back gesture on every screen and sheet.
- Accessibility: every control has an `accessibilityLabel`, touch targets are at least 48 dp, and text scales without clipping up to 1.3×.
- Gitignore `.verify/`, `android/`, `ios/` and `decisions.tsv` unless a reviewer needs it.

## Emulator (shown in the owner's T3 Device panel)
- Open it with T3's device tools, so the owner can watch. Load them with ToolSearch `select:mcp__t3-code__device_list,mcp__t3-code__device_open,mcp__t3-code__device_screenshot`. Then call `device_list`, and `device_open` on the device named **`fitness_pixel10`** (Mac mini host, Android).
- `device_open` returns an `agent-device` command bound to that emulator. Use it for **every** app launch, tap, text entry, swipe, back press, screenshot and recording. Use `device_screenshot` to look at the screen.
- Use `adb` only for what agent-device can't do: builds and installs (`npx expo run:android`), `logcat`, `pm clear`, and the vibrator log (`scripts/haptics.sh`). Always `export ANDROID_SERIAL=<the fitness_pixel10 device id from device_list>` first.
- Another project's emulator (`paperledger_api36`) is running on this machine. Never open, stop, wipe or reconfigure it.
- If the device tools fail, quote the error, retry once as it advises, and then tell the owner. Never fall back to driving the screen with `adb input`.

## Build order
v1 (done): units + F1 → L1 + D1 → F3 search → F4/F5 CSV → R1–R4 → T1–T2 → W1–W3 → A1–A4 → S1–S4 → H1–H10 haptics pass → polish pass.

v2 weight coach: K1 (ember ticks on existing v1 screens) → migration + G1 Coach settings → E1–E7 and the target engine as pure `src/lib/coach/` modules with tests → G11 Set a goal, G2–G10 plan and phase screens (PSMF only behind Advanced diets) → N1–N9 steps → C1–C4 check-in → M1–M8 Progress and Daily burn → K2–K3 words and edge states → H11–H14 → bug sweep.

v3 training and rest days: migration (profile columns, `day_types`, phase `cycling`) → `weekTargets` in `src/lib/coach/` with tests (B2–B5, B7 maths) → B1 Training days screen → B8 Today pill, line and strip → B7 day options swap + Undo + H15 → B9 This week → B6 Edit phase switch → B10 check-in split → backup round-trip of `day_types` → bug sweep with a swapped day.

v4 strength: migration (three tables) → parser, scores and comparisons in `src/lib/strength/` with tests (X4, X5) → X1–X3 import screens → X6 switch and X7 Strength → X8 Lift detail → X9 All lifts → X11 Training load → X10 Strength and weight → X12 edge states → X14 lb, large text, backup → X13 speed on the release build → bug sweep: import, pin another lift, change a muscle, import again, back up, `pm clear`, restore, import, and check every number against `data.json`. `data.json` assumes a body weight of 82.6 kg, so log 82.6 on the emulator before the import you compare; otherwise the `added` lifts (weighted pull-ups) won't match.

Every 3 milestones, run a **bug sweep**: a complete real day on the emulator. First run → import a 20-row CSV → build a recipe → log 4 meals in mixed units → log weight → check Progress → back up → `pm clear` → restore → confirm everything matches. Fix whatever breaks before moving on.

## Git
Commit to `main` after each verified unit, with the IDs in the message: `feat(L1,D1): log food and today gauge`. Never push (a hook blocks it), never rewrite history, never commit secrets.

## Definition of Done
`scripts/done.sh` exits 0. That means every requirement ID (v1, v2, v3 and v4) and H1–H15 is ticked with evidence, and `tsc`, `jest` and the release build are clean. Then write a short summary at the top of PROGRESS.md: what was built, known gaps, spec questions. Then stop.
