import { computeRecipe, itemFromFood, recipeToFood, removeRecipeItem, updateRecipeItemAmount } from '../recipes';
import type { Food, RecipeItem } from '../foods';

function food(name: string, kcal: number, protein = 0, carbs = 0, fat = 0): Food {
  return {
    id: 1,
    name,
    kcal,
    protein,
    carbs,
    fat,
    fiber: 0,
    sugar: 0,
    micros: { iron: 2 },
    customUnits: [],
    density: null,
    source: 'Custom',
  };
}

function item(f: Food, grams: number): RecipeItem {
  return {
    itemType: 'food',
    itemId: f.id ?? null,
    name: f.name,
    amount: grams,
    unit: 'g',
    grams,
    per100: {
      kcal: f.kcal,
      protein: f.protein,
      carbs: f.carbs,
      fat: f.fat,
      fiber: f.fiber,
      micros: f.micros,
    },
  };
}

describe('recipes (R1-R4)', () => {
  it('calculates totals and per 100 g from ingredients', () => {
    const dal = food('Toor dal (raw)', 343, 22.3, 57.6, 1.7);
    const ghee = food('Ghee', 900, 0, 0, 100);
    // 200 g dal + 22.5 g ghee
    const totals = computeRecipe({
      items: [item(dal, 200), item(ghee, 22.5)],
      portions: null,
      cookedWeight: null,
    });
    expect(totals.totalGrams).toBe(222.5);
    expect(totals.total.kcal).toBeCloseTo(686 + 202.5);
    expect(totals.per100.kcal).toBeCloseTo((686 + 202.5) / 222.5 * 100);
    expect(totals.total.micros.iron).toBeCloseTo(4 + 0.45);
    expect(totals.units).toEqual([]);
  });

  it('turns cooked weight and portions into units (R2)', () => {
    const a = food('A', 100, 10, 0, 0);
    const totals = computeRecipe({
      items: [item(a, 900)],
      cookedWeight: 900,
      portions: 4,
    });
    expect(totals.basisGrams).toBe(900);
    expect(totals.per100.kcal).toBeCloseTo(100);
    expect(totals.units).toEqual([{ name: 'portion', grams: 225 }]);
    expect(totals.perPortion?.kcal).toBeCloseTo(225);
    expect(totals.portionGrams).toBe(225);
  });

  it('uses cooked weight as the density basis when different from raw weight', () => {
    const a = food('A', 100, 0, 0, 0);
    const totals = computeRecipe({
      items: [item(a, 500)],
      cookedWeight: 400,
      portions: 2,
    });
    expect(totals.total.kcal).toBeCloseTo(500);
    expect(totals.per100.kcal).toBeCloseTo(125);
    expect(totals.units).toEqual([{ name: 'portion', grams: 200 }]);
    expect(totals.perPortion?.kcal).toBeCloseTo(250);
  });

  it('uses ingredient weight for portions when no cooked weight is set', () => {
    const a = food('A', 200, 0, 0, 0);
    const totals = computeRecipe({ items: [item(a, 600)], cookedWeight: null, portions: 3 });
    expect(totals.units).toEqual([{ name: 'portion', grams: 200 }]);
    expect(totals.perPortion?.kcal).toBeCloseTo(400);
  });

  it('serves a recipe as a food and as an ingredient in another recipe (R4)', () => {
    const a = food('A', 300, 10, 20, 5);
    const recipe = {
      id: 42,
      name: 'Dal tadka',
      portions: 4,
      cookedWeight: 900,
      items: [item(a, 900)],
    };
    const asFood = recipeToFood(recipe);
    expect(asFood.kcal).toBeCloseTo(300);
    expect(asFood.customUnits).toEqual([{ name: 'portion', grams: 225 }]);
    expect(asFood.micros.iron).toBeCloseTo(2);

    const outer = computeRecipe({ items: [item(asFood, 200)], portions: null, cookedWeight: null });
    expect(outer.total.kcal).toBeCloseTo(600);
  });

  it('removes and updates ingredients', () => {
    const a = food('A', 100, 0, 0, 0);
    const b = food('B', 200, 0, 0, 0);
    const items = [itemFromFood(a, 100, 'g', 100), itemFromFood(b, 100, 'g', 100)];
    expect(removeRecipeItem(items, 0).map((i) => i.name)).toEqual(['B']);
    const updated = updateRecipeItemAmount(items, 1, 1, 'portion', 200);
    expect(updated[1].grams).toBe(200);
    expect(updated[1].unit).toBe('portion');
  });
});
