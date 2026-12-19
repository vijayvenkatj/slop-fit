import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { Recipe, RecipeItem } from '@/lib/foods';

export interface RecipeDraftState {
  started: boolean;
  recipeId?: number;
  name: string;
  items: RecipeItem[];
  cookedWeight: string;
  portions: string;
  editingIndex: number | null;
}

interface RecipeDraftContextValue {
  draft: RecipeDraftState;
  startNew: () => void;
  startEdit: (recipe: Recipe) => void;
  setName: (name: string) => void;
  setCookedWeight: (v: string) => void;
  setPortions: (v: string) => void;
  addItem: (item: RecipeItem) => void;
  updateItem: (index: number, patch: Partial<RecipeItem>) => void;
  removeItem: (index: number) => void;
  setEditingIndex: (index: number | null) => void;
  clear: () => void;
}

const EMPTY: RecipeDraftState = {
  started: false,
  name: '',
  items: [],
  cookedWeight: '',
  portions: '',
  editingIndex: null,
};

const RecipeDraftContext = createContext<RecipeDraftContextValue>({
  draft: EMPTY,
  startNew: () => {},
  startEdit: () => {},
  setName: () => {},
  setCookedWeight: () => {},
  setPortions: () => {},
  addItem: () => {},
  updateItem: () => {},
  removeItem: () => {},
  setEditingIndex: () => {},
  clear: () => {},
});

export function useRecipeDraft() {
  return useContext(RecipeDraftContext);
}

export function RecipeDraftProvider({ children }: { children: React.ReactNode }) {
  const [draft, setDraft] = useState<RecipeDraftState>(EMPTY);

  const startNew = useCallback(() => {
    setDraft({ started: true, name: '', items: [], cookedWeight: '', portions: '', editingIndex: null });
  }, []);

  const startEdit = useCallback((recipe: Recipe) => {
    setDraft({
      started: true,
      recipeId: recipe.id,
      name: recipe.name,
      items: recipe.items.map((it) => ({ ...it })),
      cookedWeight: recipe.cookedWeight && recipe.cookedWeight > 0 ? String(recipe.cookedWeight) : '',
      portions: recipe.portions && recipe.portions > 0 ? String(recipe.portions) : '',
      editingIndex: null,
    });
  }, []);

  const setName = useCallback((name: string) => setDraft((d) => ({ ...d, name })), []);
  const setCookedWeight = useCallback((cookedWeight: string) => setDraft((d) => ({ ...d, cookedWeight })), []);
  const setPortions = useCallback((portions: string) => setDraft((d) => ({ ...d, portions })), []);
  const addItem = useCallback((item: RecipeItem) => setDraft((d) => ({ ...d, items: [...d.items, item] })), []);
  const updateItem = useCallback((index: number, patch: Partial<RecipeItem>) => {
    setDraft((d) => ({
      ...d,
      items: d.items.map((it, i) => (i === index ? { ...it, ...patch } : it)),
      editingIndex: null,
    }));
  }, []);
  const removeItem = useCallback((index: number) => {
    setDraft((d) => ({ ...d, items: d.items.filter((_, i) => i !== index) }));
  }, []);
  const setEditingIndex = useCallback((editingIndex: number | null) => setDraft((d) => ({ ...d, editingIndex })), []);
  const clear = useCallback(() => setDraft(EMPTY), []);

  const value = useMemo(
    () => ({
      draft,
      startNew,
      startEdit,
      setName,
      setCookedWeight,
      setPortions,
      addItem,
      updateItem,
      removeItem,
      setEditingIndex,
      clear,
    }),
    [draft, startNew, startEdit, setName, setCookedWeight, setPortions, addItem, updateItem, removeItem, setEditingIndex, clear],
  );
  return <RecipeDraftContext.Provider value={value}>{children}</RecipeDraftContext.Provider>;
}
