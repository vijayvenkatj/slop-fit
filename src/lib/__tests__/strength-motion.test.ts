import {
  BAR_HALF,
  FRAME_COUNT,
  GROUND_Y,
  HEAD_RADIUS,
  LIFT_MOTIONS,
  MOTION_TIMING,
  PLATE_RADIUS,
  STAGE_HEIGHT,
  STAGE_MARGIN,
  STAGE_WIDTH,
  SUPPORTED_MOTION_EXERCISES,
  WEIGHT_RADIUS,
  initialMotionPlayback,
  liftMotionForExercise,
  motionForExercise,
  motionPlayback,
  motionPrimaryControl,
  shouldAnimateMotion,
  type LiftMotion,
  type MotionPose,
  type Point,
} from '../strength/motion';

const POINT_KEYS = [
  'head',
  'shoulder',
  'hip',
  'elbow',
  'wrist',
  'knee',
  'ankle',
  'toe',
  'bar',
  'weight',
] as const;

type PointKey = (typeof POINT_KEYS)[number];
type NamedPose = 'start' | 'mid' | 'end';

const ALL_MOTIONS = Object.values(LIFT_MOTIONS);
const REQUIRED_IDS = [
  'benchPress',
  'squat',
  'bentOverRow',
  'pullUp',
  'weightedPullUp',
  'pushUp',
  'deadlift',
  'overheadPress',
] as const;

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointAt(motion: LiftMotion, which: NamedPose | number, key: PointKey): Point {
  const pose: MotionPose =
    typeof which === 'number' ? motion.frames[which] : motion.poses[which];
  const point = pose[key];
  if (!point) throw new Error(`Missing ${key} on ${motion.id}`);
  return point;
}

function segmentLength(motion: LiftMotion, which: NamedPose, a: PointKey, b: PointKey): number {
  return distance(pointAt(motion, which, a), pointAt(motion, which, b));
}

