#!/usr/bin/env python3
"""Build the app-ready food library CSVs from internet food composition data.

Sources
-------
1. IFCT 2017 (Indian Food Composition Tables, ICMR-NIN Hyderabad) via the
   community CSV mirror at github.com/nodef/ifct2017 (pinned commit).
   528+ key Indian foods, directly analysed across six regions.
2. USDA FoodData Central SR Legacy (public domain, CC0), curated subset of
   common global foods not already covered by the Indian datasets.
3. Existing hand-curated `data/foods.csv` and `data/staples.csv`.

Outputs
-------
- data/ifct-2017.csv       all usable IFCT rows (Indian raw / whole foods)
- data/usda-global.csv     curated USDA SR Legacy global foods
- data/food-library.csv    one combined, de-duplicated library for import

The app CSV columns are: name, per_amount, per_unit, kcal, kj, protein,
carbs, fat, fiber, sugar, units, density, 18 micronutrient columns, then
three informational columns ignored by the importer: category, data_source,
source_code.
"""
from __future__ import annotations

import argparse
import csv
import io
import math
import re
import subprocess
import sys
import tempfile
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Iterable

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

IFCT_URL = (
    "https://raw.githubusercontent.com/nodef/ifct2017/"
    "b65621ddcf07115e7adba50809d4977402a9fd29/compositions/index.csv"
)
USDA_SR_URL = (
    "https://fdc.nal.usda.gov/fdc-datasets/"
    "FoodData_Central_sr_legacy_food_csv_2018-04.zip"
)

MICRO_COLUMNS = [
    "sodium_mg",
    "potassium_mg",
    "calcium_mg",
    "iron_mg",
    "magnesium_mg",
    "zinc_mg",
    "phosphorus_mg",
    "vitamin_c_mg",
    "vitamin_a_mcg",
    "vitamin_d_mcg",
    "vitamin_e_mg",
    "vitamin_k_mcg",
    "vitamin_b12_mcg",
    "folate_mcg",
    "thiamin_mg",
    "riboflavin_mg",
    "niacin_mg",
    "vitamin_b6_mg",
]

BASE_COLUMNS = [
    "name",
    "per_amount",
    "per_unit",
    "kcal",
    "kj",
    "protein",
    "carbs",
    "fat",
    "fiber",
    "sugar",
    "units",
    "density",
]
INFO_COLUMNS = ["category", "data_source", "source_code"]
HEADER = BASE_COLUMNS + MICRO_COLUMNS + INFO_COLUMNS

# IFCT column -> (output column, multiplier from raw grams).
# IFCT stores mass components in grams per 100 g and energy in kJ.
# Vitamin A is handled separately (retinol + beta-carotene equivalents / 12 to RAE).
IFCT_FISH_GROUPS = {
    "Marine Fish",
    "Fresh Water Fish and Shellfish",
    "Marine Shellfish",
    "Marine Mollusks",
}
IFCT_MICROS = {
    "na": ("sodium_mg", 1e3),
    "k": ("potassium_mg", 1e3),
    "ca": ("calcium_mg", 1e3),
    "fe": ("iron_mg", 1e3),
    "mg": ("magnesium_mg", 1e3),
    "zn": ("zinc_mg", 1e3),
    "p": ("phosphorus_mg", 1e3),
    "vitc": ("vitamin_c_mg", 1e3),
    "vitd": ("vitamin_d_mcg", 1e6),
    "vite": ("vitamin_e_mg", 1e3),
    "vitk": ("vitamin_k_mcg", 1e6),
    "folsum": ("folate_mcg", 1e6),
    "thia": ("thiamin_mg", 1e3),
    "ribf": ("riboflavin_mg", 1e3),
    "nia": ("niacin_mg", 1e3),
    "vitb6c": ("vitamin_b6_mg", 1e3),
    # IFCT 2017 did not analyse vitamin B12, so vitamin_b12_mcg stays blank.
}

