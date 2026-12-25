import { expect, it } from 'vitest';
import { selectAdapter } from '../../src/lib/server/immich/index.ts';

it('picks an adapter by major version and names unsupported ones', () => {
  const pick = (major: number) => selectAdapter('http://immich', { major, minor: 9, patch: 9 });
  expect(pick(4).supports.major).toBe(4);
  expect(() => pick(3)).toThrow(/3\.9\.9/);
  expect(() => pick(5)).toThrow(/5\.9\.9/);
});
