/**
 * Stands in for Immich. The demo build puts this in place of `src/lib/server/immich/index.ts`, so
 * the server uses it like the real one. When `ImmichGateway` changes, `pnpm check` fails here.
 */
import {
  ImmichError,
  type ImmichAsset,
  type ImmichGateway,
  type MediaCredential,
} from '../src/lib/server/immich/gateway.ts';
import { LIBRARIES, PARTNERS, personId, photoId, PORTRAITS, VISITOR, takenAt } from './family.ts';
import type { PersonName, PhotoName } from './family.ts';
import sizes from './photos.json' with { type: 'json' };

export * from '../src/lib/server/immich/gateway.ts';

interface Photo extends ImmichAsset {
  file: PhotoName;
}
interface Album {
  id: string;
  name: string;
  ownerId: string;
  /** Asset ID and when it was added. */
  photos: Map<string, number>;
}

const newId = (): string => crypto.randomUUID();
const names: PersonName[] = ['Maya', 'Theo', 'Nora', 'Grandpa', 'Iris'];
const people = names.map((name) => ({ id: personId(name), name }));
const photos = new Map<string, Photo>();
const albums = new Map<string, Album>();
const shares = new Map<string, { key: string; originals: boolean; photos: Set<string> }>();
const sessions = new Map<string, string>();

function addPhoto(ownerId: string, file: PhotoName, taken: string, id = newId()): string {
  const [width, height] = sizes[file] as [number, number];
  photos.set(id, {
    id,
    ownerId,
    file,
    kind: 'image',
    width,
    height,
    durationMs: null,
    takenAt: taken,
    trashed: false,
    shareable: true,
  });
  return id;
}

function addAlbum(ownerId: string, name: string, ids: string[]): string {
  const id = newId();
  albums.set(id, { id, name, ownerId, photos: new Map(ids.map((photo) => [photo, Date.now()])) });
  return id;
}

for (const { owner, album, daysAgo, photos: files } of LIBRARIES) {
  const ids = files.map((file, i) =>
    addPhoto(personId(owner), file, takenAt(daysAgo, i), photoId(file)),
  );
  if (album) addAlbum(personId(owner), album, ids);
}

const refuse = (action: string) => new ImmichError('rejected', `${action}: refused`, 400);

/** Whose session this is. */
function userOf(token: string) {
  const person = people.find(({ id }) => id === sessions.get(token));
  if (!person) throw new ImmichError('unauthorized', 'session has ended', 401);
  return person;
}

/** People whose libraries this person may look into. */
const partnersOf = (userId: string) =>
  userId === personId(VISITOR) ? people.filter(({ name }) => PARTNERS.includes(name)) : [];

function albumOf(token: string, albumId: string): Album {
  const album = albums.get(albumId);
  if (album?.ownerId !== userOf(token).id) throw refuse('open album');
  return album;
}

const mayView = (userId: string, photo: Photo) =>
  photo.ownerId === userId || partnersOf(userId).some(({ id }) => id === photo.ownerId);

/** A photo that this login or share link gives access to. */
function openable(credential: MediaCredential, assetId: string): Photo {
  const photo = photos.get(assetId);
  const allowed =
    photo &&
    (credential.type === 'session'
      ? mayView(userOf(credential.token).id, photo)
      : [...shares.values()].some((s) => s.key === credential.key && s.photos.has(assetId)));
  if (!allowed) throw refuse('open photo');
  return photo;
}

/** The demo's photos are ordinary files next to the page. */
async function openFile(file: PhotoName, small = false): Promise<Response> {
  const response = await fetch(`${__PHOTOS__}/${file}${small ? '.small' : ''}.webp`);
  if (!response.ok) throw new ImmichError('unavailable', 'photo not found');
  return new Response(await response.arrayBuffer(), { headers: { 'content-type': 'image/webp' } });
}

/** One page of a list. The cursor is the position of the next one. */
function pageOf<T>(all: T[], cursor: string | undefined, limit: number) {
  const start = Number(cursor ?? 0);
  const end = start + limit;
  return { items: all.slice(start, end), nextCursor: end < all.length ? String(end) : null };
}

const newestFirst = (a: Photo, b: Photo) => b.takenAt.localeCompare(a.takenAt);