IFCT_SKIP_GROUPS = {"Edible Oils and Fats"}
IFCT_SKIP_RE = [
    re.compile(r"^Brinjal \d+$", re.I),
    re.compile(r"^Chillies, green-\d+$", re.I),
    re.compile(r"^Arecanut", re.I),
    re.compile(r"^Betel leaves", re.I),
    re.compile(r"^Toddy$", re.I),
]
IFCT_RENAME = {
    "Brinjal - all varieties": "Brinjal (all varieties)",
    "Chillies, green - all varieties": "Green chillies (all varieties)",
}


def fmt(value: float | int | None, decimals: int = 4) -> str:
    if value is None:
        return ""
    try:
        v = float(value)
    except (TypeError, ValueError):
        return ""
    if not math.isfinite(v):
        return ""
    rounded = round(v, decimals)
    if rounded == 0:
        return "0"
    text = f"{rounded:.{decimals}f}".rstrip("0").rstrip(".")
    return text


def blank_row() -> dict[str, str]:
    return {col: "" for col in HEADER}


def row_from_app_csv(path: Path, category: str, source_label: str) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    with path.open(newline="", encoding="utf-8-sig") as fh:
        for raw in csv.DictReader(fh):
            row = blank_row()
            for col in BASE_COLUMNS + MICRO_COLUMNS:
                if col in raw:
                    row[col] = (raw.get(col) or "").strip()
            row["per_amount"] = row["per_amount"] or "100"
            row["per_unit"] = row["per_unit"] or "g"
            row["category"] = category
            row["data_source"] = source_label
            row["source_code"] = ""
            rows.append(row)
    return rows


def build_ifct(text: str) -> list[dict[str, str]]:
    reader = csv.DictReader(io.StringIO(text))
    out: list[dict[str, str]] = []
    for r in reader:
        name = (r.get("name") or "").strip()
        group = (r.get("grup") or "").strip()
        code = (r.get("code") or "").strip()
        if not name or group in IFCT_SKIP_GROUPS:
            continue
        if any(rx.search(name) for rx in IFCT_SKIP_RE):
            continue
        name = IFCT_RENAME.get(name, name)
        if name == "Cat fish":
            name = "Cat fish (marine)" if group == "Marine Fish" else "Cat fish (freshwater)"
        if name == "Crab":
            name = "Crab (marine)" if group == "Marine Shellfish" else "Crab (freshwater)"
        row = blank_row()
        row["name"] = name
        row["per_amount"] = "100"
        row["per_unit"] = "g"
        protein = float(r.get("protcnt") or 0)
        fat = float(r.get("fatce") or 0)
        available_carbs = float(r.get("choavldf") or 0)
        cho = float(r.get("cho") or 0)
        if available_carbs == 0 and cho > 0:
            # Lemon juice has choavldf = 0 in the mirror but 2.59 g available CHO.
            available_carbs = cho
        fiber = float(r.get("fibtg") or 0)
        sugar = float(r.get("fsugar") or 0)
        # IFCT 'choavldf' is available carbohydrate by difference; app carbs
        # follow the USDA / label convention of total carbohydrate incl. fiber.
        carbs = max(available_carbs + fiber, sugar)
        kj = float(r.get("enerc") or 0)
        atwater = 4 * protein + 4 * available_carbs + 9 * fat
        if kj > 0 and atwater > 20 and not (0.75 <= (kj / 4.184) / atwater <= 1.3):
            # Two IFCT rows carry an energy value that contradicts their
            # macros (chicken leg skinless, marine crab); use macro energy.
            kcal = atwater + 2 * fiber
            kj = kcal * 4.184
        else:
            kcal = kj / 4.184 if kj > 0 else atwater + 2 * fiber
        row["kcal"] = fmt(kcal, 1)
        row["kj"] = fmt(kj if kj > 0 else kcal * 4.184, 1)
        row["protein"] = fmt(protein, 2)
        row["carbs"] = fmt(carbs, 2)
        row["fat"] = fmt(fat, 2)
        row["fiber"] = fmt(fiber, 2)
        row["sugar"] = fmt(sugar, 2)
        # Vitamin A RAE = retinol + beta-carotene equivalents / 12.
        try:
            retinol = float(r.get("retol") or 0) * 1e6
            carotene_eq = float(r.get("cartbeq") or 0) * 1e6
            row["vitamin_a_mcg"] = fmt(retinol + carotene_eq / 12.0, 4)
        except ValueError:
            pass
        for raw_col, (out_col, factor) in IFCT_MICROS.items():
            val = r.get(raw_col)
            if val is None or val == "":
                continue
            try:
                raw = float(val)
            except ValueError:
                continue
            if raw_col == "vitb6c":
                # The mirror stores B6 for all fish/shellfish rows in mg, not g
                # (1000x too high); convert to the common gram basis first.
                if group in IFCT_FISH_GROUPS:
                    raw = raw / 1000.0
            value = raw * factor
            # Plausibility guards against isolated source anomalies.
            if raw_col == "vitb6c" and value > 2.0:
                continue
            if raw_col == "vitd" and value > 50.0 and group != "Mushrooms":
                continue
            row[out_col] = fmt(value, 4)
        row["category"] = group
        row["data_source"] = "IFCT 2017 (ICMR-NIN)"
        row["source_code"] = f"IFCT:{code}"
        out.append(row)
    return out


