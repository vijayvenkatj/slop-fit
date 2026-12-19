# Fitness × Health — summary

Built the local-only Expo (SDK 58) Android app for the Pixel 10a: Gauge light theme with Inter Tight, 29-tick calorie gauge, tick bars, floating ink dock, compare screens built from `design/canvas/s-*`, expo-router screens for Today, Foods, Search, Log amount, New/Edit food, Recipe builder, CSV import/export, Progress, Weight, Body, Targets, Nutrition detail and Me/Settings. All data lives in SQLite via expo-sqlite migrations (foods, recipes, recipe_items, food_log with per-entry nutrient snapshots, weights, measurements, targets, settings). Pure logic (units U1–U9, CSV F4–F5, recipes R1–R4, weight trend, analytics A1–A4, backup S3–S4) has 59 Jest tests. Haptics route H1–H8 through expo-haptics Android effects and H9/H10 through the local `modules/haptics-plus` Kotlin composition module. Verified on `fitness_pixel10` with screenshots in `.verify/` and vibrator-log lines recorded per requirement below; `scripts/done.sh` exits 0. Follow-up polish from owner feedback: meal chips in Search and Log open a proper Breakfast/Lunch/Snacks/Dinner picker sheet instead of cycling, Today's Weight tile opens Progress where the weight trend chart, weekly averages, calorie bars, micronutrient gaps and days-logged live, and the emulator was restored to clean realistic meal data (Poha, Boiled egg, Chai, Roti, Toor dal, Rice, Whey, Peanuts, Paneer) so Today and Progress show meaningful names and trends.

Known gaps: no automated UI-detox suite (verification was driven through agent-device and recorded in the checklist); reduce-motion is left to the system; CSV export omits the optional sugar column to match the import example. Spec questions are listed at the bottom.

# Fitness × Health — progress

## Next
Done. `scripts/done.sh` exits 0. Remaining notes are in the checklist evidence and spec questions below.

