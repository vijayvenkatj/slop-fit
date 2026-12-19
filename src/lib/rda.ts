import type { Targets } from './logs';

/**
 * Default daily targets: standard adult RDA / Daily Values.
 * Macro kcal: 50*4 + 275*4 + 78*9 = 2,002 kcal, rounded to a 2,000 kcal reference.
 */
export const RDA_TARGETS: Targets = {
  kcal: 2000,
  protein: 50,
  carbs: 275,
  fat: 78,
  micros: {
    sodium: 2300,
    potassium: 4700,
    calcium: 1300,
    iron: 18,
    magnesium: 420,
    zinc: 11,
    phosphorus: 1250,
    vitamin_c: 90,
    vitamin_a: 900,
    vitamin_d: 20,
    vitamin_e: 15,
    vitamin_k: 120,
    vitamin_b12: 2.4,
    folate: 400,
    thiamin: 1.2,
    riboflavin: 1.3,
    niacin: 16,
    vitamin_b6: 1.7,
  },
};

export function rdaTargets(): Targets {
  return { ...RDA_TARGETS, micros: { ...RDA_TARGETS.micros } };
}
