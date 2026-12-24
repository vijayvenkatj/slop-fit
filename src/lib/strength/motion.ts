export const STAGE_WIDTH = 320;
export const STAGE_HEIGHT = 240;
export const STAGE_MARGIN = 4;
export const GROUND_Y = 206;
export const HEAD_RADIUS = 11;
export const BAR_HALF = 48;
export const PLATE_RADIUS = 12;
export const WEIGHT_RADIUS = 11;
export const FRAME_COUNT = 17;

export const MOTION_TIMING = {
  downMs: 1100,
  bottomHoldMs: 140,
  upMs: 1200,
  topHoldMs: 600,
  minLegMs: 80,
} as const;

export type MotionId =
  | 'benchPress'
  | 'squat'
  | 'bentOverRow'
  | 'pullUp'
  | 'weightedPullUp'
  | 'pushUp'
  | 'deadlift'
  | 'overheadPress';

export type Point = { x: number; y: number };

export type MotionPose = {
  head: Point;
  shoulder: Point;
  hip: Point;
  elbow: Point;
  wrist: Point;
  knee: Point;
  ankle: Point;
  toe: Point;
  bar?: Point;
  weight?: Point;
};

export type MotionKeyPoses = {
  start: MotionPose;
  mid: MotionPose;
  end: MotionPose;
};

export type MotionScene = {
  groundY: number | null;
  bench?: {
    x: number;
    y: number;
    width: number;
    height: number;
    legXs: number[];
    legTop: number;
    legBottom: number;
  };
  rack?: {
    barY: number;
    x1: number;
    x2: number;
    postXs: number[];
    postTopY: number;
    postBottomY: number;
  };
  barLayer: 'back' | 'front';
};

export type LiftMotion = {
  id: MotionId;
  label: string;
  aria: string;
  poses: MotionKeyPoses;
  frames: MotionPose[];
  scene: MotionScene;
};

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

function p(x: number, y: number): Point {
  return { x, y };
}

function pose(points: Partial<Record<PointKey, Point>> & Pick<MotionPose, 'head' | 'shoulder' | 'hip' | 'elbow' | 'wrist' | 'knee' | 'ankle' | 'toe'>): MotionPose {
  return points as MotionPose;
}

function bezierCoordinate(start: number, mid: number, end: number, t: number): number {
  const control = 2 * mid - 0.5 * (start + end);
  const u = 1 - t;
  return u * u * start + 2 * u * t * control + t * t * end;
}

function sampleFrames(poses: MotionKeyPoses, count = FRAME_COUNT): MotionPose[] {
  const frames: MotionPose[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const frame = {} as Record<PointKey, Point>;
    for (const key of POINT_KEYS) {
      const start = poses.start[key];
      const mid = poses.mid[key];
      const end = poses.end[key];
      if (!start || !mid || !end) continue;
      frame[key] = p(
        bezierCoordinate(start.x, mid.x, end.x, t),
        bezierCoordinate(start.y, mid.y, end.y, t),
      );
    }
    frames.push(frame as MotionPose);
  }
  return frames;
}

const GROUND: MotionScene = { groundY: GROUND_Y, barLayer: 'front' };
const RACK_SCENE: MotionScene = {
  groundY: null,
  rack: {
    barY: 40,
    x1: 46,
    x2: 274,
    postXs: [58, 262],
    postTopY: 40,
    postBottomY: 232,
  },
  barLayer: 'back',
};

type LiftMotionSource = Omit<LiftMotion, 'frames'>;