function range(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

describe('exercise movement matching', () => {
  it('maps every supported exact exercise name to its movement', () => {
    expect(motionForExercise('Bench Press (Barbell)')).toBe('benchPress');
    expect(motionForExercise('Squat (Barbell)')).toBe('squat');
    expect(motionForExercise('Pause Squat (Barbell)')).toBe('squat');
    expect(motionForExercise('Bent Over Row (Barbell)')).toBe('bentOverRow');
    expect(motionForExercise('Pull Up')).toBe('pullUp');
    expect(motionForExercise('Pull Up (Weighted)')).toBe('weightedPullUp');
    expect(motionForExercise('Push Up')).toBe('pushUp');
    expect(motionForExercise('Deadlift (Barbell)')).toBe('deadlift');
    expect(motionForExercise('Overhead Press (Barbell)')).toBe('overheadPress');
    expect(SUPPORTED_MOTION_EXERCISES).toHaveLength(9);
  });

  it('covers each required movement with its own definition', () => {
    expect(Object.keys(LIFT_MOTIONS).sort()).toEqual([...REQUIRED_IDS].sort());
    for (const id of REQUIRED_IDS) {
      expect(LIFT_MOTIONS[id].id).toBe(id);
      expect(LIFT_MOTIONS[id].label.length).toBeGreaterThan(3);
      expect(LIFT_MOTIONS[id].aria.length).toBeGreaterThan(20);
    }
    expect(liftMotionForExercise('Pull Up (Weighted)')).toBe(LIFT_MOTIONS.weightedPullUp);
    expect(liftMotionForExercise('Pull Up (Weighted)')?.label).toBe('Weighted pull up');
  });

  it('hides the affordance for unsupported or imprecise names', () => {
    const unsupported = [
      undefined,
      null,
      '',
      'Bench Press',
      'bench press (barbell)',
      ' Bench Press (Barbell)',
      'Bench Press (Barbell) ',
      'Incline Bench Press (Barbell)',
      'Bench Press (Dumbbell)',
      'Squat (Smith Machine)',
      'Squat (Bodyweight)',
      'Bent Over Row (Dumbbell)',
      'Pull Up (Assisted)',
      'Chin Up',
      'Push Up (Weighted)',
      'Deadlift (Dumbbell)',
      'Romanian Deadlift (Barbell)',
      'Overhead Press (Dumbbell)',
      'toString',
      '__proto__',
    ];
    for (const name of unsupported) {
      expect(motionForExercise(name)).toBeNull();
      expect(liftMotionForExercise(name)).toBeNull();
    }
  });
});

describe('movement poses and frames', () => {
  it('samples start, mid and end key poses into bounded frames', () => {
    for (const motion of ALL_MOTIONS) {
      expect(motion.frames).toHaveLength(FRAME_COUNT);
      const midIndex = (FRAME_COUNT - 1) / 2;
      for (const key of POINT_KEYS) {
        const start = motion.poses.start[key];
        const mid = motion.poses.mid[key];
        const end = motion.poses.end[key];
        if (!start) {
          expect(mid).toBeUndefined();
          expect(end).toBeUndefined();
          for (const frame of motion.frames) expect(frame[key]).toBeUndefined();
          continue;
        }
        expect(mid).toBeDefined();
        expect(end).toBeDefined();
        expect(pointAt(motion, 0, key)).toEqual({
          x: expect.closeTo(start.x, 8),
          y: expect.closeTo(start.y, 8),
        });
        expect(pointAt(motion, midIndex, key)).toEqual({
          x: expect.closeTo(mid!.x, 8),
          y: expect.closeTo(mid!.y, 8),
        });
        expect(pointAt(motion, FRAME_COUNT - 1, key)).toEqual({
          x: expect.closeTo(end!.x, 8),
          y: expect.closeTo(end!.y, 8),
        });
      }
    }
  });

  it('keeps every joint, head, barbell and hanging plate inside the stage', () => {
    for (const motion of ALL_MOTIONS) {
      for (const frame of motion.frames) {
        for (const key of POINT_KEYS) {
          const point = frame[key];
          if (!point) continue;
          expect(point.x).toBeGreaterThanOrEqual(STAGE_MARGIN);
          expect(point.x).toBeLessThanOrEqual(STAGE_WIDTH - STAGE_MARGIN);
          expect(point.y).toBeGreaterThanOrEqual(STAGE_MARGIN);
          expect(point.y).toBeLessThanOrEqual(STAGE_HEIGHT - STAGE_MARGIN);
        }
        expect(frame.head.x - HEAD_RADIUS).toBeGreaterThanOrEqual(STAGE_MARGIN);
        expect(frame.head.x + HEAD_RADIUS).toBeLessThanOrEqual(STAGE_WIDTH - STAGE_MARGIN);
        expect(frame.head.y - HEAD_RADIUS).toBeGreaterThanOrEqual(STAGE_MARGIN);
        expect(frame.head.y + HEAD_RADIUS).toBeLessThanOrEqual(STAGE_HEIGHT - STAGE_MARGIN);
        if (frame.bar) {
          expect(frame.bar.x - BAR_HALF - PLATE_RADIUS).toBeGreaterThanOrEqual(STAGE_MARGIN);
          expect(frame.bar.x + BAR_HALF + PLATE_RADIUS).toBeLessThanOrEqual(
            STAGE_WIDTH - STAGE_MARGIN,
          );
          expect(frame.bar.y - PLATE_RADIUS).toBeGreaterThanOrEqual(STAGE_MARGIN);
          expect(frame.bar.y + PLATE_RADIUS).toBeLessThanOrEqual(STAGE_HEIGHT - STAGE_MARGIN);
        }
        if (frame.weight) {
          expect(frame.weight.x - WEIGHT_RADIUS).toBeGreaterThanOrEqual(STAGE_MARGIN);
          expect(frame.weight.x + WEIGHT_RADIUS).toBeLessThanOrEqual(STAGE_WIDTH - STAGE_MARGIN);
          expect(frame.weight.y - WEIGHT_RADIUS).toBeGreaterThanOrEqual(STAGE_MARGIN);
          expect(frame.weight.y + WEIGHT_RADIUS).toBeLessThanOrEqual(STAGE_HEIGHT - STAGE_MARGIN);
        }
      }

      const scene = motion.scene;
      if (scene.groundY !== null) {
        expect(scene.groundY).toBe(GROUND_Y);
        expect(scene.groundY).toBeLessThan(STAGE_HEIGHT - STAGE_MARGIN);
      }
      if (scene.bench) {
        const bench = scene.bench;
        expect(distance({ x: bench.x, y: bench.y }, { x: bench.x + bench.width, y: bench.y + bench.height })).toBeGreaterThan(100);
        expect(bench.x).toBeGreaterThanOrEqual(STAGE_MARGIN);
        expect(bench.x + bench.width).toBeLessThanOrEqual(STAGE_WIDTH - STAGE_MARGIN);
        expect(bench.legBottom).toBe(GROUND_Y);
        for (const legX of bench.legXs) {
          expect(legX).toBeGreaterThan(bench.x);
          expect(legX).toBeLessThan(bench.x + bench.width);
        }
      }
      if (scene.rack) {
        const rack = scene.rack;
        expect(rack.barY).toBeGreaterThanOrEqual(STAGE_MARGIN);
        expect(rack.postBottomY).toBeLessThanOrEqual(STAGE_HEIGHT - STAGE_MARGIN);
        expect(rack.barY).toBe(pointAt(motion, 'start', 'wrist').y);
        for (const postX of rack.postXs) {
          expect(postX).toBeGreaterThanOrEqual(STAGE_MARGIN);
          expect(postX).toBeLessThanOrEqual(STAGE_WIDTH - STAGE_MARGIN);
        }
      }
    }
  });

  it('keeps human proportions consistent through each rep', () => {
    for (const motion of ALL_MOTIONS) {
      const keyPoses: NamedPose[] = ['start', 'mid', 'end'];
      const torso = keyPoses.map((which) => segmentLength(motion, which, 'shoulder', 'hip'));
      const thigh = keyPoses.map((which) => segmentLength(motion, which, 'hip', 'knee'));
      const shin = keyPoses.map((which) => segmentLength(motion, which, 'knee', 'ankle'));
      const forearm = keyPoses.map((which) => segmentLength(motion, which, 'elbow', 'wrist'));
      const upperArm = keyPoses.map((which) => segmentLength(motion, which, 'shoulder', 'elbow'));

      for (const length of torso) expect(length).toBeGreaterThan(44);
      for (const length of torso) expect(length).toBeLessThan(62);
      for (const length of thigh) expect(length).toBeGreaterThan(29);
      for (const length of thigh) expect(length).toBeLessThan(46);
      for (const length of shin) expect(length).toBeGreaterThan(29);
      for (const length of shin) expect(length).toBeLessThan(47);
      for (const length of forearm) expect(length).toBeGreaterThan(19);
      for (const length of forearm) expect(length).toBeLessThan(41);
      for (const length of upperArm) expect(length).toBeGreaterThan(16);
      for (const length of upperArm) expect(length).toBeLessThan(41);

      expect(range(torso)).toBeLessThanOrEqual(3.5);
      expect(range(thigh)).toBeLessThanOrEqual(3.5);
      expect(range(shin)).toBeLessThanOrEqual(3.5);
      expect(range(forearm)).toBeLessThanOrEqual(3.5);
      if (motion.id !== 'pushUp') {
        expect(range(upperArm)).toBeLessThanOrEqual(3.5);
      }
    }
  });

  it('keeps the foot, hand or body anchors planted where the movement requires', () => {
    const fixedKeys: Partial<Record<LiftMotion['id'], PointKey[]>> = {
      benchPress: ['head', 'shoulder', 'hip', 'knee', 'ankle', 'toe'],
      squat: ['ankle', 'toe'],
      bentOverRow: ['head', 'shoulder', 'hip', 'knee', 'ankle', 'toe'],
      pullUp: ['wrist'],
      weightedPullUp: ['wrist'],
      pushUp: ['ankle', 'toe', 'wrist'],
      deadlift: ['ankle', 'toe'],
      overheadPress: ['head', 'shoulder', 'hip', 'knee', 'ankle', 'toe'],
    };

    for (const motion of ALL_MOTIONS) {
      for (const key of fixedKeys[motion.id] ?? []) {
        const first = pointAt(motion, 0, key);
        for (let i = 1; i < motion.frames.length; i += 1) {
          expect(distance(first, pointAt(motion, i, key))).toBeLessThan(0.001);
        }
      }
    }
  });

  it('drives each movement through its full, distinct range', () => {
    const delta = (motion: LiftMotion, key: PointKey) =>
      distance(pointAt(motion, 'start', key), pointAt(motion, 'end', key));

    expect(
      pointAt(LIFT_MOTIONS.benchPress, 'end', 'bar').y -
        pointAt(LIFT_MOTIONS.benchPress, 'start', 'bar').y,
    ).toBeGreaterThanOrEqual(40);
    expect(
      pointAt(LIFT_MOTIONS.squat, 'end', 'hip').y -
        pointAt(LIFT_MOTIONS.squat, 'start', 'hip').y,
    ).toBeGreaterThanOrEqual(45);
    expect(
      pointAt(LIFT_MOTIONS.squat, 'end', 'knee').x -
        pointAt(LIFT_MOTIONS.squat, 'start', 'knee').x,
    ).toBeGreaterThanOrEqual(25);
    expect(
      pointAt(LIFT_MOTIONS.bentOverRow, 'start', 'bar').y -
        pointAt(LIFT_MOTIONS.bentOverRow, 'end', 'bar').y,
    ).toBeGreaterThanOrEqual(45);
    expect(
      pointAt(LIFT_MOTIONS.bentOverRow, 'start', 'elbow').x -
        pointAt(LIFT_MOTIONS.bentOverRow, 'end', 'elbow').x,
    ).toBeGreaterThanOrEqual(30);
    expect(
      pointAt(LIFT_MOTIONS.pullUp, 'start', 'hip').y -
        pointAt(LIFT_MOTIONS.pullUp, 'end', 'hip').y,
    ).toBeGreaterThanOrEqual(45);
    expect(
      pointAt(LIFT_MOTIONS.weightedPullUp, 'start', 'hip').y -
        pointAt(LIFT_MOTIONS.weightedPullUp, 'end', 'hip').y,
    ).toBeGreaterThanOrEqual(45);
    expect(
      pointAt(LIFT_MOTIONS.pushUp, 'end', 'shoulder').y -
        pointAt(LIFT_MOTIONS.pushUp, 'start', 'shoulder').y,
    ).toBeGreaterThanOrEqual(45);
    expect(
      pointAt(LIFT_MOTIONS.pushUp, 'end', 'head').y -
        pointAt(LIFT_MOTIONS.pushUp, 'start', 'head').y,
    ).toBeGreaterThanOrEqual(50);
    expect(
      pointAt(LIFT_MOTIONS.deadlift, 'start', 'bar').y -
        pointAt(LIFT_MOTIONS.deadlift, 'end', 'bar').y,
    ).toBeGreaterThanOrEqual(45);
    expect(
      pointAt(LIFT_MOTIONS.overheadPress, 'start', 'bar').y -
        pointAt(LIFT_MOTIONS.overheadPress, 'end', 'bar').y,
    ).toBeGreaterThanOrEqual(45);

    for (const motion of ALL_MOTIONS) {
      const largestMove = Math.max(
        ...(['shoulder', 'hip', 'wrist', 'knee', 'head'] as PointKey[]).map((key) =>
          delta(motion, key),
        ),
      );
      expect(largestMove).toBeGreaterThan(12);
    }

    const signatures = ALL_MOTIONS.map((motion) =>
      JSON.stringify([motion.poses.start, motion.poses.end]),
    );
    expect(new Set(signatures).size).toBe(ALL_MOTIONS.length);

    expect(LIFT_MOTIONS.deadlift.poses.start.bar!.y + PLATE_RADIUS).toBe(GROUND_Y);
    expect(pointAt(LIFT_MOTIONS.pushUp, 'end', 'head').y + HEAD_RADIUS).toBeLessThan(GROUND_Y);
    expect(pointAt(LIFT_MOTIONS.benchPress, 'end', 'bar').y + PLATE_RADIUS).toBeLessThan(150);

    for (const id of ['pullUp', 'weightedPullUp'] as const) {
      const motion = LIFT_MOTIONS[id];
      expect(pointAt(motion, 'start', 'wrist').y).toBe(motion.scene.rack!.barY);
      const endHead = pointAt(motion, 'end', 'head');
      expect(endHead.y + HEAD_RADIUS).toBeLessThan(motion.scene.rack!.barY);
    }

    const weighted = LIFT_MOTIONS.weightedPullUp;
    for (let i = 0; i < weighted.frames.length; i += 1) {
      const hip = pointAt(weighted, i, 'hip');
      const weight = pointAt(weighted, i, 'weight');
      expect(weight.y - hip.y).toBeGreaterThan(28);
      expect(Math.abs(weight.x - hip.x)).toBeLessThan(6);
      expect(distance(hip, weight)).toBeGreaterThan(29);
      expect(distance(hip, weight)).toBeLessThan(35);
    }
  });

  it('keeps the push-up upper arm foreshortened at the bottom instead of stretching', () => {
    const motion = LIFT_MOTIONS.pushUp;
    const start = segmentLength(motion, 'start', 'shoulder', 'elbow');
    const end = segmentLength(motion, 'end', 'shoulder', 'elbow');
    expect(end).toBeLessThan(start - 8);
    expect(segmentLength(motion, 'mid', 'elbow', 'wrist')).toBeGreaterThan(30);
  });
});

describe('movement playback logic', () => {
  it('starts paused with no autoplay and only runs while visible and active', () => {
    const state = initialMotionPlayback(false);
    expect(state).toEqual({ playing: false, atEnd: false, reducedMotion: false });
    expect(shouldAnimateMotion(state, true, true)).toBe(false);

    const playing = motionPlayback(state, { type: 'playPause' });
    expect(playing.playing).toBe(true);
    expect(shouldAnimateMotion(playing, true, true)).toBe(true);
    expect(shouldAnimateMotion(playing, false, true)).toBe(false);
    expect(shouldAnimateMotion(playing, true, false)).toBe(false);
    expect(shouldAnimateMotion(initialMotionPlayback(true), true, true)).toBe(false);
  });

  it('pauses, resumes and replays in normal motion', () => {
    const initial = initialMotionPlayback(false);
    const playing = motionPlayback(initial, { type: 'playPause' });
    const paused = motionPlayback(playing, { type: 'playPause' });
    expect(paused.playing).toBe(false);
    expect(shouldAnimateMotion(paused, true, true)).toBe(false);

    const resumed = motionPlayback(paused, { type: 'playPause' });
    expect(resumed.playing).toBe(true);

    const replayed = motionPlayback(paused, { type: 'replay' });
    expect(replayed).toEqual({ playing: true, atEnd: false, reducedMotion: false });

    const backgrounded = motionPlayback(playing, { type: 'background' });
    expect(backgrounded.playing).toBe(false);
    expect(backgrounded).toBe(backgrounded);
    expect(backgrounded.reducedMotion).toBe(false);

    const closed = motionPlayback(playing, { type: 'close' });
    expect(closed).toEqual({ playing: false, atEnd: false, reducedMotion: false });
  });

  it('uses static key poses with manual controls under reduced motion', () => {
    const initial = initialMotionPlayback(true);
    expect(initial).toEqual({ playing: false, atEnd: false, reducedMotion: true });

    const endPose = motionPlayback(initial, { type: 'playPause' });
    expect(endPose).toEqual({ playing: false, atEnd: true, reducedMotion: true });
    expect(shouldAnimateMotion(endPose, true, true)).toBe(false);

    const startPose = motionPlayback(endPose, { type: 'playPause' });
    expect(startPose).toEqual({ playing: false, atEnd: false, reducedMotion: true });

    const replayed = motionPlayback(endPose, { type: 'replay' });
    expect(replayed).toEqual({ playing: false, atEnd: false, reducedMotion: true });

    const backgrounded = motionPlayback(endPose, { type: 'background' });
    expect(backgrounded).toEqual(endPose);
  });

  it('switching reduced motion stops playback and returns to the start pose', () => {
    const playing = motionPlayback(initialMotionPlayback(false), { type: 'playPause' });
    const reduced = motionPlayback(playing, { type: 'setReducedMotion', value: true });
    expect(reduced).toEqual({ playing: false, atEnd: false, reducedMotion: true });
    expect(shouldAnimateMotion(reduced, true, true)).toBe(false);

    const restored = motionPlayback(reduced, { type: 'setReducedMotion', value: false });
    expect(restored).toEqual({ playing: false, atEnd: false, reducedMotion: false });
    expect(motionPlayback(restored, { type: 'setReducedMotion', value: false })).toBe(restored);
  });

  it('labels the primary control for play, pause and reduced-motion pose steps', () => {
    const normal = initialMotionPlayback(false);
    expect(motionPrimaryControl(normal)).toEqual({
      text: 'Play',
      accessibilityLabel: 'Play',
      kind: 'play',
    });
    expect(motionPrimaryControl(motionPlayback(normal, { type: 'playPause' }))).toEqual({
      text: 'Pause',
      accessibilityLabel: 'Pause',
      kind: 'pause',
    });

    const reduced = initialMotionPlayback(true);
    expect(motionPrimaryControl(reduced)).toEqual({
      text: 'End pose',
      accessibilityLabel: 'Show end pose',
      kind: 'endPose',
    });
    expect(motionPrimaryControl(motionPlayback(reduced, { type: 'playPause' }))).toEqual({
      text: 'Start pose',
      accessibilityLabel: 'Show start pose',
      kind: 'startPose',
    });
  });

  it('paces a controlled rep with eased down and up legs and short holds', () => {
    expect(MOTION_TIMING.downMs).toBeGreaterThanOrEqual(900);
    expect(MOTION_TIMING.upMs).toBeGreaterThanOrEqual(900);
    expect(MOTION_TIMING.bottomHoldMs).toBeGreaterThanOrEqual(100);
    expect(MOTION_TIMING.topHoldMs).toBeGreaterThan(MOTION_TIMING.bottomHoldMs);
    expect(MOTION_TIMING.minLegMs).toBeGreaterThanOrEqual(60);
  });
});
