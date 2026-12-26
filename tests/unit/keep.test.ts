import { expect, it } from 'vitest';
import type { Message, MessagePhoto } from '../../src/lib/contracts.ts';
import { keepable, keepPhoto } from '../../src/lib/keep.ts';

const photo = (ownerId: string) => ({ ownerId }) as MessagePhoto;
/** Ann sends two of her own photos and one of Ben's. */
const message = (canSave: boolean) =>
  ({
    senderId: 'ann',
    photoCount: 3,
    senderPhotoCount: 2,
    canSave,
    saveCount: canSave ? 2 : 0,
  }) as Message;

it.each([
  ['ann', true, { copies: 1, own: 2 }, 'own', 'copy'],
  ['ann', false, { copies: 1, own: 2 }, 'own', 'copy'],
  ['ben', true, { copies: 2, own: 1 }, 'copy', 'own'],
  ['ben', false, { copies: 0, own: 1 }, null, 'own'],
] as const)('offers %s the right thing (saving allowed: %s)', (me, canSave, all, hers, his) => {
  expect(keepable(message(canSave), me)).toEqual(all);
  expect(keepPhoto(message(canSave), photo('ann'), me)).toBe(hers);
  expect(keepPhoto(message(canSave), photo('ben'), me)).toBe(his);
});
