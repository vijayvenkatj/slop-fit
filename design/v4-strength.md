# v4: Strength

Source of truth for v4 behaviour. Boards: `canvas/v4-*.dc.html` (canvas page "v4 strength · Gauge"). Muscle map: `v4-muscles.json`.

## Summary

You open a CSV of your workouts. SlopFit shows how strong you are now, how that changed over a year and since you started, and what your body weight did meanwhile. It is a separate side of the Progress tab, behind a **Body | Strength** switch.

The owner trains with low volume and high intensity. So strength per lift is the measure, and **total kg lifted is never shown as progress**.

Defaults:
- Main lifts: `Bench Press (Barbell)`, `Squat (Barbell)`, `Bent Over Row (Barbell)`, `Pull Up (Weighted)`.
- Everything stays on the phone. No network, no new libraries.
- The 2023 barbell weights are real (a smaller bar). Never correct or hide them.

## The file

A CSV export with a header row. Match columns by name, in any order; ignore unknown columns.

`title, start_time, end_time, description, exercise_title, superset_id, exercise_notes, set_index, set_type, weight_kg, reps, distance_km, duration_seconds, rpe`

- **Required:** `start_time`, `exercise_title`, `set_type`, `weight_kg`, `reps`. Any missing → the wrong-file screen names them, and nothing changes.
- Rows come newest first. A workout is one `start_time`; an exercise in it is one `exercise_title`.
- Dates look like `23 Dec 2026, 16:17`. Parse them by hand (English month names, local time, no time zone). Don't use `Date.parse`: engines disagree on this format. Store as `2026-12-23T16:17`.
- `weight_kg`, `reps`, `distance_km`, `duration_seconds` and `rpe` are often blank. Blank is null, not 0. A weight of 0 or null means no weight.
- `set_type` is `normal`, `failure`, `warmup` or `dropset`. Unknown types count as `normal`.
- Fields can hold commas, doubled quotes, line breaks and emoji. Notes also contain the two characters `\n`: show those as a line break.
- Skip a row only if its date or exercise can't be read, or a number field holds text. Count it and list it with its row number and reason, as the food import does.
- Reuse the CSV reader in `src/lib/csv.ts` (export it) rather than writing a second one.

## Rules

**Working sets** are all sets except `warmup`. Drop sets count as sets of their own. `Warm Up` and `Stretching` (the "Not counted" group in `v4-muscles.json`) are stored but left out of every number, list and count.

**Hard sets** are working sets with type `failure` or RPE 9 or more.

**Kind of lift**, decided once per exercise at import, from its working sets:
1. `added` if the name contains "(Weighted)" and one of "Pull Up", "Chin Up", "Dip".
2. `weight` if at least half the sets have both weight and reps.
3. `reps` if at least half have reps.
4. `time` otherwise.

**Score of a set** (r = reps, capped at 12):

```
weight:  r = 1 → kg            else kg × (1 + r / 30)
added:   r = 1 → added kg      else (body + added) × (1 + r / 30) − body
reps:    reps (not capped)
time:    seconds
```

- Sets above 12 reps count as 12, so light high-rep sets never inflate the estimate.
- `body` is the latest weigh-in at import time, or 75 kg if there is none. Save it on the `added` rows so the screen can name it. A blank added weight counts as 0.
- A set with no usable weight on a `weight` lift has no score, but still counts as a working set.

**Best of 90 days** at day t = the highest score with a date after t − 90 days, up to and including t. On a tie the most recent set wins.

**Now** is the date of the latest workout in the file, not today. **A year ago** is now − 365 days.

**Change** = now's best ÷ the best of 90 days a year ago − 1.

| Group | Rule |
|---|---|
| Up | change above +2.5% |
| Level | from −2.5% to +2.5% |
| Down | change below −2.5% |
| New | done in the last 90 days, nothing in the 90 days a year ago |
| Stopped | nothing in the last 90 days |

**Headline** = the median change of the main lifts of kind `weight` that have both numbers. Two lifts → their average; one → that one. `added`, `reps` and `time` lifts never enter it.

