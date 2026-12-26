import type { SavePhotoResult } from '#lib/contracts.ts';
import { getConfig } from './config.ts';
import { open, seal } from './crypto.ts';
import type { Db } from './db/index.ts';
import { AppError, notFound } from './errors.ts';
import { ExpiringMap } from './expiring-map.ts';
import { asUser, type Viewer } from './identity.ts';
import {
  getImmich,
  ImmichError,
  type ImmichAsset,
  type MediaCredential,
  type MediaVariant,
} from './immich/index.ts';
import { describeError, log } from './log.ts';

/**
 * How a recipient gets to see a photo. Share links are the only strategy today; the interface exists
 * so that native Immich sharing could replace them without touching conversations. See ADR 0003.
 */
export interface MediaAccessStrategy {
  readonly name: 'shared-link';
  grant(
    sender: Viewer,
    assetIds: string[],
    originals: boolean,
  ): Promise<{ externalId: string; secret: string }>;
  revoke(ownerToken: string, externalId: string): Promise<void>;
  credential(secret: string): MediaCredential;
}

/** One Immich share link per message. The key stays on the server. */
export const sharedLinks: MediaAccessStrategy = {
  name: 'shared-link',
  async grant(sender, assetIds, originals) {
    const { id, key } = await (
      await getImmich()
    ).createShare(sender.immichToken, assetIds, {
      originals,
    });
    return { externalId: id, secret: key };
  },
  async revoke(ownerToken, externalId) {
    await (await getImmich()).deleteShare(ownerToken, externalId);
  },
  credential: (secret) => ({ type: 'share', key: secret }),
};

const strategies = { 'shared-link': sharedLinks };

/** Encrypts a link key so that it opens only for this message. */
export const sealSecret = (messageId: string, secret: string) =>
  seal(getConfig().CONNECT_ENCRYPTION_KEY, 'share-key', messageId, secret);

/** Reverses `sealSecret`. After the encryption key was changed, old photos are gone for good. */
function openSecret(messageId: string, sealed: Buffer): string {
  try {
    return open(getConfig().CONNECT_ENCRYPTION_KEY, 'share-key', messageId, sealed);
  } catch {
    throw unavailable();
  }
}

const CHECKS_AT_ONCE = 10;

/** Someone who may be sent their own photos: the other person in a direct chat. */
export interface PhotoOwner {
  userId: string;
  immichUserId: string;
}

/**
 * Senders may share photos they own. The only other ones allowed are photos of `other`, sent back to
 * them: both people can already see those in Immich. Immich itself would allow more.
 */
export async function requireShareable(
  sender: Viewer,
  other: PhotoOwner | null,
  assetIds: string[],
): Promise<(ImmichAsset & { ownerUserId: string })[]> {
  const immich = await getImmich();
  const checked: (ImmichAsset & { ownerUserId: string })[] = [];
  for (let start = 0; start < assetIds.length; start += CHECKS_AT_ONCE) {
    const batch = assetIds.slice(start, start + CHECKS_AT_ONCE);
    const assets = await Promise.all(batch.map((id) => immich.getAsset(sender.immichToken, id)));
    for (const asset of assets) {
      const owner = [sender, other].find((person) => person?.immichUserId === asset?.ownerId);
      if (!asset || !owner || !asset.shareable)
        throw new AppError(
          'invalid_request',
          'You can only share your own photos, or send someone a photo of theirs',
        );
      checked.push({ ...asset, ownerUserId: owner.userId });
    }
  }
  return checked;
}

const CHECK_MS = 30_000;
const activeOwners = new ExpiringMap<boolean>(CHECK_MS);
const checkedShares = new ExpiringMap<Promise<string[]>>(CHECK_MS);
const unavailable = () => new AppError('photo_unavailable', 'This photo is no longer shared');

/**
 * Finds a photo that this viewer may see right now: they are a member of its conversation, it was
 * not unsent, and its owner still shares it. Everything that serves a photo starts here.
 */
