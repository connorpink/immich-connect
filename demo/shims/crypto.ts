/** Stands in for `node:crypto`: the same algorithms, written in JavaScript. */
import { Buffer } from 'buffer';
import { gcm } from '@noble/ciphers/aes.js';
import { sha256 } from '@noble/hashes/sha2.js';

const TAG_BYTES = 16;

export const randomUUID = () => crypto.randomUUID();
export const randomBytes = (size: number) =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(size)));

const bytes = (value: string | Uint8Array) =>
  typeof value === 'string' ? Buffer.from(value, 'utf8') : value;

/** AES-256-GCM only: everything is worked out in `update`, since callers pass all of it at once. */
export function createCipheriv(_name: string, key: Uint8Array, iv: Uint8Array) {
  let aad: Uint8Array | undefined;
  let tag: Uint8Array = new Uint8Array();
  return {
    setAAD: (value: Uint8Array) => void (aad = value),
    update(value: string | Uint8Array) {
      const sealed = gcm(key, iv, aad).encrypt(bytes(value));
      tag = sealed.slice(-TAG_BYTES);
      return Buffer.from(sealed.slice(0, -TAG_BYTES));
    },
    final: () => Buffer.alloc(0),
    getAuthTag: () => Buffer.from(tag),
  };
}

export function createDecipheriv(_name: string, key: Uint8Array, iv: Uint8Array) {
  let aad: Uint8Array | undefined;
  let tag: Uint8Array = new Uint8Array();
  return {
    setAAD: (value: Uint8Array) => void (aad = value),
    setAuthTag: (value: Uint8Array) => void (tag = value),
    update: (value: Uint8Array) =>
      Buffer.from(gcm(key, iv, aad).decrypt(Buffer.concat([value, tag]))),
    final: () => Buffer.alloc(0),
  };
}

export function createHash(name: string) {
  if (name !== 'sha256') throw new Error(`The demo has no ${name}`);
  const parts: Uint8Array[] = [];
  const hash = {
    update(value: string | Uint8Array) {
      parts.push(bytes(value));
      return hash;
    },
    digest: () => Buffer.from(sha256(Buffer.concat(parts))),
  };
  return hash;
}
