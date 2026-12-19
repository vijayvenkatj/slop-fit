# Food library data sources

Built by `scripts/build-food-library.py` on 2026-12-20. Re-run it to regenerate the three CSVs deterministically (it downloads both sources, cached in the system temp folder).

## Files

| File | Rows | What it is |
| --- | ---: | --- |
| `food-library.csv` | 781 | One combined, de-duplicated library for importing in the app: 228 existing curated items + 490 IFCT foods + 63 USDA foods. |
| `ifct-2017.csv` | 494 | Indian raw / whole foods from IFCT 2017, per 100 g. |
| `usda-global.csv` | 64 | Curated global foods (cooked meats/fish, dairy, tofu/legumes, pasta/breads, berries, nuts) per 100 g, including vitamin B12. |

The importer ignores the three trailing informational columns: `category`, `data_source`, `source_code`. They are kept so every row can be traced back to its source.

## IFCT 2017 (Indian Food Composition Tables)

- Longvah, T., Ananthan, R., Bhaskarachary, K. and Venkaiah, K. (2017). *Indian Food Composition Tables 2017*. National Institute of Nutrition, Indian Council of Medical Research, Hyderabad, Telangana, India. <https://www.nin.res.in/ebooks/IFCT2017.pdf>
- Values fetched from the community CSV mirror <https://github.com/nodef/ifct2017> at commit `b65621ddcf07115e7adba50809d4977402a9fd29` (`compositions/index.csv`).
- Kept 494 of 542 rows. Excluded: 14 edible-oil rows that had no micronutrient/energy data in the mirror (the curated `staples.csv` already covers oils and ghee); 28 numbered variety rows (`Brinjal 1–21`, `Chillies, green-1–7`) where the “all varieties” row already exists; arecanut, betel leaves and toddy. `Cat fish` and `Crab` are disambiguated as marine/freshwater because IFCT measures both.
- Conversions:
  - Energy: IFCT stores kJ per 100 g; kcal = kJ / 4.184. Two rows whose energy contradicted their macros (chicken leg skinless, marine crab) use the macro-derived energy instead.
  - Carbohydrate: IFCT `choavldf` is available carbohydrate by difference. The app’s carbs follow the USDA/label convention of total carbohydrate, so `carbs = available carbs + dietary fiber` (never less than sugars). Lemon juice’s missing available-carb value falls back to `cho`.
  - Sugars: IFCT free sugars (`fsugar`, which includes lactose in milk).
  - Vitamin A: converted to µg RAE as `retinol + (beta-carotene equivalents / 12)` so it matches USDA RAE and the app’s RDA target.
  - Other micronutrients: IFCT stores mass fractions in grams per 100 g; converted to mg or µg per 100 g for the 18 app nutrients.
  - **Vitamin B12 is left blank** for all IFCT rows because IFCT 2017 did not analyse it. It is not recorded as zero. Use the USDA rows / existing curated animal foods for B12.
  - Data-quality fixes in the mirror: all fish/shellfish/mollusk rows stored vitamin B6 in mg instead of g (1000× high), so those values are divided by 1000; isolated implausible values (B6 > 2 mg/100 g, vitamin D > 50 µg/100 g in non-mushroom foods) are left blank rather than shown as facts.
- IFCT provides no household-portion weights, so these rows default to grams / 100 g (no custom `units`). The curated Indian-dish and staple files supply household units such as roti, bowl and cup.
- IFCT data is published by ICMR-NIN; check NIN’s terms before redistributing publicly. This copy is for the owner’s personal app.

## USDA FoodData Central SR Legacy

- U.S. Department of Agriculture, Agricultural Research Service, Beltsville Human Nutrition Research Center. *FoodData Central* (SR Legacy, April 2018 release). <https://fdc.nal.usda.gov/download-datasets>
- Public domain, CC0 1.0. Downloaded from `FoodData_Central_sr_legacy_food_csv_2018-04.zip`.
- 64 generic foods selected to fill gaps beyond the Indian datasets: Greek yogurt, cheeses, skim/lowfat milk, roasted/ground meats, cooked fish and seafood, tofu/tempeh/edamame, cooked legumes, hummus, pasta, couscous, quinoa, whole-wheat bread, bagel, tortilla, oatmeal, broccoli, kale, asparagus, sweet corn, green beans, blueberries, kiwi, avocado, grapefruit, macadamia/brazil nuts, pecans, pumpkin seeds, tahini, maple syrup and brewed coffee.
- Household units are standard USDA `food_portion.csv` weights (for example `cup=158` for cooked rice, `slice=32` for whole-wheat bread, `container=170` for nonfat Greek yogurt, `tbsp=15` for hummus). A few standard one-serving labels (`serving=85`, `slice=28`) are used where the USDA table only has 3 oz or cup portions.
- Sugar uses total sugars (`Sugars, Total`); fiber uses total dietary fiber; missing micronutrients stay blank. Vitamin D IU is converted to µg only when the µg value is absent.

## Existing curated files

- `foods.csv` (125 Indian home dishes and restaurant-style dishes) and `staples.csv` (103 oils, flours, spices, nuts, pantry items) are kept as-is and merged first. When names collide, the curated row wins so its household units and density are preserved.
- `food-library.csv` is ordered: curated Indian dishes → curated staples → IFCT → USDA, with case-insensitive duplicate names removed.