const MOTION_DEFINITIONS: LiftMotionSource[] = [
  {
    id: 'benchPress',
    label: 'Bench press',
    aria:
      'Barbell bench press demonstration: lying on the bench, the bar starts above the chest, lowers to the chest and presses back up.',
    scene: {
      groundY: GROUND_Y,
      bench: { x: 118, y: 150, width: 152, height: 10, legXs: [142, 246], legTop: 160, legBottom: GROUND_Y },
      barLayer: 'front',
    },
    poses: {
      start: pose({
        head: p(124, 136),
        shoulder: p(144, 140),
        hip: p(200, 142),
        knee: p(241, 144),
        ankle: p(246, 188),
        toe: p(266, 200),
        elbow: p(155, 108),
        wrist: p(158, 74),
        bar: p(158, 74),
      }),
      mid: pose({
        head: p(124, 136),
        shoulder: p(144, 140),
        hip: p(200, 142),
        knee: p(241, 144),
        ankle: p(246, 188),
        toe: p(266, 200),
        elbow: p(175, 126),
        wrist: p(160, 96),
        bar: p(160, 96),
      }),
      end: pose({
        head: p(124, 136),
        shoulder: p(144, 140),
        hip: p(200, 142),
        knee: p(241, 144),
        ankle: p(246, 188),
        toe: p(266, 200),
        elbow: p(176.2, 150.9),
        wrist: p(162, 120),
        bar: p(162, 120),
      }),
    },
  },
  {
    id: 'squat',
    label: 'Squat',
    aria:
      'Barbell squat demonstration: feet stay planted, the hips sit back and down, and the bar rides on the shoulders back to standing.',
    scene: { groundY: GROUND_Y, barLayer: 'back' },
    poses: {
      start: pose({
        head: p(166, 36),
        shoulder: p(158, 62),
        hip: p(154, 112),
        knee: p(152, 154),
        ankle: p(148, 194),
        toe: p(176, 202),
        elbow: p(176, 86),
        wrist: p(164, 66),
        bar: p(154, 60),
      }),
      mid: pose({
        head: p(171.8, 56.3),
        shoulder: p(161.6, 79.1),
        hip: p(144.5, 126.1),
        knee: p(169.2, 160.1),
        ankle: p(148, 194),
        toe: p(176, 202),
        elbow: p(179.6, 103),
        wrist: p(167.6, 83),
        bar: p(158, 77),
      }),
      end: pose({
        head: p(182.2, 99.3),
        shoulder: p(169.7, 121),
        hip: p(141.4, 162.1),
        knee: p(182, 173),
        ankle: p(148, 194),
        toe: p(176, 202),
        elbow: p(187.7, 145),
        wrist: p(175.7, 125),
        bar: p(166, 119),
      }),
    },
  },
  {
    id: 'bentOverRow',
    label: 'Bent over row',
    aria:
      'Barbell bent over row demonstration: hinged forward, arms hang to the bar, then the elbows drive back to row the bar to the torso.',
    scene: GROUND,
    poses: {
      start: pose({
        head: p(175, 105),
        shoulder: p(154, 112),
        hip: p(102, 130),
        knee: p(126, 158),
        ankle: p(110, 194),
        toe: p(140, 202),
        elbow: p(154, 150),
        wrist: p(154, 188),
        bar: p(154, 188),
      }),
      mid: pose({
        head: p(175, 105),
        shoulder: p(154, 112),
        hip: p(102, 130),
        knee: p(126, 158),
        ankle: p(110, 194),
        toe: p(140, 202),
        elbow: p(124.8, 136.4),
        wrist: p(152, 163),
        bar: p(152, 163),
      }),
      end: pose({
        head: p(175, 105),
        shoulder: p(154, 112),
        hip: p(102, 130),
        knee: p(126, 158),
        ankle: p(110, 194),
        toe: p(140, 202),
        elbow: p(116.3, 117),
        wrist: p(148, 138),
        bar: p(148, 138),
      }),
    },
  },
  {
    id: 'pullUp',
    label: 'Pull up',
    aria:
      'Pull up demonstration: hands stay on the bar, the body rises until the chin clears the bar, then lowers back to a straight hang.',
    scene: RACK_SCENE,
    poses: {
      start: pose({
        head: p(170, 92),
        shoulder: p(160, 112),
        hip: p(157, 163),
        knee: p(150, 197),
        ankle: p(164, 229),
        toe: p(178, 233),
        elbow: p(160, 76),
        wrist: p(160, 40),
      }),
      mid: pose({
        head: p(182, 60),
        shoulder: p(166, 80),
        hip: p(158, 132),
        knee: p(152, 165),
        ankle: p(165, 195),
        toe: p(179, 199),
        elbow: p(133.5, 64.4),
        wrist: p(160, 40),
      }),
      end: pose({
        head: p(186, 20),
        shoulder: p(172, 46),
        hip: p(165, 98),
        knee: p(159, 132),
        ankle: p(173, 164),
        toe: p(187, 168),
        elbow: p(150.2, 74.6),
        wrist: p(160, 40),
      }),
    },
  },
  {
    id: 'weightedPullUp',
    label: 'Weighted pull up',
    aria:
      'Weighted pull up demonstration: a plate hangs from a belt below the hips while the hands stay on the bar and the body pulls up and lowers.',
    scene: RACK_SCENE,
    poses: {
      start: pose({
        head: p(170, 92),
        shoulder: p(160, 112),
        hip: p(156, 164),
        knee: p(126, 178),
        ankle: p(140, 210),
        toe: p(154, 206),
        elbow: p(160, 76),
        wrist: p(160, 40),
        weight: p(160, 196),
      }),
      mid: pose({
        head: p(182, 60),
        shoulder: p(166, 80),
        hip: p(158, 132),
        knee: p(128, 146),
        ankle: p(142, 178),
        toe: p(156, 174),
        elbow: p(133.5, 64.4),
        wrist: p(160, 40),
        weight: p(160, 164),
      }),
      end: pose({
        head: p(186, 20),
        shoulder: p(172, 46),
        hip: p(165, 98),
        knee: p(135, 112),
        ankle: p(149, 144),
        toe: p(163, 140),
        elbow: p(150.2, 74.6),
        wrist: p(160, 40),
        weight: p(161, 130),
      }),
    },
  },
  {
    id: 'pushUp',
    label: 'Push up',
    aria:
      'Push up demonstration: hands and toes stay planted, the body lowers toward the floor with the elbows bending, then presses back up.',
    scene: GROUND,
    poses: {
      start: pose({
        head: p(240, 128.2),
        shoulder: p(219.9, 137.1),
        hip: p(166.9, 160.7),
        knee: p(129.5, 177.3),
        ankle: p(92, 194),
        toe: p(76, 202),
        elbow: p(216.7, 171.5),
        wrist: p(236, 200),
      }),
      mid: pose({
        head: p(248.8, 153.4),
        shoulder: p(227.5, 158.9),
        hip: p(171.4, 173.5),
        knee: p(131.7, 183.7),
        ankle: p(92, 194),
        toe: p(76, 202),
        elbow: p(214, 174),
        wrist: p(236, 200),
      }),
      end: pose({
        head: p(253.8, 185.5),
        shoulder: p(231.8, 186.7),
        hip: p(173.9, 189.7),
        knee: p(132.9, 191.9),
        ankle: p(92, 194),
        toe: p(76, 202),
        elbow: p(214, 176),
        wrist: p(236, 200),
      }),
    },
  },
  {
    id: 'deadlift',
    label: 'Deadlift',
    aria:
      'Barbell deadlift demonstration: the bar starts on the floor, the hips and shoulders rise together, and the bar finishes locked out at the thighs.',
    scene: GROUND,
    poses: {
      start: pose({
        head: p(173.3, 119.3),
        shoulder: p(152.6, 126.8),
        hip: p(100, 146),
        knee: p(128, 166),
        ankle: p(140, 196),
        toe: p(170, 202),
        elbow: p(159.3, 160.4),
        wrist: p(166, 194),
        bar: p(166, 194),
      }),
      mid: pose({
        head: p(171.2, 80.8),
        shoulder: p(155.6, 96.4),
        hip: p(116, 136),
        knee: p(136.1, 163.9),
        ankle: p(140, 196),
        toe: p(170, 202),
        elbow: p(156, 130),
        wrist: p(157, 164),
        bar: p(157, 164),
      }),
      end: pose({
        head: p(148.9, 52),
        shoulder: p(148.1, 74),
        hip: p(146, 130),
        knee: p(144, 164),
        ankle: p(140, 196),
        toe: p(170, 202),
        elbow: p(150, 108),
        wrist: p(152, 142),
        bar: p(152, 142),
      }),
    },
  },
  {
    id: 'overheadPress',
    label: 'Overhead press',
    aria:
      'Barbell overhead press demonstration: feet stay planted, the bar presses from the shoulders to a locked-out position overhead and lowers back.',
    scene: GROUND,
    poses: {
      start: pose({
        head: p(164, 48),
        shoulder: p(155.8, 72.1),
        hip: p(153.3, 120),
        knee: p(152, 158),
        ankle: p(148, 196),
        toe: p(176, 202),
        elbow: p(163.1, 98.1),
        wrist: p(170, 72),
        bar: p(170, 72),
      }),
      mid: pose({
        head: p(164, 48),
        shoulder: p(155.8, 72.1),
        hip: p(153.3, 120),
        knee: p(152, 158),
        ankle: p(148, 196),
        toe: p(176, 202),
        elbow: p(182.7, 69.3),
        wrist: p(169, 46),
        bar: p(169, 46),
      }),
      end: pose({
        head: p(164, 48),
        shoulder: p(155.8, 72.1),
        hip: p(153.3, 120),
        knee: p(152, 158),
        ankle: p(148, 196),
        toe: p(176, 202),
        elbow: p(169.4, 48.8),
        wrist: p(166, 22),
        bar: p(166, 22),
      }),
    },
  },
];

