import { expect, it } from 'vitest';
import { excerpt, searchWords } from '../../src/lib/search.ts';

/** The excerpt with its matches in brackets. */
const show = (body: string, query: string) =>
  excerpt(body, query)
    .map(({ text, hit }) => (hit ? `[${text}]` : text))
    .join('');

it('splits a search into words', () => {
  expect(searchWords('  beach   sunset beach ')).toEqual(['beach', 'sunset']);
  expect(searchWords('   ')).toEqual([]);
  // The same letter, typed in two parts.
  expect(searchWords('cafe\u0301')).toEqual(['caf\u00e9']);
});

it.each([
  ['A sunset at the beach', 'beach SUN', 'A [sun]set at the [beach]'],
  ['A sunset', 'sun sunset', 'A [sunset]'],
  ['Costs 5$ (or 100%)', '5$ (or 100%', 'Costs [5$] [(or] [100%])'],
  ['a-b/c \\ [x]', 'a-b/c \\ [x]', '[a-b/c] [\\] [[x]]'],
  ['Line one\n\nline two', 'two', 'Line one line [two]'],
  ['ÉTÉ à Paris', 'été', '[ÉTÉ] à Paris'],
  ['Party 🎉 today', '🎉', 'Party [🎉] today'],
  ['No match here', 'zebra', 'No match here'],
  ['Anything', '', 'Anything'],
])('marks the matches in %j for %j', (body, query, expected) => {
  expect(show(body, query)).toBe(expected);
});

it('starts a long message near the first match', () => {
  const long = `${'word '.repeat(100)}the needle is here`;
  expect(show(long, 'needle')).toMatch(/^…(word ){1,5}the \[needle\] is here$/);
  // Without a space nearby it starts at the match, never inside an emoji.
  expect(show(`${'🎄'.repeat(100)}needle`, 'needle')).toBe('…[needle]');
});
