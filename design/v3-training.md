# v3: Training and rest days

Source of truth for v3 behaviour. Builds on `v2-coach.md`. Boards: `canvas/v3-*.dc.html` (canvas page "v3 training days · Gauge"). Design doc: https://claude.ai/artifact/TJrpq5Be1C4WRZtoAGTzHe

## Summary

You mark which weekdays you train. The coach gives training days more calories and rest days fewer, while the week adds up to the same total the v2 coach set. A cut stays a cut and a gain stays a gain; only where the calories land changes.

With a 2,090 kcal day and four training days (Mon, Tue, Thu, Fri), training days get 2,300 and rest days 1,810. Both weeks total 14,630 kcal = 7 × 2,090.

Defaults:
- **Off until you pick training days.** With none, every day gets the same target, exactly as in v2.
- **Training days get 10% more**, rounded to 10 kcal. Any % or a fixed kcal amount can be set. Rest days take the balance.
- **Carbs move; protein and fat don't.**
- **The week total is kept.** A swap rebalances the rest of the check-in week.
- **No limits**, as in v2. A 40% shift or a very low rest day is allowed and shown plainly.

## Balancing the week

The v2 target engine still produces one base target B per day (phase, daily burn, pace). Training and rest days are built from B:

```
K_train = B + d
K_rest  = B − d × n_train / n_rest
```

- d is the shift: 10% of B by default, rounded to 10 kcal (`Math.round(B * pct / 1000) * 10`), or a fixed kcal value, which wins over the %.
- n_train and n_rest come from the **weekday pattern only**, leaving out refeed days (they keep their own target). Swaps never change the counts: after Tuesday is swapped, rest days are still 1,810, not 1,930. Swaps are handled by the rebalancing rule below.
- 0 or 7 training days: nothing to balance, every day gets B.
- K_rest is rounded to 10. The rounding difference (a few kcal a week) is ignored.

| Example | B | Training days | d | Training | Rest | Week |
|---|---|---|---|---|---|---|
| Lose 0.5 kg/wk | 2,090 | 4 (Mon Tue Thu Fri) | 210 | 2,300 | 1,810 | 14,630 |
| Same, 3 days | 2,090 | 3 (Mon Wed Fri) | 210 | 2,300 | 1,930 | 14,620 |
| Maintain | 2,640 | 4 | 260 | 2,900 | 2,290 | 18,470 |
| Last week (check-in "was") | 2,050 | 4 | 210 | 2,260 | 1,770 | 14,350 |

The week is the check-in week: it starts on the check-in weekday (Monday by default) and runs 7 days. A new B from a check-in applies to the next week's days only.

Changes mid-week (turning it on, changing weekdays or the shift, or the phase switch): apply from **tomorrow**, using the full-week K_train and K_rest. Today and past days keep what they had. The current week can end a little over or under 7 × B; the next check-in measures what happened. Swaps already made this week are kept.

## Macros

Protein and fat stay at the phase's numbers every day. The kcal difference moves carbs at 4 kcal/g.

| Day | kcal | Protein | Carbs | Fat |
|---|---|---|---|---|
| Base (no cycling) | 2,090 | 165 g | 209 g | 66 g |
| Training | 2,300 | 165 g | 262 g | 66 g |
| Rest | 1,810 | 165 g | 139 g | 66 g |
| Last week training / rest | 2,260 / 1,770 | 166 g | 251 g / 128 g | 66 g |

- If rest-day carbs would go below 0, carbs stop at 0 and the remainder comes out of fat. If fat also reaches 0, the rest-day target becomes the protein kcal, and the screen shows that number. Nothing is blocked.
- Per-number overrides (v2 G6) win over cycling for the number they set. An overridden carb target stays fixed, so the shift moves fat instead.
- Micronutrient targets don't change between day types.

## Swapping a day

Today ⋯ › **Make today a rest day** (on a training day) or **Make today a training day** (on a rest day). Applies at once, with an Undo toast and no confirmation.

- The swapped day takes the other day type's target.
- The difference is spread evenly over the **remaining days of the check-in week after today**, leaving out refeed days, each share rounded to 10; the last remaining day takes the rounding remainder so the week total is exact.
- Example: Tue 22 Dec (training) → rest. Tue 2,300 → 1,810 (−490). Wed–Sat +100, Sun +90: Mon 2,300, Tue 1,810, Wed 1,910, Thu 2,400, Fri 2,400, Sat 1,910, Sun 1,900. Total 14,630.
- On the last day of the check-in week there are no days left: only that day changes and the week ends a little over or under. The next check-in measures what happened.
- A swap changes only that date. The weekday pattern stays for next week.
- Past days are never changed. A past day's type can be relabelled from This week; that moves nothing.
- Undo removes the swap and restores every day it changed.
- Over- or under-eating never rebalances the week. Only swaps do.

## Fit with the v2 coach

| Part of v2 | With training and rest days |
|---|---|
| Daily burn (E) | Unchanged. Uses average intake and trend, whatever the day type. |
| Check-in › Next week | Shows Training and Rest as old → new, plus the week average (B). |
| Steps (N5) | Applied on top of the day's target. A training day with extra steps gets both. |
| Refeed days (G5) | Own target, outside the balance. A refeed on a training weekday is still a refeed. |
| Lose, Maintain, Gain, Diet break | Cycling on by default once training days are set; switch per phase. |
| PSMF | Off by default. If switched on, only carbs move, within PSMF's caps. |
| Manual | Off. Manual means the numbers you typed. |
| Adherence (M4) | Each day judged against its own target. |
| Water-shift weeks (E5) | Not triggered by cycling. |
| Goal date (M5) | Unchanged, since the week total is the same. |

