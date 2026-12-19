# v1 requirements: Fitness × Health app

There is no built-in food database. Every food comes from you, typed in or imported from a CSV file. You enter a food in whatever unit you have it in, and the app converts it for everything else: logging, recipes, totals and analytics.

## 0. Core rule: units
- **U1. Entering nutrition.** Enter nutrition per any amount in any unit: "per 100 g", "per 1 roti", "per 1 cup", "per 30 g serving", "per 250 ml". The app stores it per 100 g.
- **U2. Built-in units:** g, kg, mg, ml, l, tsp (5 ml), tbsp (15 ml), cup (240 ml).
- **U3. Custom units per food,** each defined in grams: `1 roti = 40 g`, `1 bowl = 150 g`, `1 egg = 50 g`, `1 scoop = 32 g`. A food can have any number of them.
- **U4. Liquids.** ml converts to grams using the food's density. The default is 1 g/ml and you can change it (oil 0.92, milk 1.03).
- **U5. Logging and recipes** accept any unit defined for the food. Grams always work.
- **U6. Energy.** Enter kcal or kJ (1 kcal = 4.184 kJ). The app always shows kcal.
- **U7. Missing calories.** A blank kcal is calculated as 4 × protein + 4 × carbs + 9 × fat.
- **U8. Micronutrient units.** Enter in g, mg or µg and the app converts. Vitamin D can also be entered in IU (1 IU = 0.025 µg). Each nutrient is stored in one fixed unit.
- **U9. Blocked units.** A unit with no conversion for a food can't be used to log it. For example, "cup" is refused for a food with no density and no cup definition.

## 1. Food library
- **F1. Add a food.** Name, the reference amount and unit (U1), kcal or kJ, protein, carbs, fat. Optional: fibre, sugar, micronutrients, custom units, density.
- **F2. Edit or delete a food.** Changes never alter days already logged.
- **F3. Search** by name as you type, with recent foods first. Recipes appear in the same results.
- **F4. Import foods from CSV.**
  ```csv
  name,per_amount,per_unit,kcal,kj,protein,carbs,fat,fiber,units,density,sodium_mg,iron_mg,vit_d_mcg,...
  Roti,1,roti,120,,3.9,23.2,1.5,3.9,roti=40,,,,
  Milk (toned),250,ml,,620,7.5,11.8,7.5,0,cup=245,1.03,,,
  Toor dal (raw),100,g,343,,22.3,57.6,1.7,15,bowl=60,,28,2.7,
  ```
  - Required columns: `name`, `protein`, `carbs`, `fat`.
  - `per_amount` and `per_unit` default to `100 g`. `kcal` or `kj` can be blank, in which case U7 applies.
  - `units` lists custom units as `name=grams`, separated by `;`.
  - Micronutrient columns state their unit in the name: `_g`, `_mg`, `_mcg` or `_iu`.
  - A name that already exists (any case) updates that food.
  - Rows with missing or invalid values are skipped, with a report such as "120 added, 4 updated, 2 skipped (row 17: protein missing)".
- **F5. Export foods to CSV** in the same format, to edit in a spreadsheet and import back.

## 2. Recipes
- **R1.** Add ingredients from the library, each in any of its units (U5).
- **R2.** Optionally set the total cooked weight and/or the number of portions. This gives the recipe the units `g` (cooked) and `portion`.
- **R3.** All nutrients, micronutrients included, are calculated from the ingredients.
- **R4.** A recipe can be logged like a food and used as an ingredient in another recipe.

## 3. Food logging
- **L1.** Log a food or recipe in any of its units, under breakfast, lunch, dinner or snacks.
- **L2.** Each log entry stores its own copy of the nutrient values at the time it was logged.
- **L3.** Edit or delete log entries, including the amount and unit.
- **L4.** Copy a meal from yesterday or any other day.
- **L5.** Go to any date to view it or log on it.

## 4. Targets
- **T1.** Set daily kcal, protein, carb and fat targets yourself.
- **T2.** Micronutrient targets are optional. Without one, a nutrient shows as a plain total.

## 5. Today screen
- **D1.** Calories and macros eaten vs target, plus what's left.
- **D2.** Each meal with its items and subtotal.
- **D3.** Micronutrient totals, as % of target where one is set.

## 6. Weight and measurements
- **W1.** Weight in kg or lb, one entry per day. A later entry the same day replaces the earlier one.
- **W2.** Optional measurements in cm or inches: waist, chest, arm, hip, thigh, neck, plus body fat %.
- **W3.** History list with edit and delete.

## 7. Analytics
- **A1.** Weight chart for 30 days, 90 days or all time: raw points plus a 7-day trend line.
- **A2.** Weekly average kcal and macros vs target.
- **A3.** 7-day micronutrient averages vs target, lowest first.
- **A4.** Logging streak: days with food logged in the last 7 and 30 days.

## 8. Settings and data
- **S1.** Display units: kg or lb, cm or inches. Storage always uses kg and cm.
- **S2.** Everything is stored on the phone in SQLite. No account, no internet.
- **S3.** Full backup to a JSON file (foods, recipes, logs, weight, targets), saved or shared to Files or iCloud.
- **S4.** Restore from a backup file.

## Not in v1
Barcode scanning, TDEE estimate, personalised recommendations, Hevy, cloud sync, reminders, Apple Health / Health Connect.

## Later versions
- **Personalised kcal and macros** from an adaptive TDEE: average intake − (Δ trend weight kg × 7700) / days.
- **Hevy integration** for strength and recovery: API at `api.hevyapp.com` with an `api-key` header (needs Hevy Pro).

## Data model (planned)
Tables: `foods` (nutrients per 100 g in `nutrients_json`, custom units, density), `recipes`, `recipe_items`, `food_log` (nutrient snapshot per entry), `weights` (date primary key), `measurements`, `targets`.

---
**Platform:** phone app, Expo (React Native) + SQLite.
**Build order:** units + F1 → L1 + D1 → F4/F5 → recipes → weight → analytics → backup.
**Done when:** used daily for 2 weeks without opening another app.