# Curated USDA SR Legacy selection: (fdc_id, clean name). Only generic foods
# that add global / B12 coverage beyond the Indian datasets.
USDA_ITEMS: list[tuple[int, str]] = [
    # Dairy
    (170894, "Greek yogurt (plain, nonfat)"),
    (170903, "Greek yogurt (plain, lowfat)"),
    (171304, "Greek yogurt (plain, whole milk)"),
    (173414, "Cheddar cheese"),
    (171244, "Mozzarella cheese (part-skim)"),
    (171247, "Parmesan cheese (grated)"),
    (173420, "Feta cheese"),
    (171251, "Swiss cheese"),
    (173417, "Cottage cheese (lowfat 1%)"),
    (173418, "Cream cheese"),
    (171257, "Sour cream"),
    (171269, "Milk (skim)"),
    (170872, "Milk (lowfat 1%)"),
    # Poultry, meat and seafood, cooked as eaten
    (171477, "Chicken breast (roasted, skinless)"),
    (172388, "Chicken thigh (roasted, skinless)"),
    (171793, "Ground beef (90% lean, cooked)"),
    (168634, "Beef sirloin steak (cooked, lean)"),
    (168240, "Pork loin chop (cooked, lean)"),
    (167712, "Bacon (cooked)"),
    (174314, "Lamb leg (roasted, lean)"),
    (174519, "Turkey breast (roasted)"),
    (175168, "Salmon (Atlantic, cooked)"),
    (175175, "Salmon (pink, canned, drained)"),
    (173709, "Tuna (light, canned in water, drained)"),
    (175180, "Shrimp (cooked)"),
    (175178, "Cod (Pacific, cooked)"),
    (175139, "Sardines (Atlantic, canned in oil, drained)"),
    (175120, "Mackerel (Atlantic, cooked)"),
    (175177, "Tilapia (cooked)"),
    # Plant proteins and legumes
    (172448, "Tofu (firm, calcium-set)"),
    (174272, "Tempeh"),
    (168411, "Edamame (cooked)"),
    (173757, "Chickpeas (cooked)"),
    (173735, "Black beans (cooked)"),
    (175194, "Kidney beans (cooked)"),
    (172421, "Lentils (cooked)"),
    (172446, "Soy milk (unfortified)"),
    (174289, "Hummus"),
    # Grains, pasta and breads
    (168917, "Quinoa (cooked)"),
    (169704, "Brown rice (cooked)"),
    (168878, "White rice (long-grain, cooked)"),
    (169737, "Pasta (cooked)"),
    (168910, "Whole-wheat pasta (cooked)"),
    (169700, "Couscous (cooked)"),
    (172688, "Whole-wheat bread"),
    (174899, "Bagel (plain)"),
    (167535, "Flour tortilla"),
    (173905, "Oatmeal (cooked in water)"),
    # Vegetables and fruit
    (170379, "Broccoli (raw)"),
    (168421, "Kale (raw)"),
    (168389, "Asparagus (raw)"),
    (169999, "Sweet corn (cooked)"),
    (169141, "Green beans (cooked)"),
    (171711, "Blueberries (raw)"),
    (168153, "Kiwi (green, raw)"),
    (171706, "Avocado (raw)"),
    (174673, "Grapefruit (raw)"),
    # Nuts, seeds and extras
    (170178, "Macadamia nuts (raw)"),
    (170569, "Brazil nuts (raw)"),
    (170182, "Pecans (raw)"),
    (170557, "Pumpkin seeds (roasted, unsalted)"),
    (168604, "Tahini"),
    (169661, "Maple syrup"),
    (171890, "Coffee (brewed, black)"),
]