const gateway: ImmichGateway = {
  supports: { major: 4 },

  // Neither, so that the demo never asks visitors for a password.
  loginOptions: async () => ({ password: false, oidc: { enabled: false, buttonText: '' } }),

  /** Only the demo itself logs in, with a name instead of an email address. */
  async loginWithPassword(name) {
    const user = people.find((person) => person.name === name);
    if (!user) throw refuse('log in');
    const token = newId();
    sessions.set(token, user.id);
    return { token, user };
  },
  startOidc: async () => Promise.reject(refuse('log in')),
  finishOidc: async () => Promise.reject(refuse('log in')),
  logout: async (token) => void sessions.delete(token),

  async getMe(token) {
    const user = userOf(token);
    return { ...user, email: `${user.name.toLowerCase()}@example.com` };
  },
  async listVisibleUsers(token) {
    userOf(token);
    return people;
  },
  isUserActive: async (_token, userId) => people.some(({ id }) => id === userId),

  async listAssets(token, { ownerId, cursor, limit, albumId, personId: face, before }) {
    const { id: userId } = userOf(token);
    const album = albumId ? albumOf(token, albumId) : null;
    const found = [...photos.values()]
      .filter((photo) => (album ? album.photos.has(photo.id) : photo.ownerId === userId))
      .filter((photo) => !face && (!ownerId || photo.ownerId === ownerId))
      .filter((photo) => !before || photo.takenAt < before)
      .sort(newestFirst);
    const { items, nextCursor } = pageOf(found, cursor, limit);
    return { assets: items, nextCursor };
  },

  listPartners: async (token) => partnersOf(userOf(token).id),
  async listPartnerPhotos(token, { partnerId, cursor, limit, before }) {
    if (!partnersOf(userOf(token).id).some(({ id }) => id === partnerId))
      throw refuse('list partner photos');
    const found = [...photos.values()]
      .filter((photo) => photo.ownerId === partnerId && (!before || photo.takenAt < before))
      .sort(newestFirst);
    const { items, nextCursor } = pageOf(found, cursor, limit);
    return { photos: items, nextCursor };
  },

  async listAlbums(token) {
    const { id: userId } = userOf(token);
    return [...albums.values()]
      .filter(({ ownerId }) => ownerId === userId)
      .map(({ id, name, ownerId, photos: inside }) => ({
        id,
        name,
        ownerId,
        count: inside.size,
        coverId: [...inside.keys()][0] ?? null,
        shared: false,
      }));
  },
  async findOwnAlbum(token, name) {
    const { id: userId } = userOf(token);
    const found = [...albums.values()].find((a) => a.ownerId === userId && a.name === name);
    return found?.id ?? null;
  },
  createAlbum: async (token, name) => addAlbum(userOf(token).id, name, []),
  async addToAlbum(token, albumId, assetIds) {
    const album = albumOf(token, albumId);
    for (const id of assetIds) if (!album.photos.has(id)) album.photos.set(id, Date.now());
  },
  readAlbumAdditions: async (token, albumId) => new Map(albumOf(token, albumId).photos),
  async removeFromAlbum(token, albumId, assetIds) {
    const album = albumOf(token, albumId);
    for (const id of assetIds) album.photos.delete(id);
  },

  // There are no faces in the photos.
  listPeople: async () => [],
  openPersonThumbnail: async () => Promise.reject(refuse('open person')),

  async getAsset(token, assetId) {
    const photo = photos.get(assetId);
    return photo && mayView(userOf(token).id, photo) ? photo : null;
  },
  isConverted: async () => true,

  async createShare(token, assetIds, { originals } = { originals: false }) {
    const { id: userId } = userOf(token);
    if (assetIds.some((id) => photos.get(id)?.ownerId !== userId)) throw refuse('share');
    const [id, key] = [newId(), newId()];
    shares.set(id, { key, originals, photos: new Set(assetIds) });
    return { id, key };
  },
  listLockedInShare: async () => [],
  async removeFromShare(_token, shareId, assetIds) {
    for (const id of assetIds) shares.get(shareId)?.photos.delete(id);
  },
  deleteShare: async (_token, shareId) => void shares.delete(shareId),

  async openOriginal(credential, assetId) {
    const photo = openable(credential, assetId);
    return {
      response: await openFile(photo.file),
      fileName: photo.file,
      takenAt: photo.takenAt,
      modifiedAt: photo.takenAt,
    };
  },
  async upload(token, { response, fileName, takenAt: taken }) {
    await response.body?.cancel();
    const { id: userId } = userOf(token);
    const file = fileName as PhotoName;
    const same = [...photos.values()].find((p) => p.ownerId === userId && p.file === file);
    if (same) return { id: same.id, duplicate: true };
    return { id: addPhoto(userId, file, taken), duplicate: false };
  },

  openMedia: async (credential, assetId, variant) =>
    openFile(openable(credential, assetId).file, variant === 'thumbnail'),
  openFull: async (credential, assetId) => openFile(openable(credential, assetId).file),
  async openAvatar(_token, userId) {
    const portrait = PORTRAITS[people.find(({ id }) => id === userId)?.name ?? 'Iris'];
    if (!portrait) throw refuse('open avatar');
    return openFile(portrait, true);
  },
};

export const getImmich = async (): Promise<ImmichGateway> => gateway;
