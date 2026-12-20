import { HEALTH_CONNECT_PROMPTED_KEY, syncHealthConnectSteps, syncHealthConnectStepsWithPrompt } from '../healthConnect';
import { SAMSUNG_CACHE_KEY, STEP_SOURCE_KEY } from '../stepSource';

const mockSettings = new Map<string, string>();
const mockRead = jest.fn();
const mockHasPermission = jest.fn();
const mockRequestPermission = jest.fn();
const mockWrite = jest.fn();
const mockDelete = jest.fn();
const mockNotify = jest.fn();

jest.mock('expo-modules-core', () => ({
  requireNativeModule: () => ({
    isAvailable: () => true,
    hasStepsPermission: () => mockHasPermission(),
    requestStepsPermission: () => mockRequestPermission(),
    readDailySteps: (...args: unknown[]) => mockRead(...args),
  }),
}));
jest.mock(
  '@/db/repo',
  () => ({
    getSetting: async (key: string) => mockSettings.get(key) ?? null,
    setSetting: async (key: string, value: string) => mockSettings.set(key, value),
  }),
  { virtual: true },
);
jest.mock(
  '@/db/coach',
  () => ({
    listSteps: async () => [
      { date: '2026-12-19', count: 100, source: 'manual' },
      { date: '2026-12-20', count: 700, source: 'health_connect' },
    ],
    upsertHealthSteps: (...args: unknown[]) => mockWrite(...args),
    deleteSteps: (...args: unknown[]) => mockDelete(...args),
  }),
  { virtual: true },
);
jest.mock('@/state/dataEvents', () => ({ notifyDataChanged: () => mockNotify() }), { virtual: true });

const totals = [
  { date: '2026-12-19', count: 300 },
  { date: '2026-12-20', count: 350 },
];

beforeEach(() => {
  mockSettings.clear();
  mockRead.mockReset();
  mockHasPermission.mockReset();
  mockRequestPermission.mockReset();
  mockWrite.mockReset();
  mockDelete.mockReset();
  mockNotify.mockReset();
  mockHasPermission.mockResolvedValue(true);
  mockRequestPermission.mockResolvedValue(true);
  mockRead.mockResolvedValue(JSON.stringify(totals));
});

describe('Health Connect step sync', () => {
  test('automatic mode reads once, keeps manual entries and writes only changed days', async () => {
    const first = await syncHealthConnectSteps();
    expect(mockRead).toHaveBeenCalledWith(expect.any(String), expect.any(String), false);
    expect(mockWrite).toHaveBeenCalledWith([totals[1]]);
    expect(first).toEqual({ status: 'ok', days: 2, changed: true });
    expect(mockSettings.get('healthConnectLastRead')).toBeTruthy();
    expect(mockNotify).toHaveBeenCalledTimes(1);

    mockWrite.mockClear();
    mockRead.mockResolvedValue(JSON.stringify([{ date: '2026-12-19', count: 300 }, { date: '2026-12-20', count: 700 }]));
    const second = await syncHealthConnectSteps();
    expect(second).toEqual({ status: 'ok', days: 2, changed: false });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  test('removes stale automatic rows that Health Connect no longer returns', async () => {
    mockRead.mockResolvedValue(JSON.stringify([{ date: '2026-12-19', count: 300 }]));
    const result = await syncHealthConnectSteps();
    expect(result).toEqual({ status: 'ok', days: 1, changed: true });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockDelete).toHaveBeenCalledWith('2026-12-20');
  });

  test('Samsung only keeps its own cache, leaves automatic rows alone and reports empty data', async () => {
    mockSettings.set(STEP_SOURCE_KEY, 'samsung');
    const result = await syncHealthConnectSteps();
    expect(mockRead).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), true);
    expect(result).toEqual({ status: 'ok', days: 2, changed: true });
    expect(mockSettings.get(SAMSUNG_CACHE_KEY)).toBe(JSON.stringify(totals));
    expect(mockSettings.get('samsungLastRead')).toBeTruthy();
    expect(mockWrite).not.toHaveBeenCalled();

    mockRead.mockResolvedValue('[]');
    const empty = await syncHealthConnectSteps();
    expect(empty).toEqual({ status: 'ok', days: 0, changed: true });
    expect(mockSettings.get(SAMSUNG_CACHE_KEY)).toBe('[]');
  });

  test('manual mode never reads and malformed native data reports an error', async () => {
    mockSettings.set(STEP_SOURCE_KEY, 'off');
    expect((await syncHealthConnectSteps()).status).toBe('off');
    expect(mockRead).not.toHaveBeenCalled();

    mockSettings.set(STEP_SOURCE_KEY, 'on');
    mockRead.mockResolvedValue('not json');
    expect(await syncHealthConnectSteps()).toEqual({ status: 'error', days: 0, changed: false });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockSettings.get('healthConnectLastRead')).toBeUndefined();
  });

  test('a failed native read leaves cached automatic steps alone', async () => {
    mockRead.mockRejectedValue(new Error('read failed'));
    expect(await syncHealthConnectSteps()).toEqual({ status: 'error', days: 0, changed: false });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockSettings.get('healthConnectLastRead')).toBeUndefined();
  });

  test('fresh install asks for Steps permission once, then syncs after a grant', async () => {
    let granted = false;
    mockHasPermission.mockImplementation(async () => granted);
    mockRequestPermission.mockImplementation(async () => {
      granted = true;
      return true;
    });
    expect(await syncHealthConnectStepsWithPrompt()).toEqual({ status: 'ok', days: 2, changed: true });
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    expect(mockSettings.get(HEALTH_CONNECT_PROMPTED_KEY)).toBe('1');
  });

  test('a declined permission prompt is not repeated on later opens', async () => {
    mockHasPermission.mockResolvedValue(false);
    mockRequestPermission.mockResolvedValue(false);
    expect(await syncHealthConnectStepsWithPrompt()).toEqual({ status: 'permission', days: 0, changed: false });
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    expect(await syncHealthConnectStepsWithPrompt()).toEqual({ status: 'permission', days: 0, changed: false });
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
  });

  test('manual entry mode never prompts for Health Connect permission', async () => {
    mockSettings.set(STEP_SOURCE_KEY, 'off');
    mockHasPermission.mockResolvedValue(false);
    expect(await syncHealthConnectStepsWithPrompt()).toEqual({ status: 'off', days: 0, changed: false });
    expect(mockRequestPermission).not.toHaveBeenCalled();
  });
});
