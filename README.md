<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/svg/slopfit-primary-dark-bg.svg">
    <img src="assets/brand/svg/slopfit-primary.svg" width="232" alt="SlopFit">
  </picture>
</h1>

<p align="center"><strong>A personal Android food log for the way you cook and eat.</strong></p>

<p align="center">
  <a href="#first-meal">First meal</a> ·
  <a href="#food-library">Food library</a> ·
  <a href="#privacy-and-backups">Backups</a> ·
  <a href="#run-on-android">Build</a> ·
  <a href="#contributing">Contribute</a>
</p>

SlopFit lets you log a roti by the piece, curd by the cup and a homemade recipe by the portion. Define a household measure once and reuse it whenever you cook. Each entry keeps a copy of its nutrition values, so updating a recipe later leaves yesterday’s log intact.

The app works offline and stores your records in SQLite on your phone. There’s no account, backend or analytics SDK. SlopFit is built for Android and tested on a Pixel 10a emulator.

<p align="center">
  <img src="docs/images/ingredient.png" width="30%" alt="Entering one cup of curd with the amount keypad">
  <img src="docs/images/recipe.png" width="30%" alt="Saving curd and banana together as a one-portion recipe">
  <img src="docs/images/meals.png" width="30%" alt="The saved recipe logged for breakfast on the Today screen">
</p>
<p align="center"><em>From one cup of curd to a saved breakfast. Screenshots use sample data.</em></p>

## First meal