## Screens

Gauge system, v2 words. Training days are marked in **ink** (`#111111`) because a day type is a choice, not progress; ember stays for lit ticks only. Rest days use `#F2F2F0` on white cards. Today is marked with a 2 px white + 2 px ink ring.

| Screen | Board | Reached from | Shows |
|---|---|---|---|
| Today (changed) | `v3-today` | Dock | Day-type pill on the calorie card ("Training day" ink / "Rest day" outline / "Refeed day" as v2). It **takes the slot of v2's phase pill** ("Losing weight · week 3"), which moves to the right of the This week card header. With cycling off, v2's layout is unchanged. Under the gauge: "Rest days are 1,810. Your week averages 2,090." (on a rest day: "Training days are 2,300. …"); if v2's steps line ("Includes 190 kcal for your extra steps") applies, it goes under this line. v2's check-in prompt card stays above the calorie card on check-in day. This week card with 7-day strip and legend |
| Day options sheet (changed) | `v3-swap` | Today ⋯ | Make today a rest / training day with its effect (one sentence + per-day change row), then v2's Mark day incomplete, Pick a date |
| This week (new) | `v3-week` | Today's This week card | Week total vs 7 × B; 7 rows: date dot, day, type (swapped marked), target with +/− change, eaten + ticks for past days and today; Change training days; Undo toast after a swap |
| Training days (new) | `v3-training` | Coach settings, Your plan, This week | Weekday chips; 5 / 10 / 15 / 20% / Other (Other = % or kcal); live result card with Training and Rest targets, week average, macros table; Save; starts tomorrow |
| Weekly check-in (changed) | `v3-checkin` | Today prompt | Next week: average with was; Training and Rest tiles old → new; Protein, Carbs training, Carbs rest, Fat rows; buttons Use new targets / Keep old / Change plan |
| Edit phase (changed) | v2 `v2-phase` | Your plan | More options gains a row in the same style as the others: "Training and rest days", value "On" or "Off", opening an On / Off choice. Hidden while no training days are set |
| Coach settings (changed) | v2 `v2-settings` | Me | New section "Training days" between Steps and Advanced, one row: "Training days", value "Mon, Tue, Thu, Fri · +10%" or "Off", chevron → Training days |
| Your plan (changed) | v2 `v2-plan` | Progress | Row under the phase list, same style: "Training days", same value text, → Training days |

`v3-spec` holds the rules, maths, swap table, Words table, colour rule, edge states and the requirement → screen map.

## Data model

One migration. Day targets are computed, never stored, except in check-ins.

| Change | Columns | Notes |
|---|---|---|
| `profile` gains | `training_weekdays` (7-bit mask, Mon = bit 0, default 0), `training_shift_pct` (default 10), `training_shift_kcal` (null) | Mask 0 = off. kcal wins over %. |
| `phases.params_json` gains | `cycling` (bool) | Default true, false for PSMF and Manual |
| New table `day_types` | `date` (PK), `type` ('training' or 'rest'), `created_at` | Swaps only. Other days follow the mask. |
| `checkins.proposed_json` gains | `train_kcal`, `rest_kcal`, `n_train` | History shows the split |

Swap rebalancing is computed from `day_types`, not stored per day: for each date in the week, resolve the type, compute K_train / K_rest, then for every swapped date apply its difference spread over the later non-refeed days of that week (same rounding rule). Keep this in one pure function `weekTargets(week, B, settings, swaps, refeeds)` in `src/lib/coach/`.

A day's target resolves in this order: refeed → swap in `day_types` → weekday mask → base B → swap rebalancing → steps on top → per-number overrides. The JSON backup (S3, S4) includes `day_types`, and restore round-trips it.

## Requirements

- **B1.** Training days set by weekday in Coach settings › Training days; none set means every day gets the base target.
- **B2.** Training days get the base plus a shift (10% by default, any % or a fixed kcal); rest days take the balance so the week total equals 7 × base.
- **B3.** Protein and fat stay fixed; carbs move. Below 0 carbs, fat moves; below 0 fat, the target becomes the protein kcal. Overrides (G6) win.
- **B4.** Refeed days keep their own target and sit outside the balance.
- **B5.** Steps (N5) apply on top of the day's target.
- **B6.** Cycling is on per phase by default, off for PSMF and Manual; Edit phase › More options has the switch.
- **B7.** Make today a rest day / training day in the day menu, applied at once with Undo; the difference is spread over the remaining non-refeed days of the check-in week.
- **B8.** Today shows the day-type pill, the other day type's target and the week average, and a 7-day strip.
- **B9.** This week screen: 7 days with type, target, eaten and ticks; swapped days marked; week total vs budget.
- **B10.** Check-in Next week shows training and rest targets as old → new and the week average; adherence uses each day's own target.

Haptics: H15, day swapped between training and rest → Confirm (row in AGENTS.md).

Out of scope: importing workouts from Hevy or Health Connect to detect training days, different protein on training days, carry-over of over- or under-eating.

## Open questions (defaults used until answered)

- Default shift 10%.
- Carbs only; fat never moves except as the below-0 fallback.
- A swap rebalances the rest of the week.
- A refeed on a training weekday gets the refeed target only.
