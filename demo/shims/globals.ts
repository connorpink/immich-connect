/** What the server expects from Node. Must be the first import of the worker. */
import { Buffer } from 'buffer';

// The `buffer` package lacks this one encoding.
const toString = Buffer.prototype.toString;
Buffer.prototype.toString = function (this: Buffer, encoding?: string, ...range: number[]) {
  if (encoding !== 'base64url') return toString.call(this, encoding as BufferEncoding, ...range);
  const text = toString.call(this, 'base64');
  return text.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

const print = { write: (line: string) => console.debug(line.trimEnd()) };
Object.assign(globalThis, {
  Buffer,
  process: {
    env: {
      ORIGIN: self.location.origin,
      IMMICH_URL: 'http://immich.invalid',
      DATABASE_URL: 'in-memory',
      CONNECT_ENCRYPTION_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString(
        'base64',
      ),
      LOGIN_ATTEMPTS_PER_MINUTE: '1000',
      LOG_LEVEL: 'warn',
    },
    stdout: print,
    stderr: { write: (line: string) => console.error(line.trimEnd()) },
  },
});