# USDA nutrient id -> (output column, divisor). Amounts are already in the
# canonical app unit unless a fallback conversion is noted.
USDA_NUTRIENTS = {
    "1008": ("kcal", 1),
    "1062": ("kj", 1),
    "1003": ("protein", 1),
    "1004": ("fat", 1),
    "1005": ("carbs", 1),
    "1079": ("fiber", 1),
    "2000": ("sugar", 1),
    "1063": ("sugar_fallback", 1),
    "1093": ("sodium_mg", 1),
    "1092": ("potassium_mg", 1),
    "1087": ("calcium_mg", 1),
    "1089": ("iron_mg", 1),
    "1090": ("magnesium_mg", 1),
    "1095": ("zinc_mg", 1),
    "1091": ("phosphorus_mg", 1),
    "1162": ("vitamin_c_mg", 1),
    "1106": ("vitamin_a_mcg", 1),
    "1114": ("vitamin_d_mcg", 1),
    "1110": ("vitamin_d_iu", 1),
    "1109": ("vitamin_e_mg", 1),
    "1185": ("vitamin_k_mcg", 1),
    "1178": ("vitamin_b12_mcg", 1),
    "1177": ("folate_mcg", 1),
    "1165": ("thiamin_mg", 1),
    "1166": ("riboflavin_mg", 1),
    "1167": ("niacin_mg", 1),
    "1175": ("vitamin_b6_mg", 1),
}

UNIT_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bcup\b"), "cup"),
    (re.compile(r"\btbsp\b"), "tbsp"),
    (re.compile(r"\btsp\b"), "tsp"),
    (re.compile(r"\bslice\b"), "slice"),
    (re.compile(r"\bmedium\b"), "medium"),
    (re.compile(r"\blarge\b"), "large"),
    (re.compile(r"\bsmall\b"), "small"),
    (re.compile(r"\btortilla\b"), "tortilla"),
    (re.compile(r"\bbagel\b"), "bagel"),
    (re.compile(r"\bpita\b"), "pita"),
    (re.compile(r"\bcontainer\b"), "container"),
    (re.compile(r"\bcan\b"), "can"),
    (re.compile(r"\bfillet\b"), "fillet"),
    (re.compile(r"\bthigh\b"), "thigh"),
    (re.compile(r"\bchop\b"), "chop"),
    (re.compile(r"\bear\b"), "ear"),
    (re.compile(r"\bspear\b"), "spear"),
    (re.compile(r"\bfruit\b"), "piece"),
]

