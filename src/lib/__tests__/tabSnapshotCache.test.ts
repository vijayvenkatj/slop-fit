import { notifyDataChanged, onDataChanged } from '../../state/dataEvents';
import { invalidateTabCoachSnapshot, loadTabCoachSnapshot } from '../../state/tabSnapshotCache';

const mockLoad = jest.fn(async (today: string) => ({ today }));
jest.mock('@/db/coach', () => ({ loadCoachSnapshot: (date: string) => mockLoad(date) }), { virtual: true });

const day = '2026-12-21';

beforeEach(() => {
  invalidateTabCoachSnapshot();
  mockLoad.mockClear();
});

it('shares pending and completed reads between tabs, then refreshes on a new day', async () => {
  const first = loadTabCoachSnapshot(day);
  expect(loadTabCoachSnapshot(day)).toBe(first);
  await first;
  expect(loadTabCoachSnapshot(day)).toBe(first);
  expect(mockLoad).toHaveBeenCalledTimes(1);
  expect((await loadTabCoachSnapshot('2026-12-22')).today).toBe('2026-12-22');
  expect(mockLoad).toHaveBeenCalledTimes(2);
});

it('invalidates before subscribers refresh and retries a failed read', async () => {
  mockLoad.mockRejectedValueOnce(new Error('read failed'));
  await expect(loadTabCoachSnapshot(day)).rejects.toThrow('read failed');
  const previous = await loadTabCoachSnapshot(day);
  const read = jest.fn(() => loadTabCoachSnapshot(day));
  const unsubscribe = onDataChanged(read);
  notifyDataChanged({ type: 'logsDeleted', entries: [] });
  unsubscribe();
  expect(read).toHaveBeenCalledTimes(1);
  expect(await loadTabCoachSnapshot(day)).not.toBe(previous);
  expect(mockLoad).toHaveBeenCalledTimes(3);
});

it('keeps the newer read when an invalidated request fails late', async () => {
  let rejectOld!: (error: Error) => void;
  mockLoad.mockImplementationOnce(() => new Promise((_, reject) => { rejectOld = reject; }));
  const previous = loadTabCoachSnapshot(day);
  notifyDataChanged();
  const current = loadTabCoachSnapshot(day);
  rejectOld(new Error('stale read'));
  await expect(previous).rejects.toThrow('stale read');
  expect(loadTabCoachSnapshot(day)).toBe(current);
});
