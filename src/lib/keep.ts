import type { Message, MessagePhoto } from './contracts.ts';

/**
 * What this person can put into their own Immich. Their own photos only join an album; others are
 * copied. The server decides in the end (see savePhoto in media.ts); this only decides what to offer.
 */
export function keepable(message: Message, me: string): { copies: number; own: number } {
  const others = message.photoCount - message.senderPhotoCount;
  return message.senderId === me
    ? { copies: others, own: message.senderPhotoCount }
    : { copies: message.saveCount, own: others };
}

/** The same for a single photo. Null when the sender did not allow saving. */
export function keepPhoto(
  message: Pick<Message, 'senderId' | 'canSave'>,
  photo: MessagePhoto,
  me: string,
) {
  if (photo.ownerId === me) return 'own' as const;
  const sentByMe = message.senderId === me;
  return sentByMe || (message.canSave && photo.ownerId === message.senderId) ? 'copy' : null;
}
export type Keep = ReturnType<typeof keepPhoto>;
