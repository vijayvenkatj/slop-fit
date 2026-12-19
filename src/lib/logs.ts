import type { Meal } from './dates';
import type { Nutrients } from './nutrition';

export interface LogEntry {
  id?: number;
  date: string;
  meal: Meal;
  itemType: 'food' | 'recipe';
  itemId: number | null;
  name: string;
  amount: number;
  unit: string;
  grams: number;
  nutrients: Nutrients;
  createdAt?: string;
}

export interface Targets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  micros: Record<string, number>;
}
