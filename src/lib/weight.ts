import { addDaysKey, daysBetween, parseDateKey, dateKey } from './dates';
import { formatWeight } from './nutrition';

export const LB_PER_KG = 2.2046226218;

export type WeightDisplayUnit = 'kg' | 'lb';
export type LengthDisplayUnit = 'cm' | 'in';

export interface WeightEntry {
  date: string;
  kg: number;
}

export function kgToDisplay(kg: number, unit: WeightDisplayUnit): number {
  return unit === 'lb' ? kg * LB_PER_KG : kg;
}

export function displayToKg(value: number, unit: WeightDisplayUnit): number {
  return unit === 'lb' ? value / LB_PER_KG : value;
}

export function formatDisplayWeight(kg: number, unit: WeightDisplayUnit): string {
  return formatWeight(kgToDisplay(kg, unit));
}

export function roundDisplayWeight(kg: number, unit: WeightDisplayUnit): number {
  return Math.round(kgToDisplay(kg, unit) * 10) / 10;
}

export function cmToInches(cm: number): number {
  return cm / 2.54;
}

export function inchesToCm(inches: number): number {
  return inches * 2.54;
}

export function cmToDisplay(cm: number, unit: LengthDisplayUnit): number {
  return unit === 'in' ? cmToInches(cm) : cm;
}

export function displayToCm(value: number, unit: LengthDisplayUnit): number {
  return unit === 'in' ? inchesToCm(value) : value;
}

export function formatDisplayLength(cm: number, unit: LengthDisplayUnit): string {
  const v = cmToDisplay(cm, unit);
  const rounded = Math.round(v * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export type WeightRange = '7' | '30' | '90' | 'all';

export interface TrendPoint {
  date: string;
  kg: number;
  trend: number;
}

export interface WeightSeries {
  points: TrendPoint[];
  latest: TrendPoint | null;
  changeKg: number | null;
  perWeekKg: number | null;
  days: number;
}

/**
 * A1: raw points plus a 7-day trailing average trend line, over 7/30/90/all days ending today.
 */
export function weightSeries(weights: WeightEntry[], range: WeightRange, today: string): WeightSeries {
  const sorted = [...weights]
    .filter((w) => Number.isFinite(w.kg))
    .sort((a, b) => a.date.localeCompare(b.date));
  const inRange = sorted.filter((w) => {
    if (w.date > today) return false;
    if (range === 'all') return true;
    const diff = daysBetween(w.date, today);
    return diff >= 0 && diff < Number(range);
  });
  const points: TrendPoint[] = inRange.map((w, i) => {
    // trailing 7 calendar days inclusive of this point's date
    const start = addDaysKey(w.date, -6);
    const window = inRange.slice(0, i + 1).filter((p) => p.date >= start && p.date <= w.date);
    const mean = window.reduce((s, p) => s + p.kg, 0) / window.length;
    return { date: w.date, kg: w.kg, trend: mean };
  });
  if (points.length === 0) {
    return { points: [], latest: null, changeKg: null, perWeekKg: null, days: 0 };
  }
  const first = points[0];
  const last = points[points.length - 1];
  const changeKg = last.kg - first.kg;
  let perWeekKg: number | null = null;
  const spanDays = daysBetween(first.date, last.date);
  if (spanDays > 0) {
    perWeekKg = (changeKg / spanDays) * 7;
  }
  return {
    points,
    latest: last,
    changeKg: points.length > 1 ? changeKg : null,
    perWeekKg,
    days: spanDays,
  };
}

export function latestTrend(weights: WeightEntry[], today: string): number | null {
  const series = weightSeries(weights, 'all', today);
  if (!series.points.length) return null;
  return series.points[series.points.length - 1].trend;
}

export function formatSigned(value: number, decimals = 1): string {
  const rounded = Math.round(value * 10 ** decimals) / 10 ** decimals;
  const abs = Math.abs(rounded).toFixed(decimals);
  if (rounded === 0) return (0).toFixed(decimals) === '0.0' ? '0' : '0';
  return `${rounded > 0 ? '+' : '−'}${decimals === 0 ? String(Math.abs(rounded)) : abs}`;
}

/** Local date helpers used for tests. */
export function dateRangeKeys(end: string, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) out.push(addDaysKey(end, -i));
  return out;
}

export function dateFromTime(t: number): string {
  return dateKey(new Date(t));
}

export function parseEntryDate(key: string): Date {
  return parseDateKey(key);
}

export const BODY_MEASUREMENT_FIELDS = [
  { key: 'waist', name: 'Waist' },
  { key: 'chest', name: 'Chest' },
  { key: 'arm', name: 'Arm' },
  { key: 'hip', name: 'Hip' },
  { key: 'thigh', name: 'Thigh' },
  { key: 'neck', name: 'Neck' },
  { key: 'bodyFat', name: 'Body fat' },
] as const;
export type MeasurementKey = (typeof BODY_MEASUREMENT_FIELDS)[number]['key'];
export type Measurements = Partial<Record<MeasurementKey, number>>;
