jest.mock('expo-haptics', () => ({
  performAndroidHapticsAsync: jest.fn(() => Promise.resolve()),
  AndroidHaptics: {
    Keyboard_Tap: 'keyboard-tap',
    Segment_Tick: 'segment-tick',
    Segment_Frequent_Tick: 'segment-frequent-tick',
    Reject: 'reject',
    Confirm: 'confirm',
    Toggle_On: 'toggle-on',
    Toggle_Off: 'toggle-off',
    Long_Press: 'long-press',
    Clock_Tick: 'clock-tick',
    Gesture_Start: 'gesture-start',
    Virtual_Key: 'virtual-key',
  },
}));

jest.mock('expo-modules-core', () => {
  const native = {
    isSupported: jest.fn(() => true),
    isSystemFeedbackEnabled: jest.fn(() => true),
    playGaugeTicks: jest.fn(() => true),
    playTargetCrossed: jest.fn(() => true),
    playNewPhase: jest.fn(() => true),
  };
  return { requireNativeModule: jest.fn(() => native), __mockNative: native };
});

import * as haptics from '../haptics';

const hapticsMock = jest.requireMock('expo-haptics') as {
  performAndroidHapticsAsync: jest.Mock;
};
const modulesMock = jest.requireMock('expo-modules-core') as {
  __mockNative: {
    isSupported: jest.Mock;
    isSystemFeedbackEnabled: jest.Mock;
    playGaugeTicks: jest.Mock;
    playTargetCrossed: jest.Mock;
    playNewPhase: jest.Mock;
  };
};
const mockPerform = hapticsMock.performAndroidHapticsAsync;
const mockNative = modulesMock.__mockNative;

describe('haptics (H1-H10 routing, H7 throttle, mute)', () => {
  let now = 100000;

  beforeEach(() => {
    now += 10000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    mockPerform.mockClear();
    mockNative.isSupported.mockClear();
    mockNative.playGaugeTicks.mockClear();
    mockNative.playTargetCrossed.mockClear();
    mockNative.playNewPhase.mockClear();
    mockNative.isSupported.mockReturnValue(true);
    mockNative.playGaugeTicks.mockReturnValue(true);
    mockNative.playTargetCrossed.mockReturnValue(true);
    haptics.setEnabled(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('routes H1-H6 and H8 to the expected Android effects', () => {
    haptics.tap();
    expect(mockPerform).toHaveBeenLastCalledWith('virtual-key');
    haptics.numberPadKey();
    expect(mockPerform).toHaveBeenLastCalledWith('keyboard-tap');
    haptics.segmentTick();
    expect(mockPerform).toHaveBeenLastCalledWith('segment-tick');
    haptics.reject();
    expect(mockPerform).toHaveBeenLastCalledWith('reject');
    haptics.confirm();
    expect(mockPerform).toHaveBeenLastCalledWith('confirm');
    haptics.toggleOn();
    expect(mockPerform).toHaveBeenLastCalledWith('toggle-on');
    haptics.toggleOff();
    expect(mockPerform).toHaveBeenLastCalledWith('toggle-off');
    haptics.longPress();
    expect(mockPerform).toHaveBeenLastCalledWith('long-press');
    haptics.swipeThreshold();
    expect(mockPerform).toHaveBeenLastCalledWith('gesture-start');
  });

  it('throttles H7 weight steps to at least 40 ms apart', () => {
    haptics.weightStep();
    expect(mockPerform).toHaveBeenCalledTimes(1);
    expect(mockPerform).toHaveBeenLastCalledWith('clock-tick');
    now += 10;
    haptics.weightStep();
    haptics.weightStep();
    expect(mockPerform).toHaveBeenCalledTimes(1);
    now += 30; // 40 ms total since the last played tick
    haptics.weightStep();
    expect(mockPerform).toHaveBeenCalledTimes(2);
    expect(mockPerform).toHaveBeenLastCalledWith('clock-tick');
  });

  it('uses the native composition for H9 and H10, falling back when unsupported', () => {
    haptics.todayGauge(5);
    expect(mockNative.playGaugeTicks).toHaveBeenCalledWith(5);
    expect(mockPerform).not.toHaveBeenCalled();
    haptics.targetCrossed();
    expect(mockNative.playTargetCrossed).toHaveBeenCalled();
    expect(mockPerform).not.toHaveBeenCalled();

    mockNative.isSupported.mockReturnValue(false);
    haptics.todayGauge(3);
    expect(mockPerform).toHaveBeenLastCalledWith('segment-frequent-tick');
    haptics.targetCrossed();
    expect(mockPerform).toHaveBeenLastCalledWith('confirm');
  });

  it('routes H11-H15 and falls back when compositions are unsupported', () => {
    haptics.checkinApplied();
    expect(mockPerform).toHaveBeenLastCalledWith('confirm');
    haptics.stepsGoalReached();
    expect(mockPerform).toHaveBeenLastCalledWith('confirm');
    haptics.daySwapped();
    expect(mockPerform).toHaveBeenLastCalledWith('confirm');
    haptics.newPhaseStarted();
    expect(mockNative.playNewPhase).toHaveBeenCalled();
    haptics.goalReached();
    expect(mockNative.playTargetCrossed).toHaveBeenCalled();
    mockNative.isSupported.mockReturnValue(false);
    haptics.newPhaseStarted();
    expect(mockPerform).toHaveBeenLastCalledWith('confirm');
    haptics.goalReached();
    expect(mockPerform).toHaveBeenLastCalledWith('confirm');
  });

  it('reports the system touch feedback status from the native module', () => {
    expect(haptics.systemFeedbackEnabled()).toBe(true);
    mockNative.isSystemFeedbackEnabled.mockReturnValueOnce(false);
    expect(haptics.systemFeedbackEnabled()).toBe(false);
  });

  it('stays silent when muted', () => {
    haptics.setEnabled(false);
    haptics.tap();
    haptics.numberPadKey();
    haptics.segmentTick();
    haptics.reject();
    haptics.confirm();
    haptics.toggleOn();
    haptics.toggleOff();
    haptics.longPress();
    haptics.weightStep();
    haptics.swipeThreshold();
    haptics.todayGauge(4);
    haptics.targetCrossed();
    haptics.checkinApplied();
    haptics.newPhaseStarted();
    haptics.goalReached();
    haptics.stepsGoalReached();
    haptics.daySwapped();
    expect(mockPerform).not.toHaveBeenCalled();
    expect(mockNative.playGaugeTicks).not.toHaveBeenCalled();
    expect(mockNative.playTargetCrossed).not.toHaveBeenCalled();
    expect(mockNative.playNewPhase).not.toHaveBeenCalled();
    haptics.setEnabled(true);
  });
});
