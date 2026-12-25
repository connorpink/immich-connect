import type { LibraryPhoto } from './contracts.ts';

/**
 * Whether this photo may be sent in the open chat. `otherId` is the Immich ID of the other person
 * in a direct chat, who may be sent their own photos. The server applies the same rule.
 */
export const isSendable = (photo: LibraryPhoto, otherId?: string) =>
  photo.own || photo.ownerId === otherId;
