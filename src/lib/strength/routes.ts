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