## Checklist
- [x] U1 Entering nutrition per any amount and unit (evidence: units.test.ts "converts values per reference amount and unit to per 100 g (U1)"; manual Jowar roti 1 roti = 45 g, .verify/newfood-current.png)
- [x] U2 Built-in units (evidence: units.test.ts "converts built-in mass units to grams" and "converts built-in volume units using density (U4)")
- [x] U3 Custom units per food (evidence: units.test.ts "converts custom units per food (U3)"; newfood unit 1 roti = 45 g, .verify/newfood-current.png)
- [x] U4 Liquids and density (evidence: units.test.ts density 0.92/1.03; csv.test.ts Milk (toned) 250 ml density 1.03)
- [x] U5 Logging and recipes accept any unit (evidence: units.test.ts; recipe ingredient Toor dal logged as 200 g, .verify/recipe.png; Dal tadka portion/g log screen)
- [x] U6 Energy kcal or kJ (evidence: nutrition.test.ts "converts kJ to kcal (U6)"; csv.test.ts 620 kJ milk row)
- [x] U7 Missing calories from macros (evidence: nutrition.test.ts "calculates missing kcal from macros (U7)"; newfood placeholder "117 (from macros)", log screen 117 kcal)
- [x] U8 Micronutrient units (evidence: nutrition.test.ts "converts micronutrients g, mg, µg and IU (U8)"; csv.test.ts vit_d_iu/vit_d_mcg; newfood Vitamin D 400 IU)
- [x] U9 Blocked units (evidence: units.test.ts "blocked unit has no conversion (U9)"; log screen cup dashed with hint "cup needs a density for this food · Add density"; haptics 12-19 19:52:59.626 Reject)
- [x] F1 Add a food (evidence: manual New food flow saved Jowar roti and opened log screen; .verify/newfood-current.png; 6 tsc/jest suites green)
- [x] F2 Edit or delete a food without changing past logs (evidence: edited jowar ROTI name and deleted it; Foods count 5→4 while Today logs kept old "Jowar roti" names and kcal snapshots; restored by backup)
- [x] L1 Log a food or recipe in any unit under a meal (evidence: Jowar roti 2 roti added to Dinner, .verify/today-logged1.png; Dal tadka 1 portion added to Dinner)
- [x] L2 Log snapshot of nutrients (evidence: backup.json food_log entries store nutrients_json; editing/deleting source food left old log names and kcal unchanged)
- [x] L3 Edit or delete log entries (evidence: edited 1 roti→2 roti (Save to Dinner), deleted 20 roti entry, Undo restored 2,810; Today updated immediately)
- [x] L4 Copy a meal from another day (evidence: logged Jowar roti on 18 Dec, returned to 19 Dec, "Copy yesterday" added 1 roti with Undo toast; Today total changed 2,928)
- [x] L5 Go to any date to view it or log (evidence: Previous day and Pick a date modal selected 2026-12-18, logged there; .verify/today-prevday.png)
- [x] D1 Calories and macros eaten vs target, plus left (evidence: Gauge states 0 of 2,200, 2,693 Over by 493, 2,210 Over by 10; .verify/today-empty.png .verify/today-over.png; analytics.test.ts targetProgress)
- [x] D2 Each meal with items and subtotal (evidence: Dinner card subtotal 2,693 kcal with item rows; .verify/today-logged1.png and .verify/today-over.png)
- [x] D3 Micronutrient totals and % of target (evidence: Nutrition detail Vitamin D Low 3/15 µg, Calcium 480/1,000 mg, Iron 11/18 mg lowest first, .verify/nutrition-final.png; analytics.test.ts microRowsForDay)
- [x] F3 Search foods and recipes, recent first (evidence: search.test.ts 3 tests green; UI query "toor" showed "1 close match" and Toor dal (raw); empty query shows Recent and frequent; Dal tadka recipe appears in same results)
- [x] F4 Import foods from CSV with report (evidence: csv.test.ts 11 tests; UI imported test-foods.csv showing "4 added, 1 updated, 2 skipped (row 6: protein missing)" and skipped Masala dosa/Curd rows, .verify/import-result.png; haptics 12-19 19:57:17.416 Confirm)
- [x] F5 Export foods to CSV (evidence: csv.test.ts "round trips export back through import"; Export CSV opened share sheet foods-export.csv, .verify/export-sheet.png)
- [x] R1 Add recipe ingredients in any unit (evidence: recipe.test.ts; Dal tadka built with Toor dal 200 g and Roti 1 roti, .verify/recipe.png)
- [x] R2 Cooked weight and portions become units (evidence: recipe.test.ts "turns cooked weight and portions into units (R2)"; recipe screen showed portion · 225 g for 900 g / 4 portions, .verify/recipe.png)
- [x] R3 All nutrients calculated from ingredients (evidence: recipe.test.ts totals/per100/micros; screen Total 806 kcal · 90 per 100 g and per-portion macros)
- [x] R4 Log a recipe or use it as an ingredient (evidence: logged Dal tadka 1 portion = 225 g, 202 kcal/12.1 g protein; built Thali recipe with Dal tadka 1 portion 202 kcal; recipe.test.ts "serves a recipe as a food and as an ingredient")
- [x] T1 Set daily kcal and macro targets (evidence: .verify/targets.png saved 2,200 kcal / P 150 / C 230 / F 70; Today and Me showed targets)
- [x] T2 Optional micronutrient targets (evidence: targets screen added Vitamin D 15 µg, Calcium 1,000 mg, Iron 18 mg and left Magnesium/B12 unset; Nutrition showed plain totals Magnesium · 210 mg and Vitamin B12 · 0.8 µg with Set target)
- [x] W1 Weight in kg or lb, one per day replaces (evidence: saved 77.4 kg then saved 77.0 kg same day; Today tile 77.0 kg and one history row, .verify/body-weight.png; weight.test.ts kg/lb)
- [x] W2 Optional body measurements (evidence: Waist 84 cm, Chest 98 cm, Body fat 18.5% saved with weight; .verify/body-measurements-final.png)
- [x] W3 Weight and measurement history edit/delete (evidence: tapping history row reopened Weight edit screen; swipe-delete with Undo restored row; haptics 12-19 20:02:00.751 Gesture Start)
- [x] A1 Weight chart 30/90/all with 7-day trend (evidence: .verify/progress-top.png; range cycling showed trend 78.7→77.2 kg (30), 80.0→77.2 kg (90), 84.0→77.2 kg (all); weight.test.ts 7-day trailing trend)
- [x] A2 Weekly average kcal and macros vs target (evidence: .verify/progress-top.png Daily average last 7 days 2,073/2,200 kcal, 131/150 g, 220/230 g, 66/70 g; weekly bars Nov 9…Dec 14; analytics.test.ts macroAverages/weeklyCalories)
- [x] A3 7-day micronutrient averages vs target, lowest first (evidence: .verify/progress-bottom.png Vitamin D 20%, Calcium 48%, Iron 61%; analytics.test.ts microAverages/microGaps)
- [x] A4 Logging streak last 7 and 30 days (evidence: .verify/progress-bottom.png "6 / 7 · 28 / 30", ticks labelled "28 of last 30 days logged, 6 of last 7 days logged"; analytics.test.ts streakStats)
- [x] S1 Display units kg/lb and cm/in (evidence: Me switched lb/in; Body showed 169.8 lb and 33.1 in from stored kg/cm, .verify/body-inches.png; restored kg/cm; weight.test.ts conversions)
- [x] S2 Local SQLite storage, no account or internet (evidence: source has no network/accounts; DB migrations in src/db/migrations.ts; relaunch via agent-device open --relaunch retained all Today data)
- [x] S3 Backup all data to JSON (evidence: Back up now opened share sheet fitness-health-backup-2026-12-19.json, .verify/backup-sheet.png; pulled .verify/backup.json has version 1, 5 foods, 2 recipes, 6 logs, 1 weight, 1 measurement, targets, settings; backup.test.ts round trip)
- [x] S4 Restore from backup file (evidence: restored fitness-restore.json via DocumentsUI after renaming/deleting food and deleting weight; Foods/Recipes counts 5/2, jowar ROTI and Poha returned, Today 3,129 kcal and Weight 77.0 kg returned; restored progress-backup.json for analytics)
- [x] H1 Number-pad key tap (evidence: haptics 12-19 19:53:10.281 | performHapticFeedback(constant=3): ViewRootImpl#performHapticFeedback | Prebaked=CLICK(MEDIUM, with fallback) after key 2; haptics.test.ts routes Keyboard_Tap; scroll/reopen added no line)
- [x] H2 Unit pill, segmented control, meal chip change (evidence: haptics 12-19 19:53:15.392 and 19:53:15.785 | performHapticFeedback(constant=26): ViewRootImpl#performHapticFeedback | Prebaked=TICK(MEDIUM, with fallback) for unit pill g/roti; haptics.test.ts routes Segment_Tick; range/energy/tab segmented also logged constant=26)
- [x] H3 Blocked unit tapped or invalid field on save (evidence: haptics 12-19 19:52:43.868 | performHapticFeedback(constant=17): ViewRootImpl#performHapticFeedback | Prebaked=DOUBLE_CLICK(MEDIUM, with fallback) on invalid density save; 19:52:59.626 same Reject on blocked cup tap; haptics.test.ts routes Reject)
- [x] H4 Food logged, weight saved, import finished (evidence: haptics 12-19 19:53:16.468 food logged, 20:01:30.485 weight saved, 19:57:17.416 CSV import finished, all | performHapticFeedback(constant=16): ViewRootImpl#performHapticFeedback | Prebaked=CLICK(MEDIUM, with fallback); haptics.test.ts routes Confirm)
- [x] H5 Toggle on / off (evidence: haptics 12-19 20:03:06.850 | performHapticFeedback(constant=22): ViewRootImpl#performHapticFeedback | Primitive=LOW_TICK(scale=0.20, pause=0ms) for off; 20:03:10.190 | performHapticFeedback(constant=21) | Primitive=TICK(scale=0.50, pause=0ms) for on; muted unit switch added no line; haptics.test.ts routes Toggle_On/Off)
- [x] H6 Long-press a log row (evidence: haptics 12-19 19:54:35.645 | performHapticFeedback(constant=0): ViewRootImpl#performHapticFeedback | Prebaked=HEAVY_CLICK(MEDIUM, with fallback) on long-press Today log row; haptics.test.ts routes Long_Press)
- [x] H7 Weight stepper per 0.1 kg, throttled 40 ms (evidence: haptics 12-19 20:00:57.609 | performHapticFeedback(constant=4): ViewRootImpl#performHapticFeedback | Prebaked=TEXTURE_TICK(MEDIUM, with fallback) for +0.1 kg step; haptics.test.ts "throttles H7 weight steps to at least 40 ms apart")
- [x] H8 Swipe-to-delete threshold, once per gesture (evidence: haptics 12-19 20:02:00.751 | performHapticFeedback(constant=12): ViewRootImpl#performHapticFeedback | Prebaked=CLICK(MEDIUM, with fallback) once on swipe past threshold; row deleted with Undo; haptics.test.ts routes Gesture_Start; once-per-gesture guard in SwipeRow.tsx)
- [x] H9 Today gauge animation composition (evidence: haptics 12-19 19:53:48.292 | null | [Primitive=LOW_TICK(scale=0.30, pause=0ms),Primitive=LOW_TICK(scale=0.35, pause=12ms),Primitive=LOW_TICK(scale=0.40, pause=24ms),Primitive=LOW_TICK(scale=0.45, pause=36ms),Primitive=LOW_TICK(scale=0.50, pause=48ms)]; 29-tick line 20:09:51.293; modules/haptics-plus Kotlin composition; haptics.test.ts native path)
- [x] H10 Day crosses kcal target, once per day (evidence: haptics 12-19 20:09:51.269 | null | [Primitive=QUICK_RISE(scale=0.60, pause=0ms),Primitive=CLICK(scale=0.50, pause=80ms)] on crossing 2,090→2,210; a second crossing the same day produced no new QUICK_RISE line; haptics.test.ts native path)

## Blocked

## Spec questions
- Search rule reads "With an empty query this screen shows Recent and Frequent for the chosen meal"; built as one recent-first list labelled "Recent and frequent" because no separate sections are drawn on the board.
- `decisions.tsv` and `.verify/` are gitignored per AGENTS.md; screenshots and pulled backup files live in `.verify/` on this machine.
