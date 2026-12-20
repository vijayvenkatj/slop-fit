# Fitness × Health v2: Weight coach

Source of truth for v2 behaviour, mirrored from the design doc (https://claude.ai/artifact/5tkSq8oReg4xpASd4AhNwq) on 20 Dec 2026. Screens, copy and colours come from `canvas/v2-*.dc.html`. Where this file and a board differ on what a screen shows or says, the board wins.

## Summary

The v2 coach turns the v1 food log and weigh-ins into a measured daily burn and sets each week's calorie and macro targets from it. You plan your diet as a sequence of phases (lose, diet break, maintain, gain, and PSMF when Advanced diets is on). Each week the app shows what actually happened and proposes the next week's numbers. You accept or edit them. Daily steps from Health Connect split the burn into a base and a step part, so targets can follow how much you walked.

**Principles**

- **You set the aggressiveness.** No calorie floors, no rate caps, no warnings, no blocked inputs. A PSMF at 800 kcal or a 1.5% a week cut is just a plan, and the app runs it.
- **PSMF is opt-in.** It stays hidden until Advanced diets is switched on in Coach settings (off by default). Once on, it is a full mode with its own macro rules, refeeds, diet breaks and water-shift handling.
- **Measured over guessed.** A formula sets only the starting estimate. After about 3 weeks your own intake and trend weight decide the number.
- **Honest about noise.** Every estimate carries a confidence label based on how many days were logged and weighed.
- **Information, not judgment.** Numbers are stated plainly, never coloured as good or bad.
- **Local only,** like v1. Nothing leaves the phone.

## Plans and phases

A plan is an ordered list of phases. Each phase has a mode, a start date, and an end: a number of weeks, or a target trend weight, whichever you choose. When one phase ends, the next starts automatically, and the check-in tells you before it happens. Only one plan is active at a time. Without a plan, the v1 manual targets (T1) apply as before. The Set a goal screen (G11) is the simple way in: it creates a one-phase plan.

Example, with Advanced diets on: a 4-week PSMF with Saturday refeeds hands over to a 2-week diet break, then a cut runs until the end weight.

| Mode | What sets calories | Typical use |
| --- | --- | --- |
| Cut (on screen: Lose) | Burn minus a deficit from your chosen rate (kg or % of body weight per week), or a fixed kcal | Steady fat loss |
| PSMF (Advanced diets only) | Falls out of the macros: protein from lean mass, carbs and fat capped | Fast fat loss over a few weeks |
| Diet break | Burn (maintenance) | Planned pause between hard phases |
| Maintain | Burn | Holding a weight |
| Gain | Burn plus a surplus from your chosen rate | Building |
| Manual | Whatever kcal and macros you type | Any approach the modes don't cover |

**Refeed days** sit inside a phase, not between phases. You pick weekdays (for example Saturday) or a count per week. A refeed day uses maintenance calories with carbs high and fat low, all editable. Today's gauge shows the refeed target on those days.

Every phase lets you override any single number (kcal, protein, carbs, fat). An override sticks until you clear it.

## Trend weight

Every coach number uses trend weight, an exponentially weighted moving average of daily weigh-ins, never the raw scale reading. Daily weight swings 1–2 kg with water, salt and food in the gut. The trend absorbs that, so one refeed or salty dinner moves it by about a tenth of the jump.

```
T_d = T_{d-1} + α_g · (w_d − T_{d-1}),   α_g = 1 − (1 − 0.1)^g
```

- w is the day's weigh-in, and g is the number of days since the last weigh-in, so a 3-day gap counts the same as three daily steps.
- Days with no weigh-in carry the trend forward unchanged.
- The first weigh-in seeds the trend.
- This replaces the 7-day average in v1's weight chart (A1). Raw points stay on the chart as dots.

**Water shifts.** Moving between low-carb and normal eating moves 1–3 kg of glycogen and water within days. Starting a PSMF looks like rapid fat loss, and a refeed or the end of a PSMF looks like regain. A phase change counts as a water shift when planned daily carbs change by 100 g or more, for example cut to PSMF, PSMF to diet break, or into a refeed block. The 7 days after a water shift are drawn on the weight chart as hollow weigh-ins labelled "Water weight, not counted". They are left out of the burn estimate (next section).

## Burn estimate (expenditure)

The app estimates your daily burn from what you ate and how your trend weight moved over the last 28 days. It starts from a formula and hands over to your own data in about 3 weeks.

**Starting estimate (day 0)**

- With a body fat % logged (W2): Katch-McArdle, 370 + 21.6 × lean mass in kg.
- Without it: Mifflin-St Jeor from sex, age, height and weight.
- Multiplied by your activity level: 1.2, 1.375, 1.55 or 1.725.

**Measured estimate**

```
E_obs = Ī − (T_end − T_start) × 7700 / n
```

- Ī is the average daily intake over counted days.
- T is trend weight at each end of the window.
- n is the number of days in the window.
- 7,700 kcal per kg is the usual approximation for body-weight change. It is a constant in settings, not a fact the app hides.

The window is the last 28 days, minus water-shift weeks. A day counts toward intake when it has at least one entry and you haven't marked it incomplete. **Mark day incomplete** is a new action on Today, for nights out and missed logging. Uncounted days are assumed to match the counted average.

**Blending and smoothing**

- E = w × E_obs + (1 − w) × formula, where w = min(1, counted days ÷ 21).
- Each weekly estimate moves halfway from the last one toward the new raw value. This damps noise; it is not a limit on what the estimate can do.

**Confidence**, shown wherever the estimate appears (on screen: Sure, Fairly sure, Rough guess):

| Label | On screen | Counted intake days (of 28) | Weigh-ins (of 28) |
| --- | --- | --- | --- |
| High | Sure | 21 or more | 12 or more |
| Medium | Fairly sure | 14 to 20 | 8 to 11 |
| Low | Rough guess | under 14 | under 8 |

The lower of the two decides the label.

## Steps and daily burn

Steps are the biggest day-to-day swing in your burn, so the coach splits the estimate into a base and a step part. Targets can then follow each day's steps instead of a fixed average.

**Source**

- Daily steps are read from **Health Connect** on the phone, with read-only permission for Steps and nothing else. It refreshes when the app opens or returns to the foreground.
- Any day can be typed or corrected by hand, and a typed value wins.
- Without permission or data, the coach runs exactly as before, with no step split.

**The split**

```
E_base = E − c · W · s̄,   E_d = E_base + c · W · s_d
```

- s̄ is average daily steps over the burn window, s_d is the steps on day d, and W is trend weight in kg.
- c is kcal per step per kg, 0.0005 by default (about 40 kcal per 1,000 steps at 80 kg). Like 7,700, it is an approximation and a setting.
- E itself is still measured from intake and trend (E3). The split only says how much of it came from steps, so a wrong c cannot bias the weekly number.
- With step data, the starting formula uses the sedentary multiplier 1.2 plus the step part, in place of the activity level.

**Step-adjusted targets,** chosen per phase:

| Setting | On screen | Today's kcal target | Default for |
| --- | --- | --- | --- |
| Live | Add to today | The phase rule on E_base + c × W × max(steps so far, planned steps); it rises as you pass the plan | Maintain, Diet break, Gain, Cut |
| Next day | Add tomorrow | Today's target moves by (yesterday's steps − planned steps) × c × W | |
| Off | Don't add | The window average, as without steps | PSMF |

