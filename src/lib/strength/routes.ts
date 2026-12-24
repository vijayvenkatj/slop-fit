export interface LiftDetailRoute {
  pathname: '/lift/[exercise]';
  params: { exercise: string };
}

export interface LiftAllWorkoutsRoute {
  pathname: '/lift/[exercise]';
  params: { exercise: string; all: '1' };
}

/** X8/X9 entry route for one lift's detail screen. */
export function liftDetailRoute(exercise: string): LiftDetailRoute {
  return { pathname: '/lift/[exercise]', params: { exercise } };
}

/** X8 plain list of every workout for one lift. */
export function liftAllWorkoutsRoute(exercise: string): LiftAllWorkoutsRoute {
  return { pathname: '/lift/[exercise]', params: { exercise, all: '1' } };
}

export interface AllLiftsRoute {
  pathname: '/all-lifts';
  params: { muscle?: string };
}

/** X9/X11 All lifts, optionally opened filtered to one muscle (including "Not set"). */
export function allLiftsRoute(muscle?: string | null): AllLiftsRoute {
  const trimmed = typeof muscle === 'string' ? muscle.trim() : '';
  return trimmed
    ? { pathname: '/all-lifts', params: { muscle: trimmed } }
    : { pathname: '/all-lifts', params: {} };
}
