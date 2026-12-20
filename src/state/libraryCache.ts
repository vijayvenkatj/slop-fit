import type { LibraryItem } from '@/lib/foods';

/**
 * In-memory cache for the food and recipe library. Screens read it
 * synchronously so the full list renders in one frame when opened, and the
 * database layer invalidates it after any food or recipe write.
 */

interface CacheSlot {
  items: LibraryItem[] | null;
  dirty: boolean;
  version: number;
  pending: Promise<LibraryItem[]> | null;
}

const foods: CacheSlot = { items: null, dirty: true, version: 0, pending: null };
const recipes: CacheSlot = { items: null, dirty: true, version: 0, pending: null };

export function invalidateFoodsCache(): void {
  foods.version += 1;
  foods.dirty = true;
}

export function invalidateRecipesCache(): void {
  recipes.version += 1;
  recipes.dirty = true;
}

export function invalidateLibraryCache(): void {
  invalidateFoodsCache();
  invalidateRecipesCache();
}

/** Returns the cached list without touching the database, or null before first load. */
export function peekFoodsCache(): LibraryItem[] | null {
  return foods.dirty ? null : foods.items;
}

export function peekRecipesCache(): LibraryItem[] | null {
  return recipes.dirty ? null : recipes.items;
}

function resolveSync(slot: CacheSlot, loader: () => LibraryItem[]): LibraryItem[] {
  if (!slot.dirty && slot.items) return slot.items;
  const version = slot.version;
  const items = loader();
  if (version === slot.version) {
    slot.items = items;
    slot.dirty = false;
  }
  return items;
}

function loadAsync(slot: CacheSlot, loader: () => Promise<LibraryItem[]>): Promise<LibraryItem[]> {
  if (!slot.dirty && slot.items) return Promise.resolve(slot.items);
  if (slot.pending) return slot.pending;
  const pending = (async () => {
    for (;;) {
      const version = slot.version;
      const items = await loader();
      if (version === slot.version) {
        slot.items = items;
        slot.dirty = false;
        return items;
      }
    }
  })().finally(() => {
    if (slot.pending === pending) slot.pending = null;
  });
  slot.pending = pending;
  return pending;
}

export function resolveFoodsSync(loader: () => LibraryItem[]): LibraryItem[] {
  return resolveSync(foods, loader);
}

export function resolveRecipesSync(loader: () => LibraryItem[]): LibraryItem[] {
  return resolveSync(recipes, loader);
}

export function loadFoodsCache(loader: () => Promise<LibraryItem[]>): Promise<LibraryItem[]> {
  return loadAsync(foods, loader);
}

export function loadRecipesCache(loader: () => Promise<LibraryItem[]>): Promise<LibraryItem[]> {
  return loadAsync(recipes, loader);
}

/** Warm both caches after the first screen paints so opening Search is instant. */
export function prefetchLibraryCache(
  loadFoods: () => Promise<LibraryItem[]>,
  loadRecipes: () => Promise<LibraryItem[]>,
): void {
  loadFoodsCache(loadFoods).catch(() => {});
  loadRecipesCache(loadRecipes).catch(() => {});
}
