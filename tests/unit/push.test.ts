import { describe, expect, it } from 'vitest';
import { PushSubscriptionRequest } from '../../src/lib/contracts.ts';
import { isPushService } from '../../src/lib/server/push.ts';

const hosts = ['push.apple.com', 'fcm.googleapis.com'];

it.each(['https://web.push.apple.com/abc', 'https://fcm.googleapis.com/fcm/send/abc'])(
  'accepts %s',
  (endpoint) => expect(isPushService(endpoint, hosts)).toBe(true),
);

it.each([
  'http://web.push.apple.com/abc',
  'https://evilpush.apple.com.example/abc',
  'https://evilpush.apple.com/abc',
  'https://example.com/push.apple.com',
  'https://example.com/?push.apple.com',
  'https://example.com#.push.apple.com',
  'https://push.apple.com@example.com/',
  'https://user:pass@web.push.apple.com/',
  'https://web.push.apple.com:8443/',
  'https://192.168.1.1/',
  'https://[::1]/',
  'https://localhost/',
  'file:///etc/passwd',
  'nonsense',
])('refuses %s', (endpoint) => expect(isPushService(endpoint, hosts)).toBe(false));

describe('a subscription', () => {
  const valid = {
    endpoint: 'https://web.push.apple.com/abc',
    keys: { p256dh: 'A'.repeat(87), auth: 'A'.repeat(22) },
  };
  it('is accepted with or without padding', () => {
    expect(PushSubscriptionRequest.parse(valid)).toEqual(valid);
    const padded = { p256dh: `${valid.keys.p256dh}=`, auth: `${valid.keys.auth}==` };
    expect(PushSubscriptionRequest.parse({ ...valid, keys: padded })).toEqual(valid);
  });
  it.each([
    { keys: { ...valid.keys, auth: 'short' } },
    { keys: { ...valid.keys, p256dh: '!'.repeat(87) } },
    { endpoint: `https://web.push.apple.com/${'a'.repeat(2000)}` },
    { endpoint: 'http://web.push.apple.com/abc' },
  ])('is refused when malformed: %#', (change) =>
    expect(PushSubscriptionRequest.safeParse({ ...valid, ...change }).success).toBe(false),
  );
});
