import { AndroidHaptics, performAndroidHapticsAsync } from 'expo-haptics';
import { requireNativeModule } from 'expo-modules-core';

interface NativeHapticsPlus {
  isSupported(kind: string): boolean;
  isSystemFeedbackEnabled(): boolean;
  playGaugeTicks(ticks: number): boolean;
  playTargetCrossed(): boolean;
  playNewPhase(): boolean;
}

let native: NativeHapticsPlus | null = null;
try {
  native = requireNativeModule('HapticsPlus') as NativeHapticsPlus;
} catch {
  native = null;
}

let enabled = true;
let lastWeightStepAt = 0;

export function setEnabled(value: boolean): void {
  enabled = value;
}

export function isEnabled(): boolean {
  return enabled;
}

function swallow(promise: Promise<void> | void): void {
  try {
    if (promise && typeof (promise as Promise<void>).catch === 'function') {
      (promise as Promise<void>).catch(() => {});
    }
  } catch {
    // Haptics must never throw.
  }
}

function play(type: AndroidHaptics): void {
  if (!enabled) return;
  try {
    swallow(performAndroidHapticsAsync(type));
  } catch {
    // Haptics must never throw.
  }
}

/** Light general tap for buttons, rows, tiles and navigation. */
export function tap(): void {
  play(AndroidHaptics.Virtual_Key);
}

/** Whether Android's system Touch feedback setting is enabled, if detectable. */
export function systemFeedbackEnabled(): boolean | null {
  try {
    if (native && typeof native.isSystemFeedbackEnabled === 'function') {
      return native.isSystemFeedbackEnabled();
    }
  } catch {
    // fall through
  }
  return null;
}

/** H1: number-pad key. */
export function numberPadKey(): void {
  play(AndroidHaptics.Keyboard_Tap);
}

/** H2: unit pill / segmented control / meal chip change. */
export function segmentTick(): void {
  play(AndroidHaptics.Segment_Tick);
}

/** H3: blocked unit tapped or invalid field on save. */
export function reject(): void {
  play(AndroidHaptics.Reject);
}

/** H4: food logged, weight saved, import finished. */
export function confirm(): void {
  play(AndroidHaptics.Confirm);
}

/** H5: toggle on. */
export function toggleOn(): void {
  play(AndroidHaptics.Toggle_On);
}

/** H5: toggle off. */
export function toggleOff(): void {
  play(AndroidHaptics.Toggle_Off);
}

/** H6: long-press a log row. */
export function longPress(): void {
  play(AndroidHaptics.Long_Press);
}

/** H7: weight stepper per 0.1 kg, throttled to at least 40 ms apart. */
export function weightStep(): void {
  if (!enabled) return;
  const now = Date.now();
  if (now - lastWeightStepAt < 40) return;
  lastWeightStepAt = now;
  play(AndroidHaptics.Clock_Tick);
}

/** H8: swipe-to-delete passes its threshold, once per gesture. */
export function swipeThreshold(): void {
  play(AndroidHaptics.Gesture_Start);
}

/** H9: Today gauge animates after a log. Crisp LOW_TICK composition ramped 0.3-0.5, capped at 8 ticks natively so it never cancels the confirm click. */
export function todayGauge(ticks: number): void {
  if (!enabled || ticks <= 0) return;
  try {
    if (native && native.isSupported('gauge') && native.playGaugeTicks(ticks)) return;
  } catch {
    // fall through to expo-haptics
  }
  play(AndroidHaptics.Segment_Frequent_Tick);
}

/** H10: Day crosses the kcal target for the first time. QUICK_RISE then CLICK. */
export function targetCrossed(): void {
  if (!enabled) return;
  try {
    if (native && native.isSupported('crossed') && native.playTargetCrossed()) return;
  } catch {
    // fall through to expo-haptics
  }
  play(AndroidHaptics.Confirm);
}

/** H11: Weekly check-in applied (Use). */
export function checkinApplied(): void {
  play(AndroidHaptics.Confirm);
}

/** H12: First open on the day a new phase starts. THUD then CLICK, once. */
export function newPhaseStarted(): void {
  if (!enabled) return;
  try {
    if (native && native.isSupported('newPhase') && native.playNewPhase()) return;
  } catch {
    // fall through to expo-haptics
  }
  play(AndroidHaptics.Confirm);
}

/** H13: Trend reaches a phase's end weight. QUICK_RISE then CLICK, once. */
export function goalReached(): void {
  if (!enabled) return;
  try {
    if (native && native.isSupported('crossed') && native.playTargetCrossed()) return;
  } catch {
    // fall through to expo-haptics
  }
  play(AndroidHaptics.Confirm);
}

/** H14: Steps pass the daily step goal, seen on the first open after. Confirm, once a day. */
export function stepsGoalReached(): void {
  play(AndroidHaptics.Confirm);
}

/** H15: Day swapped between training and rest, and its Undo. */
export function daySwapped(): void {
  play(AndroidHaptics.Confirm);
}