async function requirePhoto(db: Db, viewer: Viewer, photoId: string) {
  const photo = await db
    .selectFrom('message_assets as photo')
    .innerJoin('messages', 'messages.id', 'photo.message_id')
    .innerJoin('conversation_members as member', (join) =>
      join
        .onRef('member.conversation_id', '=', 'messages.conversation_id')
        .on('member.user_id', '=', viewer.userId)
        // Nothing from before this member was added.
        .onRef('member.joined_seq', '<', 'messages.seq'),
    )
    .leftJoin('media_grants as grant', 'grant.message_id', 'messages.id')
    .innerJoin('identities', 'identities.user_id', 'photo.owner_id')
    .select([
      'photo.message_id',
      'photo.immich_asset_id',
      'photo.owner_id',
      'photo.kind',
      'photo.removed_at',
      'grant.strategy',
      'grant.external_id',
      'grant.secret',
      'grant.status',
      'messages.deleted_at',
      'messages.allow_save',
      'messages.sender_id',
      'identities.external_id as owner_immich_id',
    ])
    .where('photo.id', '=', photoId)
    .executeTakeFirst();
  if (!photo) throw notFound('Photo');
  if (photo.deleted_at || photo.removed_at) throw unavailable();
  if (photo.owner_id !== photo.sender_id) {
    // Sent back to its owner, so there is no link. Immich decides whether this viewer may see it.
    const credential: MediaCredential = { type: 'session', token: viewer.immichToken };
    return { ...photo, credential };
  }
  if (photo.status !== 'active' || !photo.secret || !photo.strategy || !photo.external_id)
    throw unavailable();

  // Two cases in which an Immich share link keeps working although it should not.
  if (!(await isOwnerActive(viewer, photo.owner_immich_id))) throw unavailable();
  const locked = await removeLockedPhotos(db, photo.owner_id, photo.message_id, photo.external_id);
  if (locked.includes(photo.immich_asset_id)) throw unavailable();

  const secret = openSecret(photo.message_id, photo.secret);
  return { ...photo, credential: strategies[photo.strategy].credential(secret) };
}

/** Streams a photo from a message. */
export async function openMessagePhoto(
  db: Db,
  viewer: Viewer,
  photoId: string,
  variant: MediaVariant,
  range: string | null,
): Promise<Response> {
  const photo = await requirePhoto(db, viewer, photoId);
  if (variant === 'video' && photo.kind !== 'video') throw notFound('Video');
  const immich = await getImmich();
  const file = await goneIfRefused(
    immich.openMedia(photo.credential, photo.immich_asset_id, variant, range),
  );
  const mayHaveOriginal =
    photo.owner_id === viewer.userId || photo.allow_save || photo.credential.type === 'session';
  if (variant === 'video' && !mayHaveOriginal) {
    try {
      await requireConvertedFile(db, photo, file);
    } catch (error) {
      await file.body?.cancel();
      throw error;
    }
  }
  return file;
}

const convertedFiles = new ExpiringMap<true>(CHECK_MS);

/**
 * Immich plays the original of a video it did not convert, with the location in it, and does not say
 * so. Only the owner can find out. The size is compared too, so this is about the file that is
 * really being sent. Refuses when in doubt.
 */
async function requireConvertedFile(
  db: Db,
  photo: { owner_id: string; immich_asset_id: string },
  file: Response,
) {
  // Of a part, "bytes 0-99/1234" tells the whole size.
  const size = Number(
    file.headers.get('content-range')?.split('/')[1] ?? file.headers.get('content-length') ?? NaN,
  );
  const known = `${photo.immich_asset_id} ${size}`;
  if (convertedFiles.get(known)) return;
  const immich = await getImmich();
  const converted =
    Number.isSafeInteger(size) &&
    (await asUser(db, photo.owner_id, (token) =>
      immich.isConverted(token, photo.immich_asset_id, size),
    ));
  if (converted === null)
    throw new AppError('forbidden', 'This video can be played once its sender opens Connect again');
  if (!converted)
    throw new AppError(
      'forbidden',
      'This video cannot be played, because only the original exists and the sender did not allow saving',
    );
  convertedFiles.set(known, true);
}

