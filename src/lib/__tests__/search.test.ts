import {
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
