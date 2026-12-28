import { expect, it } from 'vitest';
import { isEmoji, REACTIONS } from '#lib/contracts.ts';
import groups from '#lib/emojis.json';

it('offers only emojis that the server accepts, each once', () => {
  const emojis = groups.flatMap((group) => group.emojis.map(([emoji]) => emoji!));
  expect(emojis.length).toBeGreaterThan(1500);
  expect(emojis.filter((emoji) => !isEmoji(emoji))).toEqual([]);
  expect(new Set(emojis).size).toBe(emojis.length);
  // The same characters as in the short list, or people's reactions would not count together.
  expect(emojis).toEqual(expect.arrayContaining(Object.keys(REACTIONS)));
  // The database has room for 16.
  expect(emojis.filter((emoji) => [...emoji].length > 16)).toEqual([]);
});
