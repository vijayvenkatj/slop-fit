import type { LiftPreferences } from './types';

// Copied from design/v4-muscles.json: main muscle per exercise. Unknown exercises are "Not set".
export const MUSCLE_GROUPS = {
  "Chest": [
    "Bench Press (Barbell)",
    "Bench Press (Dumbbell)",
    "Bench Press (Smith Machine)",
    "Butterfly (Pec Deck)",
    "Cable Fly Crossovers",
    "Chest Dip",
    "Chest Dip (Weighted)",
    "Chest Fly (Machine)",
    "Chest Press (Machine)",
    "Decline Push Up",
    "Incline Bench Press (Barbell)",
    "Incline Bench Press (Dumbbell)",
    "Incline Bench Press (Smith Machine)",
    "Incline Chest Press (Machine)",
    "Low Cable Fly Crossovers",
    "Push Up",
    "Push Up (Weighted)",
    "Single Arm Cable Crossover",
  ],
  "Back": [
    "Back Extension (Hyperextension)",
    "Back Extension (Weighted Hyperextension)",
    "Bent Over Row (Barbell)",
    "Bent Over Row (Smith Machine)",
    "Cable Row V",
    "Chest Supported Barbell Row",
    "Chest Supported Incline Row (Dumbbell)",
    "Chest Supported T Bar Row",
    "Chin Up",
    "Chin Up (Weighted)",
    "Deadlift (Barbell)",
    "Deadlift (Dumbbell)",
    "Inverted Row",
    "Lat Pulldown (Cable)",
    "Lat Pulldown (Machine)",
    "Lat Pulldown - Close Grip (Cable)",
    "Pull Up",
    "Pull Up (Assisted)",
    "Pull Up (Weighted)",
    "Seated Cable Row - Bar Grip",
    "Seated Cable Row - V Grip (Cable)",
    "Seated Row (Machine)",
    "Shrug (Barbell)",
    "Shrug (Dumbbell)",
    "Single Arm Cable Row",
    "Single Arm Lat Pulldown",
    "T Bar Row",
  ],
  "Shoulders": [
    "Face Pull",
    "Front Raise (Barbell)",
    "Front Raise (Dumbbell)",
    "Lateral Raise (Cable)",
    "Lateral Raise (Dumbbell)",
    "Overhead Press (Barbell)",
    "Overhead Press (Smith Machine)",
    "Pike Pushup",
    "Rear Delt Reverse Fly (Machine)",
    "Seated Lateral Raise (Dumbbell)",
    "Seated Overhead Press (Barbell)",
    "Seated Shoulder Press (Machine)",
    "Shoulder Press (Dumbbell)",
  ],
  "Biceps": [
    "Behind the Back Curl (Cable)",
    "Bicep Curl (Barbell)",
    "Bicep Curl (Cable)",
    "Bicep Curl (Dumbbell)",
    "Concentration Curl",
    "Cross Body Hammer Curl",
    "EZ Bar Biceps Curl",
    "Hammer Curl (Cable)",
    "Hammer Curl (Dumbbell)",
    "Preacher Curl (Barbell)",
    "Preacher Curl (Dumbbell)",
    "Preacher Curl (Machine)",
    "Rope Cable Curl",
    "Seated Incline Curl (Dumbbell)",
    "Seated Incline Hammer Curl (Dumbbell)",
    "Single Arm Curl (Cable)",
    "Spider Curl (Barbell)",
  ],
  "Triceps": [
    "Bench Dip",
    "Diamond Push Up",
    "Overhead Triceps Extension (Cable)",
    "Single Arm Tricep Extension (Dumbbell)",
    "Single Arm Triceps Pushdown (Cable)",
    "Skullcrusher (Barbell)",
    "Skullcrusher (Dumbbell)",
    "Triceps Dip",
    "Triceps Dip (Assisted)",
    "Triceps Extension (Cable)",
    "Triceps Extension (Dumbbell)",
    "Triceps Kickback (Cable)",
    "Triceps Kickback (Dumbbell)",
    "Triceps Pressdown",
    "Triceps Pushdown",
    "Triceps Rope Pushdown",
  ],
  "Forearms": [
    "Behind the Back Wrist Curl (Barbell)",
    "Dead Hang",
    "Farmers Walk",
    "Forearms Dumbell Hold",
    "Reverse Curl (Barbell)",
    "Reverse Curl (Cable)",
    "Seated Palms Up Wrist Curl",
    "Seated Wrist Extension (Barbell)",
    "Single Arm Dumbell Holds",
    "Wrist Roller",
  ],
  "Quads": [
    "Bulgarian Split Squat (Dumbbell)",
    "Goblet Squat",
    "Hack Squat (Machine)",
    "Leg Extension (Machine)",
    "Leg Press (Machine)",
    "Leg Press Horizontal (Machine)",
    "Pause Squat (Barbell)",
    "Squat (Barbell)",
    "Squat (Bodyweight)",
    "Squat (Dumbbell)",
    "Squat (Smith Machine)",
  ],
  "Hamstrings": [
    "Lying Leg Curl (Machine)",
    "Romanian Deadlift (Barbell)",
    "Seated Leg Curl (Machine)",
  ],
  "Hips": [
    "Hip Abduction (Machine)",
    "Hip Adduction (Machine)",
  ],
  "Calves": [
    "Calf Press (Machine)",
    "Single Leg Standing Calf Raise (Barbell)",
    "Single Leg Standing Calf Raise (Dumbbell)",
  ],
  "Abs": [
    "Bicycle Crunch",
    "Cable Crunch",
    "Crunch",
    "Decline Crunch",
    "Decline Crunch (Weighted)",
    "Hanging Knee Raise",
    "Hanging Leg Raise",
    "Hanging Oblique",
    "Hollow Rock",
    "Incline Body Hold",
    "Leg Raise Parallel Bars",
    "Lying Leg Raise",
    "Plank",
    "Russian Twist (Bodyweight)",
    "Russian Twist (Weighted)",
    "Side Plank",
    "Sit Up",
    "Torso Rotation",
    "V Up",
  ],
  "Not counted": [
    "Stretching",
    "Warm Up",
  ],
} as const;