Starting from the source code? [Build the Android app](#run-on-android) first.

1. **Add foods.** The library starts empty. Open **Foods → New food** to enter a label, or [import the food library](#food-library).
2. **Save a recipe.** Open **Foods → Recipes → New recipe**. Add a cup of curd and a banana, name the recipe and set the number of portions. If you imported the library, choose a ripe banana variety and enter its weight in grams. For cooked dishes, you can also record the final cooked weight.
3. **Log breakfast.** On **Today**, tap **+ Add food** under **Breakfast**, choose the recipe, then enter the amount. The preview updates as you type.
4. **Make a correction.** Tap an entry to edit it. Swipe left to remove it and use **Undo** to bring it back.

For repeat meals, look under **Recent** or **Frequent** before typing a search. You can also use **Copy yesterday** on Today.

## Beyond meals

| Screen | What you can do |
| --- | --- |
| **Today** | Review meals, energy, macros and micronutrients. Move between dates to fill in a missed entry. |
| **Progress** | Explore nutrition trends, seven-day micronutrient averages, weight history and body measurements. |
| **Coach settings** | Set up a plan, review weekly check-ins and choose training and rest days. Swap a day from Today when your schedule changes. |
| **Steps** | Enter a count manually or give SlopFit permission to read steps from Android Health Connect. |
| **Me** | Adjust haptics, export foods and manage backups. |

## Food library

**[Download the combined CSV](https://raw.githubusercontent.com/vijayvenkatj/slop-fit/main/data/food-library.csv)** · [Browse the 781 foods](data/food-library.csv) · [Read the source notes](data/SOURCES.md)

Save the CSV to your phone, then open **Foods → Import CSV → Choose file**. Selecting a file starts the import. The result shows how many foods were added or updated and why any rows were skipped. Names match regardless of case, so importing a matching name updates the existing food.

If you prefer a smaller library, import any of these files individually. The combined file already includes them, with duplicate names removed.

| File | Foods | Coverage |
| --- | ---: | --- |
| [Indian dishes](data/foods.csv) | 125 | Home cooking and restaurant dishes with household portions |
| [Staples](data/staples.csv) | 103 | Oils, flours, spices, nuts and pantry items |
| [IFCT 2017](data/ifct-2017.csv) | 494 | Indian ingredients and whole foods, generally measured raw |
| [USDA SR Legacy](data/usda-global.csv) | 64 | Dairy, grains, legumes, meat, fish, fruit and more |

Check whether the entry describes a raw or cooked food. Household portions vary, and you can edit them to match your kitchen. A blank micronutrient field means the source has no value for it. For example, the IFCT rows leave vitamin B12 blank.

### Make your own CSV

Start with a spreadsheet and save it as CSV. Only `name`, `protein`, `carbs` and `fat` are required. Enter macros in grams. When the serving columns are empty, SlopFit assumes 100 g.

```csv
name,per_amount,per_unit,kcal,protein,carbs,fat,units,density
Roti,1,roti,120,3.9,23.2,1.5,roti=40,
Milk (toned),100,g,58,2.9,4.6,2.9,cup=245;glass=250,1.03
```

- `roti=40` defines one roti as 40 g. The values in that row describe one roti.
- `cup=245;glass=250` defines two serving weights in grams. The milk row gives nutrition per 100 g and a density of 1.03 g/ml for volume conversions.
- Supply energy in `kcal` or `kj`. If both are blank, SlopFit calculates energy from the macros.

For a template with all nutrient columns, use **Me → Export foods (CSV)**. The [import tests](src/lib/__tests__/csv.test.ts) show more examples and invalid rows.

## Privacy and backups

SlopFit keeps up to 12 automatic snapshots by default. They live in app storage, which Android removes when you clear the app’s storage or uninstall it. **Save a separate copy before changing phones or reinstalling.**

| Task | Where to go |
| --- | --- |
| Save a full JSON backup | **Me → Back up now**, then choose a destination in the Android share sheet. |
| Keep automatic copies outside app storage | **Me → Backups → Choose folder**, then **Save now**. Check that the file appears in the folder. |
| Restore a snapshot | Open **Me → Backups** and select the saved copy. |
| Restore a JSON file | Open **Me → Restore from backup** and select the file. Restoring replaces the current records. |

A food CSV contains library entries only. A JSON backup also contains recipes, meal history, measurements, plan data, steps and settings. These files are readable, so keep them private. If you choose a synced folder, its provider handles syncing.

**Delete all data** also removes automatic copies in the connected backup folder. Keep a separate manual backup if you want to retain your records.

## Run on Android

SlopFit uses Expo SDK 58, React Native 0.88, Expo Router and strict TypeScript. The development build includes Kotlin modules for Health Connect and haptics. Expo Go cannot load those modules.

You’ll need Git, Node.js with npm, a JDK, and Android Studio with the Android SDK and an emulator. The project has been tested with Node 26.15, npm 11, JDK 21, Android SDK Platform 37 and an Android 16 emulator. Make sure `adb` is on your path and the Android SDK is available to Gradle.

Start the emulator, then run the following commands.

```sh
git clone https://github.com/vijayvenkatj/slop-fit.git
cd slop-fit
npm ci
npm run android -- --device
```

Choose your emulator when prompted. Expo generates the native Android project, installs the development build and starts Metro. On later runs, use `npm start -- --dev-client` to start Metro again. Rebuild the app after changing native modules.

### Build a local APK

From a fresh checkout after `npm ci`, run these commands on macOS or Linux.

```sh
npx expo prebuild --platform android --no-install
(cd android && ./gradlew assembleRelease)
```

The APK lands at `android/app/build/outputs/apk/release/app-release.apk`. The generated project uses a debug signing key for local testing. The Android application ID remains `com.fitnesshealth.app` for compatibility with earlier installs.

### Verify a change

```sh
npm run typecheck
npm test -- --ci --runInBand
```

For the full project check, run `./scripts/done.sh`. It checks the [requirements checklist](PROGRESS.md), runs TypeScript and Jest, then builds the release APK. It requires the Android toolchain. Screen comparisons and haptic checks are separate emulator tasks described in the [verification guide](.opencode/skills/verify/SKILL.md).

## Code map

| Location | What lives here |
| --- | --- |
| [app/](app/) | Expo Router screens and navigation |
| [src/components/](src/components/) and [src/theme.ts](src/theme.ts) | Shared controls, charts, typography and colours |
| [src/lib/](src/lib/) | Unit conversion, nutrition, recipes, search, CSV and backup formats |
| [src/lib/coach/](src/lib/coach/) | Trend calculations, weekly plans and training-day logic |
| [src/db/](src/db/) and [src/state/](src/state/) | SQLite migrations, queries and app state |
| [modules/](modules/) | Native Android haptics and Health Connect. Only debug builds can request step-writing access for test data. |

The [design guide](design/README.md) covers the interface, and the [brand guide](assets/brand/BRAND.md) explains the symbol, Inter Tight wordmark and Android icons. Behaviour is documented in the [original requirements](design/requirements.md), [coach spec](design/v2-coach.md) and [training days spec](design/v3-training.md).

## Contributing

[Open an issue](https://github.com/vijayvenkatj/slop-fit/issues/new) with the Android version, steps to reproduce the problem, and what you expected to see. For an import bug, include the smallest fictional CSV that reproduces it. Please keep personal records, real backups and identifying screenshots out of public issues.

For a pull request, keep the change focused, include the checks you ran and add tests for changed calculations or file formats. For interface changes, include before-and-after screenshots with sample data. Keep native changes in the tracked modules or Expo configuration because the generated Android project is ignored. [AGENTS.md](AGENTS.md) describes the repository’s automated development workflow.

## License

This repository is public and currently has no project license. The food datasets have separate sources and terms. See [data/SOURCES.md](data/SOURCES.md) for attribution, transformations and redistribution notes.