export const LIFT_MOTIONS: Record<MotionId, LiftMotion> = MOTION_DEFINITIONS.reduce(
  (all, definition) => {
    all[definition.id] = { ...definition, frames: sampleFrames(definition.poses) };
    return all;
  },
  {} as Record<MotionId, LiftMotion>,
);

const SUPPORTED_EXERCISES = new Map<string, MotionId>([
  ['Bench Press (Barbell)', 'benchPress'],
  ['Squat (Barbell)', 'squat'],
  ['Pause Squat (Barbell)', 'squat'],
  ['Bent Over Row (Barbell)', 'bentOverRow'],
  ['Pull Up', 'pullUp'],
  ['Pull Up (Weighted)', 'weightedPullUp'],
  ['Push Up', 'pushUp'],
  ['Deadlift (Barbell)', 'deadlift'],
  ['Overhead Press (Barbell)', 'overheadPress'],
]);

export const SUPPORTED_MOTION_EXERCISES: readonly string[] = Array.from(SUPPORTED_EXERCISES.keys());

export function motionForExercise(exercise: string | null | undefined): MotionId | null {
  if (!exercise) return null;
  return SUPPORTED_EXERCISES.get(exercise) ?? null;
}

export function liftMotionForExercise(exercise: string | null | undefined): LiftMotion | null {
  const id = motionForExercise(exercise);
  return id ? LIFT_MOTIONS[id] : null;
}