# Explicit clean units (household portions) for the curated USDA foods.
UNIT_OVERRIDES: dict[int, str] = {
    170894: "container=170",
    170903: "container=200",
    171304: "cup=245",
    171244: "cup=113",
    173414: "slice=28;cup=113",
    171247: "cup=100;tbsp=5",
    173420: "cup=150",
    171251: "slice=28;cup=108",
    173417: "cup=226",
    173418: "tbsp=15;cup=232",
    171257: "tbsp=12;cup=230",
    171269: "cup=245",
    170872: "cup=244",
    171477: "piece=86;cup=140",
    172388: "thigh=116",
    171793: "cup=135",
    168634: "serving=85",
    168240: "chop=146",
    167712: "slice=8",
    174314: "piece=218",
    174519: "serving=85",
    175168: "fillet=178",
    175175: "serving=85;can=315",
    173709: "can=165;cup=154",
    175180: "serving=85",
    175178: "fillet=90",
    175139: "can=92;cup=149",
    175120: "fillet=88",
    175177: "fillet=87",
    172448: "cup=252;block=324",
    174272: "cup=166",
    168411: "cup=155",
    173757: "cup=164",
    173735: "cup=172",
    175194: "cup=177",
    172421: "cup=198",
    172446: "cup=243",
    174289: "tbsp=15;cup=246",
    168917: "cup=185",
    169704: "cup=202",
    168878: "cup=158",
    169737: "cup=124",
    168910: "cup=117",
    169700: "cup=157",
    172688: "slice=32",
    174899: "bagel=99;medium=105",
    167535: "tortilla=49",
    173905: "cup=234",
    170379: "cup=91",
    168421: "cup=21",
    168389: "cup=134;spear=16",
    169999: "ear=103;cup=149",
    169141: "cup=125",
    171711: "cup=148",
    168153: "piece=69;cup=180",
    171706: "piece=136;cup=230",
    174673: "half=123;cup=230",
    170178: "cup=134",
    170569: "kernel=5;cup=133",
    170182: "cup=99",
    170557: "cup=129",
    168604: "tbsp=15",
    169661: "tbsp=20;cup=315",
    171890: "cup=237",
}


def fetch(url: str, cache_name: str) -> bytes:
    cache_dir = Path(tempfile.gettempdir()) / "fitness-food-library-cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / cache_name
    if target.exists() and target.stat().st_size > 0:
        return target.read_bytes()
    subprocess.run(
        ["curl", "-fsSL", "--retry", "2", "-A", "fitness-health-food-library/1.0", url, "-o", str(target)],
        check=True,
    )
    data = target.read_bytes()
    if not data:
        raise SystemExit(f"Download failed: {url}")
    return data


def auto_units(portions: list[dict[str, str]]) -> str:
    found: dict[str, float] = {}
    for p in portions:
        try:
            amount = float(p.get("amount") or 0)
            grams = float(p.get("gram_weight") or 0)
        except ValueError:
            continue
        if abs(amount - 1) > 1e-6 or not (3 <= grams <= 500):
            continue
        desc = f"{p.get('portion_description', '')} {p.get('modifier', '')}".strip().lower()
        if re.search(r"\b(dry|yields|mashed|pureed|chopped|diced|shredded|sliced|sections|crumbled|melted|cooked)\b", desc):
            continue
        for rx, unit in UNIT_RULES:
            if rx.search(desc) and unit not in found:
                found[unit] = grams
                break
        if len(found) >= 3:
            break
    if not found:
        return ""
    # Prefer intuitive piece/medium/slice/cup units; keep at most 2.
    priority = ["medium", "piece", "large", "small", "slice", "bagel", "tortilla", "pita", "ear", "fillet", "chop", "thigh", "can", "container", "cup", "tbsp", "tsp", "spear"]
    names = [n for n in priority if n in found][:2]
    return ";".join(f"{n}={fmt(found[n], 1)}" for n in names)


