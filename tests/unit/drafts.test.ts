import { expect, it } from 'vitest';
import { nextTry } from '../../src/lib/drafts.svelte.ts';

let count = 0;
const newId = () => `id-${++count}`;

it('keeps the ID while it is unknown what became of a message', () => {
  const first = nextTry(null, 'Hi', '1', newId);
  expect(first).toMatchObject({ body: 'Hi', mixed: false });
  expect(nextTry(first, 'Hi', '1', newId)).toEqual(first);
  expect(nextTry(null, 'Hi', '1', newId).clientId).not.toBe(first.clientId);
});

it('remembers that different versions were sent, also after going back to the first', () => {
  const second = nextTry(nextTry(null, 'Helo', '1', newId), 'Hello', '2', newId);
  expect(second.mixed).toBe(true);
  expect(nextTry(second, 'Hello', '2', newId).mixed).toBe(true);
  expect(nextTry(second, 'Helo', '1', newId).mixed).toBe(true);
});
