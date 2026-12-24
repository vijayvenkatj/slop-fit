export const MIGRATION_1 = `
CREATE TABLE IF NOT EXISTS foods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  kcal REAL NOT NULL DEFAULT 0,
  protein REAL NOT NULL DEFAULT 0,
  carbs REAL NOT NULL DEFAULT 0,
  fat REAL NOT NULL DEFAULT 0,
  fiber REAL NOT NULL DEFAULT 0,
  sugar REAL NOT NULL DEFAULT 0,
  micros_json TEXT NOT NULL DEFAULT '{}',
  units_json TEXT NOT NULL DEFAULT '[]',
  density REAL,
  source TEXT NOT NULL DEFAULT 'Custom',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  portions REAL,
  cooked_weight REAL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recipe_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL,
  item_id INTEGER,
  name TEXT NOT NULL,
  amount REAL NOT NULL,
  unit TEXT NOT NULL,
  grams REAL NOT NULL,
  per100_json TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS food_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  meal TEXT NOT NULL,
  item_type TEXT NOT NULL,
  item_id INTEGER,
  name TEXT NOT NULL,
  amount REAL NOT NULL,
  unit TEXT NOT NULL,
  grams REAL NOT NULL,
  nutrients_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_food_log_date ON food_log(date);
CREATE TABLE IF NOT EXISTS weights (
  date TEXT PRIMARY KEY,
  kg REAL NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS measurements (
  date TEXT PRIMARY KEY,
  waist REAL,
  chest REAL,
  arm REAL,
  hip REAL,
  thigh REAL,
  neck REAL,
  body_fat REAL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS targets (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  kcal REAL NOT NULL,
  protein REAL NOT NULL,
  carbs REAL NOT NULL,
  fat REAL NOT NULL,
  micros_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export const MIGRATION_3 = `
CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sex TEXT NOT NULL DEFAULT 'male',
  birth_year INTEGER NOT NULL DEFAULT 1998,
  height_cm REAL NOT NULL DEFAULT 175,
  activity TEXT NOT NULL DEFAULT 'light',
  checkin_weekday INTEGER NOT NULL DEFAULT 1,
  kcal_per_kg REAL NOT NULL DEFAULT 7700,
  kcal_per_step_kg REAL NOT NULL DEFAULT 0.0005,
  advanced_diets INTEGER NOT NULL DEFAULT 0,
  step_goal INTEGER NOT NULL DEFAULT 10000,
  body_fat REAL
);
INSERT OR IGNORE INTO profile (id) VALUES (1);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS phases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_weeks REAL,
  end_weight_kg REAL,
  end_date TEXT,
  params_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_phases_plan ON phases(plan_id, position);
CREATE TABLE IF NOT EXISTS checkins (
  date TEXT PRIMARY KEY,
  e_formula REAL,
  e_observed REAL,
  e_used REAL,
  confidence TEXT,
  counted_days INTEGER,
  weigh_ins INTEGER,
  trend_start REAL,
  trend_end REAL,
  proposed_json TEXT NOT NULL DEFAULT '{}',
  decision TEXT,
  applied_json TEXT
);
CREATE TABLE IF NOT EXISTS day_flags (
  date TEXT PRIMARY KEY,
  incomplete INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS steps (
  date TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  updated_at TEXT NOT NULL
);
`;

export const MIGRATION_4 = `
ALTER TABLE profile ADD COLUMN training_weekdays INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profile ADD COLUMN training_shift_pct REAL NOT NULL DEFAULT 10;
ALTER TABLE profile ADD COLUMN training_shift_kcal REAL;
CREATE TABLE IF NOT EXISTS day_types (
  date TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export const MIGRATION_5 = `
CREATE TABLE IF NOT EXISTS workout_sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workout TEXT NOT NULL,
  workout_title TEXT NOT NULL DEFAULT '',
  ended TEXT,
  exercise TEXT NOT NULL,
  set_index INTEGER,
  set_type TEXT NOT NULL DEFAULT 'normal',
  weight_kg REAL,
  reps INTEGER,
  seconds INTEGER,
  distance_km REAL,
  rpe REAL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_workout_sets_exercise_workout ON workout_sets(exercise, workout);
CREATE TABLE IF NOT EXISTS lift_sessions (
  exercise TEXT NOT NULL,
  workout TEXT NOT NULL,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  score REAL,
  weight_kg REAL,
  reps INTEGER,
  seconds INTEGER,
  sets INTEGER NOT NULL,
  hard_sets INTEGER NOT NULL,
  body_kg REAL,
  PRIMARY KEY (exercise, workout)
);
CREATE INDEX IF NOT EXISTS idx_lift_sessions_date ON lift_sessions(date);
CREATE TABLE IF NOT EXISTS lift_prefs (
  exercise TEXT PRIMARY KEY,
  pin_order INTEGER,
  muscle TEXT
);
INSERT OR IGNORE INTO lift_prefs (exercise, pin_order, muscle) VALUES
  ('Bench Press (Barbell)', 0, NULL),
  ('Squat (Barbell)', 1, NULL),
  ('Bent Over Row (Barbell)', 2, NULL),
  ('Pull Up (Weighted)', 3, NULL);
`;

export const MIGRATIONS: { version: number; sql: string }[] = [
  { version: 1, sql: MIGRATION_1 },
  // Version 2 seeds RDA default targets / fills missing micro defaults in database.ts.
  { version: 2, sql: 'SELECT 1;' },
  { version: 3, sql: MIGRATION_3 },
  { version: 4, sql: MIGRATION_4 },
  { version: 5, sql: MIGRATION_5 },
];

export const CURRENT_DB_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