- **Planned steps** (on screen: Daily step goal) is a per-phase step target such as 10,000. Without one, it is your window average.
- Step changes go to carbs. Protein and fat stay where the phase put them.
- A day that falls short of planned steps under Live keeps its morning target. The shortfall shows up in the next measured E, so the estimate corrects itself.

## Target engine

Each day's kcal and macro targets come from the active phase, the latest burn estimate E and your trend weight. They feed Today's gauge exactly as v1's manual targets do. Every value below is a starting default you can edit per phase.

| Mode | kcal | Protein | Fat | Carbs |
| --- | --- | --- | --- | --- |
| Cut | E − rate × 7700 ÷ 7 | 2.0 g/kg body weight | 0.8 g/kg | the rest |
| PSMF | 4P + 4C + 9F (falls out of the macros) | 2.6 g/kg lean mass | cap 20 g | cap 30 g |
| PSMF refeed day | E | same as PSMF | cap 50 g | the rest |
| Diet break, maintain | E | 2.0 g/kg | 0.8 g/kg | the rest |
| Gain | E + rate × 7700 ÷ 7 | 1.8 g/kg | 1.0 g/kg | the rest |
| Manual | typed | typed | typed | typed |

- Rate is in kg or % of body weight per week, using trend weight. Any value is accepted.
- **Lean mass** for PSMF = trend weight × (1 − body fat %). Body fat comes from the latest W2 measurement or a value typed on the phase.
- **When protein and fat use up the whole budget,** carbs go to 0 and the kcal target becomes the sum of the macros. The phase screen shows that sum next to the intended kcal, so nothing changes silently.
- **PSMF micros.** Turning on a PSMF phase offers a preset of micronutrient targets you edit (sodium, potassium, magnesium, calcium). These are your T2 targets, so D3 shows them as % of target. The app suggests nothing medical; the preset is just a starting list.