export type MotionPlaybackState = {
  playing: boolean;
  atEnd: boolean;
  reducedMotion: boolean;
};

export type MotionPlaybackAction =
  | { type: 'playPause' }
  | { type: 'replay' }
  | { type: 'close' }
  | { type: 'background' }
  | { type: 'setReducedMotion'; value: boolean };

export function initialMotionPlayback(reducedMotion: boolean): MotionPlaybackState {
  return { playing: false, atEnd: false, reducedMotion };
}

export function motionPlayback(
  state: MotionPlaybackState,
  action: MotionPlaybackAction,
): MotionPlaybackState {
  switch (action.type) {
    case 'playPause':
      if (state.reducedMotion) {
        return { ...state, playing: false, atEnd: !state.atEnd };
      }
      return { ...state, playing: !state.playing };
    case 'replay':
      if (state.reducedMotion) {
        return { ...state, playing: false, atEnd: false };
      }
      return { ...state, playing: true, atEnd: false };
    case 'close':
      return initialMotionPlayback(state.reducedMotion);
    case 'background':
      return state.playing ? { ...state, playing: false } : state;
    case 'setReducedMotion':
      if (action.value === state.reducedMotion) return state;
      return { ...state, playing: false, atEnd: false, reducedMotion: action.value };
  }
}

export function shouldAnimateMotion(
  state: MotionPlaybackState,
  visible: boolean,
  appActive: boolean,
): boolean {
  return visible && appActive && state.playing && !state.reducedMotion;
}

export type MotionPrimaryKind = 'play' | 'pause' | 'endPose' | 'startPose';

export type MotionPrimaryControl = {
  text: string;
  accessibilityLabel: string;
  kind: MotionPrimaryKind;
};

export function motionPrimaryControl(state: MotionPlaybackState): MotionPrimaryControl {
  if (state.reducedMotion) {
    return state.atEnd
      ? { text: 'Start pose', accessibilityLabel: 'Show start pose', kind: 'startPose' }
      : { text: 'End pose', accessibilityLabel: 'Show end pose', kind: 'endPose' };
  }
  return state.playing
    ? { text: 'Pause', accessibilityLabel: 'Pause', kind: 'pause' }
    : { text: 'Play', accessibilityLabel: 'Play', kind: 'play' };
}