export type MuscleGroup = keyof typeof MUSCLE_GROUPS;
export type CountedMuscle = Exclude<MuscleGroup, 'Not counted'>;

export const NOT_COUNTED_MUSCLE = 'Not counted' as const;
export const NOT_SET_MUSCLE = 'Not set' as const;

export const MUSCLE_NAMES = [
  "Chest",
  "Back",
  "Shoulders",
  "Biceps",
  "Triceps",
  "Forearms",
  "Quads",
  "Hamstrings",
  "Hips",
  "Calves",
  "Abs",
] as const satisfies readonly CountedMuscle[];

export type MuscleOverrides = Readonly<Record<string, string | null | undefined>>;

const MUSCLE_BY_EXERCISE: Readonly<Record<string, MuscleGroup>> = (() => {
  const map: Record<string, MuscleGroup> = {};
  for (const [muscle, exercises] of Object.entries(MUSCLE_GROUPS) as [MuscleGroup, readonly string[]][]) {
    for (const exercise of exercises) map[exercise] = muscle;
  }
  return map;
})();

export function defaultMuscleForExercise(exercise: string): MuscleGroup | typeof NOT_SET_MUSCLE {
  if (!Object.prototype.hasOwnProperty.call(MUSCLE_BY_EXERCISE, exercise)) return NOT_SET_MUSCLE;
  return MUSCLE_BY_EXERCISE[exercise];
}

export function isNotCountedMuscle(muscle: string): boolean {
  return muscle === NOT_COUNTED_MUSCLE || muscle === "Don't count";
}

export function muscleForExercise(exercise: string, overrides?: MuscleOverrides): string {
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, exercise)) {
    const override = overrides[exercise];
    if (typeof override === 'string') {
      const trimmed = override.trim();
      if (trimmed) return isNotCountedMuscle(trimmed) ? NOT_COUNTED_MUSCLE : trimmed;
    }
  }
  return defaultMuscleForExercise(exercise);
}

export function muscleOverridesFromPrefs(prefs?: readonly LiftPreferences[]): MuscleOverrides {
  const overrides: Record<string, string | null> = {};
  if (!prefs) return overrides;
  for (const pref of prefs) {
    if (pref.muscle === null || pref.muscle === undefined) continue;
    Object.defineProperty(overrides, pref.exercise, {
      value: pref.muscle,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return overrides;
}

