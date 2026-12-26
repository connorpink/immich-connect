import { expect, it } from 'vitest';
import { canShow } from '../../src/lib/server/immich/v4/can-show.ts';

const chrome = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8';
const safari =
  'image/webp,image/avif,image/jxl,image/heic,image/heic-sequence,video/*;q=0.8,*/*;q=0.5';

it.each([
  ['image/jpeg', '', true],
  ['image/jpeg; charset=binary', chrome, true],
  ['image/heic', chrome, false],
  ['image/heic', safari, true],
  ['IMAGE/HEIC', safari, true],
  ['image/x-canon-cr2', safari, false],
  ['image/tiff', chrome, false],
  // Can contain scripts.
  ['image/svg+xml', chrome, false],
  ['text/html', '*/*,text/html', false],
  ['', '', false],
])('%s with "%s": %s', (type, accept, expected) => expect(canShow(type, accept)).toBe(expected));
