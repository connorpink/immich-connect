import { expect, it } from 'vitest';
import { readConfig } from '../../src/lib/server/config.ts';

const valid = {
  ORIGIN: 'https://connect.example.com',
  IMMICH_URL: 'http://immich:2283',
  DATABASE_URL: 'postgres://connect@db/connect',
  CONNECT_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};

it.each([
  ['https://Connect.Example.com', 'https://connect.example.com'],
  ['https://connect.example.com:443', 'https://connect.example.com'],
  ['https://connect.example.com/', 'https://connect.example.com'],
  ['http://192.0.2.1:80', 'http://192.0.2.1'],
  ['http://localhost:13200', 'http://localhost:13200'],
])('reads the address %s as browsers send it', (given, expected) => {
  expect(readConfig({ ...valid, ORIGIN: given }).ORIGIN).toBe(expected);
});

it.each([
  'https://example.com/connect',
  'https://example.com/?a=b',
  'https://me@example.com',
  'example.com',
  'ftp://example.com',
])('refuses %s, which no request could match', (given) => {
  expect(() => readConfig({ ...valid, ORIGIN: given })).toThrow('ORIGIN: ');
});

it('uses the default for a setting that is left empty', () => {
  const empty = {
    LOG_LEVEL: '',
    LOGIN_ATTEMPTS_PER_MINUTE: '',
    PUSH_HOSTS: '',
    PASSWORD_LOGIN: '',
  };
  expect(readConfig({ ...valid, ...empty })).toEqual(readConfig(valid));
  expect(readConfig(valid).PUSH_HOSTS).toContain('push.apple.com');
  expect(() => readConfig({ ...valid, IMMICH_URL: '' })).toThrow('IMMICH_URL: ');
});

it('does not repeat a wrong key in the error', () => {
  const read = () => readConfig({ ...valid, CONNECT_ENCRYPTION_KEY: 'c2VjcmV0' });
  expect(read).toThrow('CONNECT_ENCRYPTION_KEY: must be 32 random bytes');
  expect(read).not.toThrow('c2VjcmV0');
});
