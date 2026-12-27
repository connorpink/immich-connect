import { MAX_PHOTOS_PER_MESSAGE, type LibraryPhoto } from './contracts.ts';
import { isSendable } from './sendable.ts';

/** One page of a list. */
interface Page {
  photos: LibraryPhoto[];
  nextCursor: string | null;
}

/** What `wholeList` found, and why something may be missing. */
export interface WholeList {
  /** Photos that may be sent in this chat, without those chosen before. */
  photos: LibraryPhoto[];
  /** How many were skipped because they belong to someone who is not in this chat. */
  notSendable: number;
  /** One message cannot hold everything. */
  tooMany: boolean;
}

/**
 * Goes through every page of an album or another list and collects what can be sent. Stops when a
 * message is full, so a huge album does not load completely. `load` fetches one page.
 */
export async function wholeList(
  load: (cursor: string | null) => Promise<Page>,
  chosen: LibraryPhoto[],
  otherId?: string,
): Promise<WholeList> {
  const known = new Set(chosen.map((photo) => photo.id));
  const room = MAX_PHOTOS_PER_MESSAGE - chosen.length;
  const photos: LibraryPhoto[] = [];
  let notSendable = 0;
  let cursor: string | null = null;
  do {
    const page: Page = await load(cursor);
    for (const photo of page.photos) {
      if (known.has(photo.id)) continue;
      known.add(photo.id);
      if (isSendable(photo, otherId)) photos.push(photo);
      else notSendable++;
    }
    cursor = page.nextCursor;
  } while (cursor !== null && photos.length <= room);
  return { photos: photos.slice(0, room), notSendable, tooMany: photos.length > room };
}