**Strength line** for a range: for each day, the median over those lifts of (best of 90 days on that day ÷ best of 90 days on the range's first day) − 1. For "All" it starts on the first day every headline lift has a value. Lines are steps: store and draw only the days where the value changes. If a lift has no best on some day (a long break), leave a gap.

**First 90 days** (Then and now) = the highest score in the 90 days starting on the day of the lift's first workout.

**Best ever** = the highest score of all time. The orange dot shows only while now's best equals it.

**New bests** = lifts with 5 or more workouts whose best ever was first reached in the last 90 days, beating an earlier result. Order: date (newest first), then main lifts, then most workouts.

**Heaviest for reps** at n = the most weight in any working set with at least n reps. Tiles: 1, 3, 5, 8, 10, 12; for `added` lifts 1, 3, 4, 5, 6, 8. Leave out tiles with no set. `reps` and `time` lifts don't show this card.

**Training load**
- Weeks start on Monday. The average is over the last 12 full weeks before the week of "now"; that week is drawn last as "This week" (its Monday's date if it isn't the current week).
- By muscle is sets a week over the last 4 full weeks. Each set counts once, for the lift's main muscle.
- Weeks trained = full weeks with at least one working set, out of the last 52.
- Never compare volume with a recommended range, and never call it low.

**Rounding on screen:** kg to the nearest 0.5, drop a trailing .0; logged weights exactly as logged; percentages to whole numbers, from unrounded values; use a real minus sign.

**The sentence on Strength and weight** covers the days in the chosen range that have both a strength line and weigh-ins. Weight (trend, from v2) moves at 1%, strength at 2.5%.

| | Stronger | Level | Weaker |
|---|---|---|---|
| Lighter | Lighter and stronger | Lighter, just as strong | Lighter, a bit weaker |
| Same weight | Same weight, stronger | Holding steady | Same weight, a bit weaker |
| Heavier | Heavier and stronger | Heavier, just as strong | Heavier, a bit weaker |

The strength part comes from the line the chart draws: (1 + line on the last shared day) ÷ (1 + line on the first shared day) − 1, with the line still measured from the range's first day. Don't restart the line at the first shared day: on the real file that gives +2.6% ("stronger") under a flat line, while this rule gives 0% ("just as strong"). The second line uses each lift's own best of 90 days on those two days, and names each headline lift: "Bench up 3%, row up 8%, squat level."

## Test numbers

From the owner's real file, with body = 82.6 kg. That is a sample weight, so tests pass `body` in explicitly; on a device with another weigh-in the `added` lifts will differ, and nothing else will. The file, a reference implementation of these rules (`ref.py`) and its full output (`data.json`) are in `.verify/v4/`, which is not in Git. **Never commit the CSV or its rows.** Tests against it skip when the file is absent; a small made-up fixture in the repo covers every rule.

717 workouts, 8,548 rows, 141 exercises (139 counted), 2023-05-14 to 2026-12-23, 0 skipped.

| Main lift | Workouts | Best set now | Score | Best set a year ago | Score | Change | First 90 days |
|---|---|---|---|---|---|---|---|
| Bench Press (Barbell) | 211 | 70 × 9 (2026-11-30) | 91.0 | 62 × 8 (2025-12-05) | 78.5 | +15.9% | 21.0 |
| Squat (Barbell) | 121 | 100 × 12 (2026-10-01) | 140.0 | 92 × 8 (2025-12-09) | 116.5 | +20.1% | 63.3 |
| Bent Over Row (Barbell) | 171 | 70 × 11 (2026-12-16) | 95.7 | 62 × 5 (2025-12-22) | 72.3 | +32.3% | 50.4 |
| Pull Up (Weighted) | 122 | +20 × 6 (2026-12-16) | 40.5 | +7.5 × 8 (2025-11-25) | 31.5 | +28.5% | 28.4 |

| Other lift | Kind | Now | Year ago | Group |
|---|---|---|---|---|
| Lat Pulldown (Cable) | weight | 88.0 | 72.8 | up |
| Leg Extension (Machine) | weight | 107.8 | 117.6 | down |
| Pull Up | reps | 12 | 10 | up |
| Push Up | reps | 15 | 15 | level |
| Lying Leg Curl (Machine) | weight | 64.8 | 88.7 | down |
| Incline Bench Press (Barbell) | weight | 70.0 | – | new |
| Overhead Press (Barbell) | weight | – | 53.3 | stopped |

- Headline 20.1% → "20%". Groups: Up 17, Level 2, Down 6, New 25, Stopped 89.
- "All" line starts 2023-11-30 and ends at +187%. From 26 Oct 2026 the strength line is level (0%), while bench is +2.6%, row +7.9%, squat 0%.
- New bests: 22 lifts.
- Last 12 full weeks, all/hard sets: 19/16, 45/39, 36/34, 24/22, 26/24, 27/22, 22/20, 43/35, 44/37, 39/36, 9/9, 30/28. Average 30.3; 88% hard. This week 3/0. Last 52 weeks 36.5 a week, 51 of 52 trained.
- By muscle: Chest 5.8, Back 7.8, Shoulders 5.5, Biceps 2.2, Triceps 1.8, Forearms 0.2, Quads 1.5, Hamstrings 1.0, Hips 1.0, Calves 0.0, Abs 3.8.

## Screens

Gauge system. Trend lines and hard-set bars are ink. Ember marks progress only: lit ticks, and the best-ever dot (new in v4). Up and down are words or signs in ink, never ember, green or red text.

| Screen | Board | Reached from | Notes |
|---|---|---|---|
| Progress (changed) | `v4-strength` top | Dock | `Segmented` (height 48) under the title: Body, Strength. Body is today's Progress screen, unchanged. The title button is Log weight on Body, Import CSV on Strength. Remembers the last side |
| Strength | `v4-strength` | Progress | Headline card → Strength and weight. Main lifts → Lift detail. New bests, 3 rows. All lifts card. Training load row. Last line: how fresh the file is |
| Strength, empty | `v4-empty` | Progress | One button. No Import CSV button in the title row |
| Lift detail | `v4-lift`, `v4-pullup` | Any lift | Pin button adds or removes a main lift. Tapping the "Barbell · Chest" line opens `OptionSheet` "Main muscle" (the 11 muscles and Don't count). Drag on the chart: hairline and an ink pill "30 Nov · 70 kg × 9 · 91 kg". Workout notes go under the sets in grey (the boards leave notes out). "All workouts" is a plain list of the same rows |
| Strength and weight | `v4-transform` | Headline card | One SVG, two charts, one time axis. Never a second y-axis on one chart. Shaded part = days with both |
| Training load | `v4-load` | Strength | A muscle opens All lifts filtered to it |
| All lifts | `v4-lifts` | Strength, Training load | `FlatList`. Search by name. Chips All, Up, Level, Down, New, Stopped. Main lifts on top, then most workouts first. The All lifts card on Strength opens it unfiltered |
| Import | `v4-import` | Import CSV | Opens the file picker first, then this screen. New = workouts whose `start_time` isn't saved yet; the list shows up to 4 |
| Import, fewer workouts | `v4-importfewer` | Import | When the file has fewer workouts than are saved |
| Import, wrong file | `v4-importerror` | Import | Missing columns by name |

- **Names:** text in trailing brackets moves to the second line: `Bench Press (Barbell)` → "Bench Press" / "Barbell".
- **While reading or saving:** the Import button becomes an ember tick bar (44 ticks) with "Reading 4,120 of 8,548 sets". Back stops it and saves nothing.
- **Haptics:** no new rows. The switch, ranges and chips use H2, import finished H4, wrong file H3, pin H5, chart drag H7 (one tick per workout crossed, at least 40 ms apart).

`v4-spec` holds the Words table, edge states, colour pieces and the requirement → screen map.

## Data model

One migration, three tables. Sets and results are replaced by each import; `lift_prefs` is not.

| Table | Columns | Notes |
|---|---|---|
| `workout_sets` | `id`, `workout` (start, ISO), `workout_title`, `ended`, `exercise`, `set_index`, `set_type`, `weight_kg`, `reps`, `seconds`, `distance_km`, `rpe`, `note` | One row per CSV row. Index on (`exercise`, `workout`) |
| `lift_sessions` | `exercise`, `workout`, `date`, `kind`, `score`, `weight_kg`, `reps`, `seconds`, `sets`, `hard_sets`, `body_kg`; PK (`exercise`, `workout`) | Best set per lift per workout (score null if none) and its set counts. About 4,000 rows. Index on `date` |
| `lift_prefs` | `exercise` (PK), `pin_order` (null = not a main lift), `muscle` (null = use `v4-muscles.json`) | Seeded with the four main lifts |

- **Backup:** the JSON backup includes `lift_prefs`, not the workouts. The CSV is their backup, and automatic backups keep 12 copies. Restoring leaves the saved workouts alone. Deleting all data deletes all three tables.
- Bundle `v4-muscles.json` as app data (copy it into `src/`). An exercise not in it is "Not set".

## Requirements

- **X1.** Import CSV: pick a file, match columns by name, read it in chunks so the screen stays responsive, show workouts, new workouts, sets, dates, exercises and skipped rows before anything is saved. A wrong file names its missing columns and changes nothing.
- **X2.** Import replaces all saved workouts in one transaction. If it fails or is cancelled, the old data is untouched. Main lifts and muscle changes survive. A file with fewer workouts asks first.
- **X3.** Storage: the three tables above, with `lift_sessions` filled in the same transaction. Screens never read the CSV.
- **X4.** Score per set for `weight`, `added`, `reps` and `time` lifts, matching the test numbers.
- **X5.** Best of 90 days, a year ago, change, groups, headline, best ever and new bests, matching the test numbers.
- **X6.** Body | Strength switch on Progress. Body looks and behaves as before.
- **X7.** Strength screen as `v4-strength`.
- **X8.** Lift detail as `v4-lift` and `v4-pullup`: 3M, 1Y and All, chart drag, heaviest for reps, workouts, pin, main muscle.
- **X9.** All lifts: search, group chips with counts, muscle filter, pins (up to 6; a 7th says "Up to 6 main lifts" in a toast).
- **X10.** Strength and weight: two charts on one time axis, the sentence, then and now.
- **X11.** Training load: weekly sets with hard sets, weeks trained, sets per muscle.
- **X12.** Empty and edge states from `v4-spec`: no file, under a year, under 180 days, stopped main lift, no weigh-ins, old file, unknown muscle, one-workout lifts.
- **X13.** Speed, on the release build with the real file: import under 3 s; switching to Strength and opening a lift under 150 ms; search under 50 ms a letter; app start unchanged. Strength loads only when it is opened.
- **X14.** Works in lb and at 1.3× text; charts have spoken summaries; backup and restore keep main lifts and muscle changes.

**Measuring X13:** log one line per action, such as `[perf] strength_open 96`, from `performance.now()` at the tap to the first frame with data. Read it with `logcat` from the release build on `fitness_pixel10`, five runs each, and record the median and the slowest as the evidence. If a target is missed, fix the slow part; don't change the target.

**Out of scope:** logging workouts in the app, direct Hevy sync, workout or weight suggestions, detecting training days from the file, supporting muscles beyond the main one.
