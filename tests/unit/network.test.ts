import { expect, it } from 'vitest';
import { network } from '../../src/lib/server/http.ts';

it.each([
  ['203.0.113.7', '203.0.113.7'],
  ['::ffff:203.0.113.7', '203.0.113.7'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
  ['2001:DB8:0001:0002::1', '2001:db8:1:2::/64'],
  ['2001:db8::1', '2001:db8:0:0::/64'],
  ['2001:db8:0:0:ffff::', '2001:db8:0:0::/64'],
  ['::1', '0:0:0:0::/64'],
  ['fe80::1%eth0', 'fe80:0:0:0::/64'],
  ['unknown', 'unknown'],
])('counts login attempts from %s as %s', (address, expected) =>
  expect(network(address)).toBe(expected),
);

it('tells neighbouring networks apart', () =>
  expect(network('2001:db8:1:2::1')).not.toBe(network('2001:db8:1:3::1')));
