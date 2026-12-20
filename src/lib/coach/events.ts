import { getSetting, setSetting } from '@/db/repo';
import * as haptics from '@/lib/haptics';
import type { CoachSnapshot } from '@/db/coach';

const inFlight = new Set<string>();

async function once(key: string, fire: () => void): Promise<void> {
  if (inFlight.has(key)) return;
  inFlight.add(key);
  try {
    if ((await getSetting(key, '0')) === '1') return;
    await setSetting(key, '1');
    fire();
  } finally {
    inFlight.delete(key);
  }
}

/**
 * H12 new phase starts today (THUD + CLICK), H13 trend reaches a phase's end
 * weight (QUICK_RISE + CLICK), H14 steps pass today's goal (Confirm). Each
 * fires once and is remembered in settings.
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function handleCoachOpenHaptics(snapshot: CoachSnapshot): Promise<void> {
  const today = snapshot.today;
  const tl = snapshot.timeline;
  const planId = snapshot.activePlan?.id ?? 0;
  const tasks: (() => Promise<void>)[] = [];
  if (tl?.current && tl.current.startDate === today) {
    const p = tl.current.phase;
    tasks.push(() =>
      once(`coachHapticNewPhase_${planId}_${today}_${p.position}_${p.mode}`, () => haptics.newPhaseStarted()),
    );
  }
  const reached = tl?.goalReached ?? null;
  if (reached && reached.date <= today) {
    tasks.push(() =>
      once(`coachHapticGoal_${planId}_${reached.date}_${reached.weightKg}`, () => haptics.goalReached()),
    );
  }
  if (snapshot.hasStepData && snapshot.todaySteps !== null && snapshot.todaySteps >= snapshot.stepGoal) {
    tasks.push(() =>
      once(`coachHapticSteps_${today}_${snapshot.stepGoal}`, () => haptics.stepsGoalReached()),
    );
  }
  for (let i = 0; i < tasks.length; i++) {
    if (i > 0) await sleep(450);
    await tasks[i]();
  }
}