/**
 * For sending without permission to save: refuses videos that recipients could not play, see
 * `requireConvertedFile`. Tells the sender now instead of the recipients later.
 */
export async function requireConverted(sender: Viewer, videoIds: string[]) {
  const immich = await getImmich();
  for (let start = 0; start < videoIds.length; start += CHECKS_AT_ONCE) {
    const batch = videoIds.slice(start, start + CHECKS_AT_ONCE);
    const converted = await Promise.all(
      batch.map((id) => immich.isConverted(sender.immichToken, id)),
    );
    if (converted.includes(false))
      throw new AppError(
        'invalid_request',
        'Immich has only the original of a video, which can contain its location. Allow saving to send it anyway.',
      );
  }
}

/**
 * Streams a photo as sharp as the browser can show it. That can be the original with its location, so
 * people who may not save the photo get the preview instead.
 */
export async function openFullPhoto(
  db: Db,
  viewer: Viewer,
  photoId: string,
  accept: string,
): Promise<Response> {
  const photo = await requirePhoto(db, viewer, photoId);
  const immich = await getImmich();
  const own = photo.owner_id === viewer.userId;
  if (own || photo.allow_save || photo.credential.type === 'session') {
    // The sender's own link may not allow originals, but their login does.
    const credential: MediaCredential = own
      ? { type: 'session', token: viewer.immichToken }
      : photo.credential;
    const full = await goneIfRefused(immich.openFull(credential, photo.immich_asset_id, accept));
    if (full) return full;
  }
  return goneIfRefused(immich.openMedia(photo.credential, photo.immich_asset_id, 'preview'));
}

/** The link was deleted in Immich, or the photo is in the trash. */
async function goneIfRefused<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ImmichError && error.reason !== 'unavailable') throw unavailable();
    throw error;
  }
}

/**
 * Puts a photo into the viewer's own Immich. Their own photo only joins the album. Someone else's is
 * copied, original and all, streamed from Immich to Immich: Connect keeps nothing. Copying needs
 * either the permission of the sender, or to be the one who sent a photo of the other person: then
 * Immich itself decides, as it does when they download it there.
 */
export async function savePhoto(
  db: Db,
  viewer: Viewer,
  photoId: string,
  albumId?: string,
): Promise<SavePhotoResult['result']> {
  const photo = await requirePhoto(db, viewer, photoId);
  const immich = await getImmich();
  if (photo.owner_id === viewer.userId) {
    if (!albumId) throw new AppError('invalid_request', 'This photo is already yours');
    const asset = await immich.getAsset(viewer.immichToken, photo.immich_asset_id);
    if (asset?.trashed) return 'trashed';
    if (!asset?.shareable) throw unavailable();
    await immich.addToAlbum(viewer.immichToken, albumId, [asset.id]);
    return 'added';
  }
  const sentByMe = photo.sender_id === viewer.userId;
  if (!sentByMe && !photo.allow_save)
    throw new AppError('forbidden', 'The sender did not allow saving');
  const original = await goneIfRefused(
    immich.openOriginal(photo.credential, photo.immich_asset_id),
  );
  let copy: { id: string; duplicate: boolean };
  try {
    copy = await immich.upload(viewer.immichToken, original);
  } catch (error) {
    await original.response.body?.cancel().catch(() => {});
    if (error instanceof ImmichError && error.reason === 'rejected')
      throw new AppError('invalid_request', 'Immich refused the file. Your storage may be full.');
    throw error;
  }
  if (copy.duplicate && (await immich.getAsset(viewer.immichToken, copy.id))?.trashed)
    return 'trashed';
  if (albumId) await immich.addToAlbum(viewer.immichToken, albumId, [copy.id]);
  return copy.duplicate ? 'already' : 'saved';
}

