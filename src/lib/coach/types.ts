export type Sex = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active';
export type PhaseMode = 'cut' | 'psmf' | 'diet_break' | 'maintain' | 'gain' | 'manual';
export type StepMode = 'live' | 'next' | 'off';
export type RateUnit = 'kg' | 'percent';
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type CheckinDecision = 'use' | 'keep' | null;

export interface TrainingHistoryEntry {
  from: string;
  weekdays: number;
  pct: number;
  kcal: number | null;
}

export interface Profile {
  sex: Sex;
  birthYear: number;
  heightCm: number;
  activity: ActivityLevel;
  checkinWeekday: number;
  kcalPerKg: number;
  kcalPerStepKg: number;
  advancedDiets: boolean;
  stepGoal: number;
  bodyFatPct?: number | null;
  trainingWeekdays?: number;
  trainingShiftPct?: number;
  trainingShiftKcal?: number | null;
  trainingHistory?: TrainingHistoryEntry[];
}

export interface PhaseOverrides {
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

export interface ManualTargets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface PhaseParams {
  rateType?: RateUnit;
  rate?: number;
  proteinPerKg?: number;
  fatPerKg?: number;
  psmfProteinPerKg?: number;
  psmfCarbCap?: number;
  psmfFatCap?: number;
  psmfRefeedFatCap?: number;
  refeedDays?: number[];
  refeedCount?: number;
  stepMode?: StepMode;
  plannedSteps?: number | null;
  bodyFatPct?: number | null;
  overrides?: PhaseOverrides;
  manual?: ManualTargets;
  micros?: Record<string, number>;
  goalWeightKg?: number | null;
  cycling?: boolean;
  cyclingFrom?: string;
  cyclingPrev?: boolean;
}

export interface Phase {
  id?: number;
  planId?: number;
  position: number;
  mode: PhaseMode;
  startDate: string;
  endWeeks: number | null;
  endWeightKg: number | null;
  endDate: string | null;
  params: PhaseParams;
}

export interface Plan {
  id?: number;
  name: string;
  active: boolean;
  createdAt?: string;
  phases: Phase[];
}

export interface ProposedTargets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface CheckinTrainingSplit {
  trainingMask: number;
  nTrain: number;
  nRest: number;
  avgOld: number;
  avgNew: number;
  trainOld: ProposedTargets;
  trainNew: ProposedTargets;
  restOld: ProposedTargets;
  restNew: ProposedTargets;
}

export interface CheckinProposal {
  fromDate: string;
  toDate: string;
  trendChangeKg: number | null;
  onPlan: boolean | null;
  aimRateKg: number | null;
  daysLogged: number;
  weighIns: number;
  avgEatenKcal: number | null;
  burnOld: number | null;
  burnNew: number;
  burnChange: number | null;
  burnReason: string;
  confidence: ConfidenceLevel;
  countedDays: number;
  weighIns28: number;
  oldTargets: ProposedTargets | null;
  newTargets: ProposedTargets;
  nextPhaseNews: string | null;
  aimText: string | null;
  burnText: string;
  nextStepText: string | null;
  oldKcalText: string | null;
  stepsLastWeekAvg: number | null;
  stepsPrevWeekAvg: number | null;
  noWeighIns: boolean;
  trainKcal?: number | null;
  restKcal?: number | null;
  nTrain?: number | null;
  split?: CheckinTrainingSplit | null;
}

export interface CheckinApplied {
  appliedFrom: string;
  eUsed: number | null;
  targets?: ProposedTargets;
}

export interface CheckinRecord {
  date: string;
  eFormula: number | null;
  eObserved: number | null;
  eUsed: number | null;
  confidence: ConfidenceLevel | null;
  countedDays: number | null;
  weighIns: number | null;
  trendStart: number | null;
  trendEnd: number | null;
  proposed: CheckinProposal | null;
  decision: CheckinDecision | string | null;
  applied: CheckinApplied | null;
}

export interface DayFlag {
  date: string;
  incomplete: boolean;
}

export interface StepEntry {
  date: string;
  count: number;
  source: 'health_connect' | 'manual';
}

export interface DayTypeEntry {
  date: string;
  type: 'training' | 'rest';
  createdAt?: string;
}

export interface CoachTablesData {
  profile: Profile;
  plans: Plan[];
  checkins: CheckinRecord[];
  dayFlags: DayFlag[];
  steps: StepEntry[];
  dayTypes: DayTypeEntry[];
}
