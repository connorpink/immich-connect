import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { open, seal } from '../../src/lib/server/crypto.ts';
import { redact } from '../../src/lib/server/log.ts';

describe('sealed secrets', () => {
  const key = randomBytes(32);
  const sealed = seal(key, 'share-key', 'message-1', 'the secret');

  it('open with the right key and place only', () => {
    expect(open(key, 'share-key', 'message-1', sealed)).toBe('the secret');
    expect(() => open(key, 'share-key', 'message-2', sealed)).toThrow();
    expect(() => open(key, 'immich-session', 'message-1', sealed)).toThrow();
    expect(() => open(randomBytes(32), 'share-key', 'message-1', sealed)).toThrow();
  });

  it('detect tampering', () => {
    const changed = Buffer.from(sealed);
    changed[changed.length - 1]! ^= 1;
    expect(() => open(key, 'share-key', 'message-1', changed)).toThrow();
  });

  it('look different each time', () => {
    expect(seal(key, 'share-key', 'message-1', 'the secret').equals(sealed)).toBe(false);
  });
});

it('logs never contain secrets or message text', () => {
  const fields = { password: 'a', immichToken: 'b', shareKey: 'c', cookie: 'd', body: 'e' };
  expect(Object.values(redact(fields)).every((value) => value === '[redacted]')).toBe(true);
  expect(redact({ userId: 'u1' })).toEqual({ userId: 'u1' });
});
