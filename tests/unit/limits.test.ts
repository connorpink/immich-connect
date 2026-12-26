import { expect, it } from 'vitest';
import { CreateGroupRequest, SearchRequest, SendMessageRequest } from '../../src/lib/contracts.ts';
import { ExpiringMap } from '../../src/lib/server/expiring-map.ts';
import { dayLabel, duration } from '../../src/lib/format.ts';
import { RateLimiter } from '../../src/lib/server/rate-limit.ts';

it('rate limits each key separately and recovers', () => {
  let now = 0;
  const limiter = new RateLimiter(2, 1000, () => now);
  limiter.check('a');
  limiter.check('a');
  expect(() => limiter.check('a')).toThrow('Too many attempts');
  expect(() => limiter.check('b')).not.toThrow();
  now = 1001;
  expect(() => limiter.check('a')).not.toThrow();
});

it('caches for a limited time and number of entries', () => {
  let now = 0;
  const map = new ExpiringMap<number>(10, 2, () => now);
  map.set('a', 1);
  map.set('b', 2);
  map.set('c', 3);
  expect([map.get('a'), map.get('b'), map.get('c')]).toEqual([undefined, 2, 3]);
  now = 11;
  expect(map.get('c')).toBeUndefined();
});

it('refuses the same photo twice in one message', () => {
  const id = '3f0b5d0e-6f3a-4f0a-9d5e-0c5f0a5d7a11';
  expect(SendMessageRequest.safeParse({ clientId: id, assetIds: [id] }).success).toBe(true);
  expect(SendMessageRequest.safeParse({ clientId: id, assetIds: [id, id] }).success).toBe(false);
});

it('refuses the null character, which the database cannot store', () => {
  const id = '3f0b5d0e-6f3a-4f0a-9d5e-0c5f0a5d7a11';
  for (const [schema, valid, field] of [
    [SendMessageRequest, { clientId: id, body: 'a' }, 'body'],
    [CreateGroupRequest, { immichUserIds: [id], title: 'a' }, 'title'],
    [SearchRequest, { query: 'a' }, 'query'],
  ] as const) {
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse({ ...valid, [field]: 'a\0b' }).success).toBe(false);
  }
});

it('formats days and durations', () => {
  const now = new Date(2026, 11, 24, 9);
  expect(dayLabel(new Date(2026, 11, 24, 0, 5).toISOString(), now)).toBe('Today');
  expect(dayLabel(new Date(2026, 11, 23, 23, 55).toISOString(), now)).toBe('Yesterday');
  expect(duration(64_400)).toBe('1:04');
});