## Weekly check-in

Once a week, on a weekday you choose (Monday by default), Today shows a check-in prompt. The check-in is one screen and one tap.

1. **Last week:** trend change vs plan ("You lost 0.52 kg. That's on plan."), days logged, weigh-ins, average eaten.
2. **Your daily burn:** the new E, the change from last week, How sure, and why it moved (for example steps up from 9,900 to 11,400 a day).
3. **Next week:** proposed kcal and macros from the target engine, each shown as old → new.
4. **Phase news,** when it applies: "Diet break starts Monday at 2,640 kcal." Or: "Trend reached 78.0 kg, your goal weight."
5. **Actions:** **Use** sets next week's targets. **Keep** leaves them. **Change plan** opens the phase with the proposed numbers filled in.

A skipped check-in waits on Today until you act on it, and is replaced by the next week's. Targets stay where they were until then. Every check-in is saved, so the history shows each week's estimate, proposal and decision.

## Metrics

Each metric is computed from v1 data plus the plan, and nothing new needs logging.

| Metric | How it's computed | Shown as |
| --- | --- | --- |
| Trend weight | EWMA above | Line over weigh-in dots, phase strip below (Progress) |
| Rate | Trend change over the last 14 and 28 days, in kg/week and % body weight/week | "Losing 0.52 kg a week, on plan" on the goal card |
| Burn estimate | E each week, with confidence | Last 8 weeks as bars (Daily burn) |
| Energy balance | Weekly intake minus E × 7 | Not charted; feeds the check-in and Phase history |
| Goal date | Days to the phase's end weight at the 28-day rate | "around 24 Feb" |
| Adherence | Counted days within ±10% of the kcal target | 7 ticks, This week card |
| Protein hit | Counted days at 90% or more of the protein target | 7 ticks, This week card |
| Logging | Counted days and weigh-ins in the window | Feeds How sure |
| Lean and fat mass | Trend weight × body fat % at each W2 entry | Body fat row with sparkline; lean mass used by PSMF |
| Waist vs weight | W2 waist against trend weight | Waist row with sparkline |
| Phase history | Each past phase: dates, start and end trend, average intake, average E | Done list in Your plan |
| Steps | Daily steps from Health Connect or typed, with the 7-day average | 14-day bars vs the daily step goal |
| Burn split | E_base and the step part | Split bar on Daily burn |

## Screens

All screens use the v1 Gauge system: same tokens, cards, tick bars and dock. Every lit tick is ember, in v1 and v2. The coach adds no tab. It lives in Today, Progress and Me. Screens use plain words, not the terms in this file; the Words table on `canvas/v2-spec.dc.html` maps one to the other.