/** Share links of deleted users keep working in Immich, so this has to be checked here. */
async function isOwnerActive(viewer: Viewer, ownerImmichId: string): Promise<boolean> {
  if (ownerImmichId === viewer.immichUserId) return true;
  const known = activeOwners.get(ownerImmichId);
  if (known !== undefined) return known;
  const active = await (await getImmich()).isUserActive(viewer.immichToken, ownerImmichId);
  activeOwners.set(ownerImmichId, active);
  return active;
}

/**
 * Stops sharing photos of this message that their owner has moved to the locked folder. Returns the
 * ones found. One request covers the whole message, however many photos are being viewed.
 *
 * If none of the owner's Connect logins works in Immich, this cannot be checked, and the photos stay
 * available until they log in again (documented in docs/security.md).
 */
async function removeLockedPhotos(
  db: Db,
  ownerId: string,
  messageId: string,
  shareId: string,
): Promise<string[]> {
  const recent = checkedShares.get(messageId);
  if (recent) return recent;
  const check = (async () => {
    const immich = await getImmich();
    const found = await asUser(db, ownerId, async (token) => ({
      token,
      locked: await immich.listLockedInShare(token, shareId),
    }));
    if (!found) return [];
    const { token, locked } = found;
    if (locked.length === 0) return [];
    await db
      .updateTable('message_assets')
      .set({ removed_at: new Date() })
      .where('message_id', '=', messageId)
      .where('immich_asset_id', 'in', locked)
      .execute();
    try {
      await immich.removeFromShare(token, shareId, locked);
    } catch (error) {
      log.warn('locked photo is still in its share link', { reason: describeError(error) });
    }
    return locked;
  })();
  checkedShares.set(messageId, check);
  check.catch(() => checkedShares.delete(messageId));
  return check;
}

/**
 * Stops access at once, then deletes the link in Immich. If that has to wait (the owner is logged
 * out, or Immich is down), it is retried at the owner's next login.
 */
export async function revokeMessageMedia(db: Db, messageId: string) {
  const grant = await db
    .updateTable('media_grants')
    .set({ status: 'revoke_pending', secret: null })
    .where('message_id', '=', messageId)
    .where('status', '=', 'active')
    .returning('owner_id')
    .executeTakeFirst();
  if (!grant) return;
  await asUser(db, grant.owner_id, (token) => finishRevocations(db, grant.owner_id, token));
}

/**
 * Deletes the links of unsent messages that are still in Immich. Stops at the first failure and
 * tries again at the next login. Throws only when Immich no longer accepts the token.
 */
export async function finishRevocations(db: Db, ownerId: string, ownerToken: string) {
  const pending = await db
    .selectFrom('media_grants')
    .select(['message_id', 'strategy', 'external_id'])
    .where('owner_id', '=', ownerId)
    .where('status', '=', 'revoke_pending')
    .execute();
  for (const grant of pending) {
    try {
      await strategies[grant.strategy].revoke(ownerToken, grant.external_id);
      await db
        .updateTable('media_grants')
        .set({ status: 'revoked' })
        .where('message_id', '=', grant.message_id)
        .execute();
    } catch (error) {
      if (error instanceof ImmichError && error.reason === 'unauthorized') throw error;
      log.warn('share link not deleted yet', { reason: describeError(error) });
      return;
    }
  }
}

/** At login, notices photos that were locked while their owner had no Connect session. */
export async function recheckSharedPhotos(db: Db, ownerId: string) {
  const grants = await db
    .selectFrom('media_grants')
    .select(['message_id', 'external_id'])
    .where('owner_id', '=', ownerId)
    .where('status', '=', 'active')
    .execute();
  for (const grant of grants)
    await removeLockedPhotos(db, ownerId, grant.message_id, grant.external_id);
}