def build_usda(zip_bytes: bytes) -> list[dict[str, str]]:
    base = "FoodData_Central_sr_legacy_food_csv_2018-04/"
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        def read(name: str) -> list[dict[str, str]]:
            with zf.open(base + name) as fh:
                return list(csv.DictReader(io.TextIOWrapper(fh, encoding="utf-8-sig")))

        foods = {r["fdc_id"]: r for r in read("food.csv")}
        cats = {r["id"]: r["description"] for r in read("food_category.csv")}
        portions_map: dict[str, list[dict[str, str]]] = defaultdict(list)
        for p in read("food_portion.csv"):
            portions_map[p["fdc_id"]].append(p)
        wanted = {str(fid): clean for fid, clean in USDA_ITEMS}
        nutrients: dict[str, dict[str, float]] = defaultdict(dict)
        for r in read("food_nutrient.csv"):
            fid = r["fdc_id"]
            if fid not in wanted:
                continue
            nid = r["nutrient_id"]
            if nid not in USDA_NUTRIENTS:
                continue
            try:
                nutrients[fid][USDA_NUTRIENTS[nid][0]] = float(r["amount"])
            except (TypeError, ValueError):
                pass

    out: list[dict[str, str]] = []
    for fid, clean in USDA_ITEMS:
        key = str(fid)
        food = foods.get(key)
        if not food:
            raise SystemExit(f"Missing USDA food {key} ({clean})")
        n = nutrients.get(key, {})
        row = blank_row()
        row["name"] = clean
        row["per_amount"] = "100"
        row["per_unit"] = "g"
        kcal = n.get("kcal")
        protein = n.get("protein", 0.0)
        carbs = n.get("carbs", 0.0)
        fat = n.get("fat", 0.0)
        kj = n.get("kj")
        if kcal is None:
            if kj is not None:
                kcal = kj / 4.184
            else:
                kcal = 4 * protein + 4 * carbs + 9 * fat
        row["kcal"] = fmt(kcal, 1)
        row["kj"] = fmt(kj if kj is not None else kcal * 4.184, 1)
        row["protein"] = fmt(protein, 2)
        row["carbs"] = fmt(carbs, 2)
        row["fat"] = fmt(fat, 2)
        row["fiber"] = fmt(n.get("fiber", 0.0), 2)
        sugar = n.get("sugar", n.get("sugar_fallback"))
        row["sugar"] = fmt(sugar if sugar is not None else 0.0, 2)
        for col in MICRO_COLUMNS:
            if col in n:
                row[col] = fmt(n[col], 4)
        if "vitamin_d_mcg" not in n and "vitamin_d_iu" in n:
            row["vitamin_d_mcg"] = fmt(n["vitamin_d_iu"] / 40.0, 4)
        row["units"] = UNIT_OVERRIDES.get(fid) or auto_units(portions_map.get(key, []))
        row["category"] = cats.get(food.get("food_category_id", ""), "Food")
        row["data_source"] = "USDA FoodData Central SR Legacy"
        row["source_code"] = f"USDA:{fid}"
        out.append(row)
    return out


def write_csv(path: Path, rows: Iterable[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=HEADER, extrasaction="ignore", lineterminator="\n")
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ifct-csv", type=Path, help="Use a local IFCT index.csv instead of downloading")
    parser.add_argument("--usda-zip", type=Path, help="Use a local USDA SR Legacy CSV zip instead of downloading")
    args = parser.parse_args()

    ifct_text = args.ifct_csv.read_text(encoding="utf-8") if args.ifct_csv else fetch(IFCT_URL, "ifct-index.csv").decode("utf-8")
    usda_zip = args.usda_zip.read_bytes() if args.usda_zip else fetch(USDA_SR_URL, "usda-sr-legacy.zip")

    existing_foods = row_from_app_csv(DATA / "foods.csv", "Indian dishes", "Existing curated (Indian dishes)")
    existing_staples = row_from_app_csv(DATA / "staples.csv", "Staples and pantry", "Existing curated (staples)")
    ifct = build_ifct(ifct_text)
    usda = build_usda(usda_zip)

    write_csv(DATA / "ifct-2017.csv", ifct)
    write_csv(DATA / "usda-global.csv", usda)

    combined: list[dict[str, str]] = []
    seen: set[str] = set()
    for row in [*existing_foods, *existing_staples, *ifct, *usda]:
        key = row["name"].strip().lower()
        if key in seen:
            continue
        seen.add(key)
        combined.append(row)
    write_csv(DATA / "food-library.csv", combined)

    print(
        f"ifct-2017.csv: {len(ifct)} rows; usda-global.csv: {len(usda)} rows; "
        f"food-library.csv: {len(combined)} rows "
        f"(existing {len(existing_foods) + len(existing_staples)}, IFCT+USDA unique {sum(1 for r in combined if r['data_source'].startswith(('IFCT', 'USDA')))})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
