/** Encryption of the secrets Connect has to keep: Immich tokens, share link keys and the push key. */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** What a secret is for. A secret sealed for one purpose does not open for another. */
export type SecretPurpose = 'immich-session' | 'share-key' | 'push-key';

/**
 * AES-256-GCM. `purpose` and `owner` are authenticated, so a ciphertext copied to another row or
 * column in the database does not decrypt there.
 */
export function seal(key: Buffer, purpose: SecretPurpose, owner: string, plain: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`${purpose}:${owner}`));
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
}

/** Reverses `seal`. Throws if the key, purpose or owner differ, or if the data was changed. */
export function open(key: Buffer, purpose: SecretPurpose, owner: string, sealed: Buffer): string {
  if (sealed[0] !== VERSION) throw new Error('Unknown ciphertext version');
  const iv = sealed.subarray(1, 1 + IV_BYTES);
  const tag = sealed.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(`${purpose}:${owner}`));
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(sealed.subarray(1 + IV_BYTES + TAG_BYTES)),
    decipher.final(),
  ]).toString('utf8');
}

/** 256 random bits, for cookies and login state. */
export const randomToken = () => randomBytes(32).toString('base64url');
/** Enough for hashing random tokens. Not suitable for passwords, which Connect never stores. */
export const sha256 = (value: string) => createHash('sha256').update(value).digest();
