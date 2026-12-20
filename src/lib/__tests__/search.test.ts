import {
  mealUsage,
  searchGroups,
  matchesNormalized,
  matchesQuery,
  rankSearchResults,
  queryTokens,
  searchNormalize,
  type SearchEntry,
} from '../foods';

describe('search rules (F3)', () => {
  it('matches any word, ignoring case and accents', () => {
    expect(queryTokens('  Jowar   ROTI ')).toEqual(['jowar', 'roti']);
    expect(matchesQuery('Jowar flour (raw)', 'jowar roti')).toBe(true); // jowar matches
    expect(matchesQuery('Jowar bhakri', 'jowar roti')).toBe(true); // jowar matches
    expect(matchesQuery('Crème brûlée', 'creme brulee')).toBe(true);
    expect(matchesQuery('Toor dal (raw)', 'TOOR')).toBe(true);
    expect(matchesQuery('Roti', 'dosa')).toBe(false);
    expect(matchesQuery('Anything', '   ')).toBe(true);
  });

  it('matches pre-normalized names with prepared tokens', () => {
    const haystack = searchNormalize('Crème brûlée');
    expect(matchesNormalized(haystack, queryTokens('CREME'))).toBe(true);
    expect(matchesNormalized(haystack, queryTokens('toor'))).toBe(false);
    expect(matchesNormalized(haystack, queryTokens('   '))).toBe(true);
  });

  it('puts recently logged items first, then name', () => {
    const entries: SearchEntry[] = [
      { key: 'food:1', kind: 'food', id: 1, name: 'Zucchini', lastLogged: 0 },
      { key: 'food:2', kind: 'food', id: 2, name: 'Apple', lastLogged: 0 },
      { key: 'food:3', kind: 'food', id: 3, name: 'Milk', lastLogged: 5 },
      { key: 'recipe:4', kind: 'recipe', id: 4, name: 'Dal tadka', lastLogged: 3 },
    ];
    expect(rankSearchResults(entries, '').map((e) => e.name)).toEqual([
      'Milk',
      'Dal tadka',
      'Apple',
      'Zucchini',
    ]);
    expect(rankSearchResults(entries, 'dal').map((e) => e.name)).toEqual(['Dal tadka']);
  });

  it('includes recipes in the same result pool', () => {
    const entries: SearchEntry[] = [
      { key: 'food:1', kind: 'food', id: 1, name: 'Toor dal (raw)', lastLogged: 2 },
      { key: 'recipe:2', kind: 'recipe', id: 2, name: 'Dal tadka', lastLogged: 1 },
    ];
    expect(rankSearchResults(entries, 'dal').map((e) => `${e.kind}:${e.name}`)).toEqual([
      'food:Toor dal (raw)',
      'recipe:Dal tadka',
    ]);
  });
});

describe('meal-specific suggestions', () => {
  const entries = Array.from({ length: 8 }, (_, i) => ({ key: `food:${i}`, kind: 'food' as const }));
  const items = [...entries, { key: 'recipe:1', kind: 'recipe' as const }];
  const history = [
    ...entries.slice(1, 7).map((_, i) => ({
      meal: 'breakfast' as const, itemType: 'food' as const, itemId: i + 1, count: i === 0 ? 8 : 1,
    })),
    { meal: 'dinner' as const, itemType: 'food' as const, itemId: 2, count: 50 },
    { meal: 'dinner' as const, itemType: 'recipe' as const, itemId: 1, count: 1 },
  ];

  it('keeps the four latest first, excludes other meals from frequency and never repeats a suggestion', () => {
    const groups = searchGroups(items, 'all', mealUsage(history, 'breakfast'));
    expect(groups.recent).toEqual([entries[6], entries[5], entries[4], entries[3]]);
    expect(groups.frequent).toEqual([entries[1], entries[2]]);
    expect(groups.rest).toEqual([entries[0], entries[7], items[8]]);
    expect(groups.ranked[0]).toBe(entries[6]);
    expect(groups.ranked.slice(-3)).toEqual(groups.rest);
  });

  it('keeps food and recipe ids distinct and uses all meals for ingredient search', () => {
    const dinner = mealUsage(history, 'dinner');
    expect(searchGroups(items, 'recent', dinner).ranked).toEqual([items[8], entries[2]]);
    expect(searchGroups(items, 'recipes', dinner).ranked).toEqual([items[8]]);
    expect(mealUsage(history, null).get('food:2')?.count).toBe(51);
    expect(searchGroups(items, 'recent', mealUsage(history, 'snacks')).ranked).toEqual([]);
  });
});