| Screen | Board | Reached from | What it shows |
| --- | --- | --- | --- |
| Today (changed) | `v2-today` | Dock | Check-in prompt on check-in day; calorie gauge with a phase pill ("Losing weight · week 3") and a line such as "Includes 190 kcal for your extra steps"; macro tiles; steps row against the daily goal; **Mark day incomplete** in the day menu |
| Weekly check-in | `v2-checkin` | Today prompt | 1 Last week, 2 Your daily burn, 3 Next week as old → new; buttons Use, Keep and Change plan |
| Progress (changed) | `v2-progress` | Dock | Goal card; weight chart with trend, weigh-ins and phase strip; Daily burn row; This week card; steps chart; waist and body fat; then the v1 sections |
| Daily burn | `v2-burn` | Progress row, check-in | Daily burn with How sure; body vs steps split; what makes it sure; How it's worked out as a sum; last 8 weeks |
| Set a goal | `v2-goal` | Progress, when no plan exists | Lose, Maintain or Gain; goal weight; pace in kg a week; live result card; Start makes a one-phase plan |
| Your plan | `v2-plan` | Progress goal card | Now (with phase progress ticks), Next, Add a phase, Done with the kg change of each phase |
| Edit phase | `v2-phase` | Your plan | Type chips (Lose, Maintain, Gain, Diet break, and PSMF only with Advanced diets on); pace; ends at a weight, after weeks or on a date; live result card; More options: refeed days, extra steps, protein and fat, micronutrient targets |
| Edit phase · PSMF | `v2-psmf` | Your plan, Advanced diets on | Protein per kg of lean mass, carb and fat caps, resulting kcal, refeed weekdays, end, extra steps (Don't add by default) |
| Coach settings | `v2-settings` | Me | About you; Health Connect; daily step goal; steps over goal; check-in day; Advanced diets (off); activity level; formula numbers |

**Visual rules for the coach**

- Every lit tick is ember `#F25C05` and every unlit tick is line `#ECECE8`, in v1 screens too.
- Ink marks actions and choices: primary buttons, selected chips, switches that are on, the trend line, and the 2 px border of a result card.
- How sure is a pill with words (Sure, Fairly sure, Rough guess), never a colour.
- Weigh-ins in a water-shift week are hollow dots labelled "Water weight, not counted". Phases show as a strip of grey pills under the weight chart.
- Steps bars that reached the goal are ember; the rest are `#D9D9D4`.
- Numbers are typed on the v1 number pad from the log screen, in place of the system keyboard.

## Data model

Six new tables, added by one SQL migration. v1 tables keep their shape. Trend weight and E are computed, never stored, except E as recorded in each check-in.

| Table | Columns | Notes |
| --- | --- | --- |
| `profile` | sex, birth_year, height_cm, activity, checkin_weekday, kcal_per_kg (default 7700), kcal_per_step_kg (default 0.0005), advanced_diets (default 0), step_goal | One row |
| `plans` | id, name, active, created_at | At most one active |
| `phases` | id, plan_id, position, mode, start_date, end_weeks, end_weight_kg, end_date, params_json | params_json holds rate, macro rules, caps, refeed weekdays, step setting, planned steps, overrides and body fat % |
| `checkins` | date, e_formula, e_observed, e_used, confidence, counted_days, weigh_ins, trend_start, trend_end, proposed_json, decision, applied_json | One row per check-in |
| `day_flags` | date, incomplete | Marks a day as not counted |
| `steps` | date, count, source (health_connect or manual), updated_at | One row per day; a manual value wins over Health Connect |

Targets resolve by date: the active phase that day, then refeed weekdays, then overrides. With no active plan, the v1 `targets` row applies. The JSON backup (S3, S4) includes all new tables.

## Requirements

IDs continue v1's scheme. `scripts/done.sh` reads every bold requirement ID in this file, as it does for `requirements.md`.

**Goals and plans (G)**

- **G1.** Profile: sex, birth year, height, activity level, body fat % (optional), check-in weekday.
- **G2.** Plans as ordered phases; one active plan; reorder, add and delete phases.
- **G3.** Phase modes: Cut (shown as Lose), Diet break, Maintain, Gain, Manual. PSMF is added only when the Advanced diets switch in Coach settings is on; it is off by default. Turning it off hides PSMF for new phases and keeps existing ones.
- **G4.** A phase ends after N weeks, at a trend end weight, or on a date; the next phase starts automatically.
- **G5.** Refeed days by weekday or count per week, inside any phase.
- **G6.** Per-number overrides on any phase.
- **G7.** No calorie floors, rate caps, warnings or blocked inputs anywhere in the coach.
- **G8.** Target engine per mode, as in the table above; carbs go to 0 and kcal becomes the macro sum when protein and fat use up the budget.
- **G9.** PSMF uses lean mass from body fat %, and offers an editable micronutrient preset as T2 targets.
- **G10.** Today shows the phase pill and uses the phase's targets for that date, refeed days included.
- **G11.** Set a goal screen: Lose, Maintain or Gain, goal weight and pace; Start creates a one-phase plan.

**Burn estimate (E)**

- **E1.** Trend weight by gap-aware EWMA (α 0.1); replaces v1's 7-day average in A1.
- **E2.** Starting estimate from Katch-McArdle or Mifflin-St Jeor × activity.
- **E3.** Observed estimate over a 28-day window with the 7,700 kcal/kg constant from the profile.
- **E4.** Counted days, and **Mark day incomplete** on Today.
- **E5.** Water-shift weeks for 7 days after a phase change of 100 g or more in daily carbs, excluded from E3.
- **E6.** Blend weight min(1, counted days ÷ 21), and halfway weekly smoothing.
- **E7.** Confidence label from counted days and weigh-ins, shown as Sure, Fairly sure or Rough guess.

**Steps (N)**

- **N1.** Read daily steps from Health Connect (Steps only, read-only), refreshed on open and foreground.
- **N2.** Type or correct any day's steps; a typed value wins.
- **N3.** Burn split into E_base and the step part, with c = 0.0005 kcal per step per kg as a setting.
- **N4.** Starting formula uses 1.2 plus the step part when step data exists.
- **N5.** Per-phase step setting: Live, Next day or Off (on screen: Add to today, Add tomorrow, Don't add), with defaults as in the steps table; step changes go to carbs.
- **N6.** Optional planned steps per phase, defaulting to the daily step goal in Coach settings.
- **N7.** Steps chart on Progress, body vs steps split on Daily burn, steps in the check-in.
- **N8.** Without Health Connect access or data, everything works as if steps were off, and the steps row and chart are hidden.
- **N9.** A debug-only screen writes test steps to Health Connect, so the emulator can verify N1–N7.

**Check-in (C)**

- **C1.** Check-in prompt on Today on the chosen weekday; it stays until acted on.
- **C2.** It shows last week, the daily burn, next week's targets as old → new, and phase news.
- **C3.** Use (the new kcal), Keep (the old kcal), Change plan.
- **C4.** Every check-in is stored and listed in history.

**Metrics (M)**

- **M1.** Goal card on Progress: trend weight now, goal progress ticks, kg lost and to go, rate vs plan, goal date.
- **M2.** Weight chart: trend line over weigh-in dots, water-shift weigh-ins hollow, phase strip below, ranges 1M, 3M, 6M and All.
- **M3.** Daily burn screen: body vs steps split, How sure with its reasons, How it's worked out as a sum, last 8 weeks as bars.
- **M4.** This week card: calories on target and protein reached, 7 ticks each.
- **M5.** Goal date at the 28-day rate, shown as "around 24 Feb".
- **M6.** Steps chart: last 14 days, goal line, days that reached the goal in ember.
- **M7.** Waist and body fat rows with sparklines, when W2 data exists.
- **M8.** Phase history: the Done list in Your plan, with dates and the kg change of each phase.

**Design changes (K)**

- **K1.** Every lit tick is ember, in v1 screens too: micronutrients, days logged, macro tiles, steps, goal and phase progress.
- **K2.** Screens use the plain words from the Words table on `canvas/v2-spec.dc.html`; E, TDEE, EWMA, deficit and confidence never appear on screen.
- **K3.** Edge states as listed on `canvas/v2-spec.dc.html`: first 3 weeks, no weigh-ins this week, check-in not opened, goal reached, no step data.

**Haptics** (H11–H14 rows live in AGENTS.md so `done.sh` tracks them)

**Out of scope for v2:** Hevy and training-based adjustments, Health Connect data other than steps, check-in notifications, meal plans, cloud sync.

## Open questions (pick the default, note it in PROGRESS.md)

- PSMF defaults: 2.6 g/kg lean mass protein, 20 g fat and 30 g total carbs.
- PSMF carb cap counts total carbs, not net carbs.
- With no body fat entry, PSMF asks for a typed value (no US Navy estimate).
- Check-in day defaults to Monday.
- Refeed days count toward adherence against the refeed target.
- Steps default Live for cuts too; c = 0.0005.
