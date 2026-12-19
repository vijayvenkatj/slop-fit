import { emptyNutrients, scaleNutrients, scaleNutrientsBy, sumNutrients, type Nutrients } from './nutrition';
import type { CustomUnit } from './units';
import type { Food, LibraryItem, Recipe, RecipeItem } from './foods';

export interface RecipeTotals {
  total: Nutrients;
  totalGrams: number;
  basisGrams: number;
  per100: Nutrients;
  units: CustomUnit[];
  perPortion: Nutrients | null;
  portionGrams: number | null;
}

/** R2 + R3: totals from ingredients; cooked weight and portions become units. */
export function computeRecipe(recipe: Pick<Recipe, 'items' | 'portions' | 'cookedWeight'>): RecipeTotals {
  const total = sumNutrients(recipe.items.map((it) => scaleNutrients(it.per100, it.grams)));
  const totalGrams = recipe.items.reduce((sum, it) => sum + (Number.isFinite(it.grams) ? it.grams : 0), 0);
  const cooked = recipe.cookedWeight;
  const basisGrams = cooked && cooked > 0 ? cooked : totalGrams;
  const per100 = basisGrams > 0 ? scaleNutrientsBy(total, 100 / basisGrams) : emptyNutrients();
  const units: CustomUnit[] = [];
  let portionGrams: number | null = null;
  let perPortion: Nutrients | null = null;
  if (recipe.portions && recipe.portions > 0 && basisGrams > 0) {
    portionGrams = basisGrams / recipe.portions;
    perPortion = scaleNutrientsBy(total, 1 / recipe.portions);
    units.push({ name: 'portion', grams: portionGrams });
  }
  return { total, totalGrams, basisGrams, per100, units, perPortion, portionGrams };
}

export function recipeToFood(recipe: Recipe): Food {
  const totals = computeRecipe(recipe);
  return {
    id: recipe.id,
    name: recipe.name,
    kcal: totals.per100.kcal,
    protein: totals.per100.protein,
    carbs: totals.per100.carbs,
    fat: totals.per100.fat,
    fiber: totals.per100.fiber ?? 0,
    sugar: totals.per100.sugar ?? 0,
    micros: totals.per100.micros,
    customUnits: totals.units,
    density: null,
    source: 'Custom',
  };
}

export function recipeToLibraryItem(recipe: Recipe): LibraryItem {
  const food = recipeToFood(recipe);
  return {
    kind: 'recipe',
    id: recipe.id ?? 0,
    name: recipe.name,
    kcal: food.kcal,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    source: 'Recipe',
    units: food.customUnits,
    density: null,
  };
}

export function itemFromFood(food: Food, amount: number, unit: string, grams: number): RecipeItem {
  return {
    itemType: 'food',
    itemId: food.id ?? null,
    name: food.name,
    amount,
    unit,
    grams,
    per100: {
      kcal: food.kcal,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat,
      fiber: food.fiber,
      sugar: food.sugar,
      micros: food.micros,
    },
  };
}

export function itemFromRecipe(recipe: Recipe, amount: number, unit: string, grams: number): RecipeItem {
  const totals = computeRecipe(recipe);
  return {
    itemType: 'recipe',
    itemId: recipe.id ?? null,
    name: recipe.name,
    amount,
    unit,
    grams,
    per100: totals.per100,
  };
}

export function removeRecipeItem(items: RecipeItem[], index: number): RecipeItem[] {
  return items.filter((_, i) => i !== index);
}

export function updateRecipeItemAmount(
  items: RecipeItem[],
  index: number,
  amount: number,
  unit: string,
  grams: number,
): RecipeItem[] {
  return items.map((it, i) => (i === index ? { ...it, amount, unit, grams } : it));
}
