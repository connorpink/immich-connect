/** The adapter for Immich 4. Everything that depends on its API is in this folder. */

import * as sdk from '@immich/sdk';
import type { z } from 'zod';
import {
  ImmichError,
  type ImmichAsset,
  type ImmichGateway,
  type ImmichSession,
  type ImmichUser,
  type ListedPhoto,
  type MediaCredential,
  type MediaVariant,
} from '../gateway.ts';
import { restrictedFetch } from './allowed.ts';
import { canShow } from './can-show.ts';
import * as schemas from './schemas.ts';
import { multipart, readLines, timeOfUuid } from './streams.ts';

const TIMEOUT_MS = 15_000;
/** Covers the whole copy, which for a long video can take a while. */
const UPLOAD_TIMEOUT_MS = 30 * 60_000;
/** Limits the requests behind one page when a partner has few photos per month. */
const MONTHS_PER_PAGE = 12;
/** Shown to the user under "Authorized devices" in Immich. */
const DEVICE = {
  'user-agent': 'immich-connect',
  devicemodel: 'Immich Connect',
  devicetype: 'Server',
};

/**
 * Shows a photo as it was cropped or turned in Immich, if it was. Links always do, but logins must ask:
 * without this, people would see something else than what they send.
 */
const AS_EDITED = 'edited=true';

const toUser = (dto: z.infer<typeof schemas.user>): ImmichUser => ({
  id: dto.id,
  name: dto.name?.trim() || 'Unnamed user',
});

/** Translates Immich's description of a photo into Connect's. */
export const toAsset = (dto: z.infer<typeof schemas.asset>): ImmichAsset => ({
  id: dto.id,
  ownerId: dto.ownerId,
  kind: dto.type === 'VIDEO' ? 'video' : 'image',
  width: dto.width,
  height: dto.height,
  durationMs: dto.duration,
  takenAt: dto.fileCreatedAt,
  trashed: dto.isTrashed,
  shareable:
    (dto.type === 'IMAGE' || dto.type === 'VIDEO') &&
    !dto.isTrashed &&
    (dto.visibility === 'timeline' || dto.visibility === 'archive'),
});

/** The timeline gives times in UTC without saying so. */
const utc = (time: string) =>
  new Date(/(Z|[+-]\d\d:?\d\d)$/.test(time) ? time : `${time}Z`).toISOString();

/** Sorts failures into the three kinds the rest of the app tells apart. */
function statusToError(status: number, action: string): ImmichError {
  if (status === 401) return new ImmichError('unauthorized', `${action}: not authorized`, status);
  if (status >= 500 || status === 429)
    return new ImmichError('unavailable', `${action}: Immich returned ${status}`, status);
  return new ImmichError('rejected', `${action}: Immich returned ${status}`, status);
}

/** Runs one SDK call, checks the part of the response we use, and hides SDK errors. */
async function call<S extends z.ZodType>(
  action: string,
  schema: S,
  run: () => Promise<unknown>,
): Promise<z.infer<S>> {
  const data = await perform(action, run);
  const result = schema.safeParse(data);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new ImmichError('unavailable', `${action}: unexpected response from Immich (${fields})`);
  }
  return result.data;
}

/** Runs one SDK call and hides SDK errors, whose text can contain addresses and tokens. */
async function perform<T>(action: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (sdk.isHttpError(error)) throw statusToError(error.status, action);
    if (sdk.isMalformedResponseError(error)) throw statusToError(502, action);
    throw new ImmichError('unavailable', `${action}: could not reach Immich`);
  }
}

/** In a header, not the URL, so the key stays out of access logs. */
const authorize = (credential: MediaCredential): Record<string, string> =>
  credential.type === 'share'
    ? { 'x-immich-share-key': credential.key }
    : { authorization: `Bearer ${credential.token}` };

/** Creates the adapter. `immichUrl` is without /api. */
export function createV4Gateway(immichUrl: string): ImmichGateway {
  const baseUrl = `${immichUrl}/api`;
  const send = restrictedFetch(baseUrl);

  // The SDK keeps credentials in a global, which would mix users up on a server. Always pass them
  // per request and never call its init().
  const options = (token?: string) => ({
    baseUrl,
    fetch: send,
    headers: { ...DEVICE, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  async function getMe(token: string) {
    const me = await call('get profile', schemas.me, () => sdk.getMyUser(options(token)));
    return { ...toUser(me), email: me.email };
  }

  /** The login answer lacks parts of the profile, so it is read separately. */
  async function toSession(response: z.infer<typeof schemas.login>): Promise<ImmichSession> {
    return { token: response.accessToken, user: await getMe(response.accessToken) };
  }

  /** Files are streamed, so the timeout covers only the wait for the first byte. */
  async function openFile(
    path: string,
    headers: Record<string, string>,
    json?: unknown,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response;
    try {
      response = await send(`${baseUrl}${path}`, {
        method: json ? 'POST' : 'GET',
        headers: {
          ...DEVICE,
          ...headers,
          ...(json ? { 'content-type': 'application/json' } : {}),
        },
        body: json ? JSON.stringify(json) : undefined,
        signal: controller.signal,
        // A redirect can lead to the original file, which not everyone may have.
        redirect: 'manual',
      });
    } catch {
      throw new ImmichError('unavailable', 'open file: could not reach Immich');
    } finally {
      clearTimeout(timer);
    }
    if (response.ok || response.status === 416) return response;
    await response.body?.cancel();
    throw statusToError(response.status, 'open file');
  }

  return {
    supports: { major: 4 },

    async loginOptions() {
      const config = await call('read login options', schemas.publicConfig, () =>
        sdk.getPublicConfig(options()),
      );
      return {
        password: config.passwordLogin.enabled,
        oidc: { enabled: config.oauth.enabled, buttonText: config.oauth.buttonText },
      };
    },

    async loginWithPassword(email, password) {
      return toSession(
        await call('log in', schemas.login, () =>
          sdk.login({ loginCredentialDto: { email, password } }, options()),
        ),
      );
    },

    async startOidc(input) {
      const { url } = await call('start OIDC login', schemas.oidcStart, () =>
        sdk.startOAuth({ oAuthConfigDto: input }, options()),
      );
      return url;
    },

    async finishOidc({ callbackUrl, state, codeVerifier }) {
      return toSession(
        await call('finish OIDC login', schemas.login, () =>
          sdk.finishOAuth(
            { oAuthCallbackDto: { url: callbackUrl, state, codeVerifier } },
            options(),
          ),
        ),
      );
    },

    async logout(token) {
      await perform('log out', () => sdk.logout(options(token)));
    },

    getMe,

    async listVisibleUsers(token) {
      const users = await call('list users', schemas.user.array(), () =>
        sdk.searchUsers(options(token)),
      );
      return users.map(toUser);
    },

    async isUserActive(token, userId) {
      try {
        await call('look up user', schemas.user, () => sdk.getUser({ id: userId }, options(token)));
        return true;
      } catch (error) {
        if (error instanceof ImmichError && error.reason === 'rejected') return false;
        throw error;
      }
    },

    async listAssets(token, { ownerId, cursor, limit, albumId, personId, before }) {
      const { assets } = await call('list photos', schemas.assetPage, () =>
        sdk.searchAssets(
          {
            metadataSearchDto: {
              size: limit,
              cursor,
              // Immich returns a cursor only for this newer request shape, not the flat fields.
              filter: {
                type: { in: [sdk.AssetTypeEnum.Image, sdk.AssetTypeEnum.Video] },
                visibility: { in: [sdk.AssetVisibility.Timeline, sdk.AssetVisibility.Archive] },
                ...(albumId ? { albumIds: { any: [albumId] } } : {}),
                ...(personId ? { personIds: { any: [personId] } } : {}),
                ...(before ? { takenAt: { lt: before } } : {}),
              },
              orderBy: {
                field: sdk.SearchOrderField.FileCreatedAt,
                direction: sdk.AssetOrder.Desc,
              },
            },
          },
          options(token),
        ),
      );
      // The search also covers partners whose photos are shown in this user's timeline.
      const found = assets.items.map(toAsset);
      return {
        assets: ownerId ? found.filter((asset) => asset.ownerId === ownerId) : found,
        nextCursor: assets.nextCursor,
      };
    },

    async listPartners(token) {
      const partners = await call('list partners', schemas.user.array(), () =>
        sdk.getPartners({ direction: sdk.PartnerDirection.SharedWith }, options(token)),
      );
      return partners.map(toUser);
    },

    /**
     * Uses the timeline, because Immich's search leaves out partners whose photos this user keeps
     * out of their own timeline. It works per month, so the cursor is a month and a position in it.
     */
    async listPartnerPhotos(token, { partnerId, cursor, limit, before }) {
      const scope = { userId: partnerId, visibility: sdk.AssetVisibility.Timeline };
      const [, from, position = '0'] = /^(\d{4}-\d\d-\d\d)_(\d{1,9})$/.exec(cursor ?? '') ?? [];
      if (cursor && !from) throw new ImmichError('rejected', 'list partner photos: bad cursor');
      // Months follow the local time of the photo, which can be up to 14 hours ahead.
      const latest = before && new Date(Date.parse(before) + 14 * 3_600_000).toISOString();
      const months = (
        await call('list partner months', schemas.months, () =>
          sdk.getTimeBuckets(scope, options(token)),
        )
      )
        .map(({ timeBucket }) => timeBucket)
        .filter((month) => (!from || month <= from) && (!latest || month <= latest))
        .sort()
        .reverse();

      const photos: ListedPhoto[] = [];
      for (const [index, month] of months.entries()) {
        if (index === MONTHS_PER_PAGE) return { photos, nextCursor: `${month}_0` };
        const columns = await call('list partner photos', schemas.month, () =>
          sdk.getTimeBucket({ ...scope, timeBucket: month }, options(token)),
        );
        const all = columns.id
          .map((id, i): ListedPhoto => ({
            id,
            kind: columns.isImage[i] ? 'image' : 'video',
            durationMs: columns.isImage[i] ? null : columns.duration[i]!,
            takenAt: utc(columns.fileCreatedAt[i]!),
          }))
          .filter((photo) => !before || Date.parse(photo.takenAt) < Date.parse(before));
        const start = month === from ? Number(position) : 0;
        const end = start + limit - photos.length;
        photos.push(...all.slice(start, end));
        if (end < all.length) return { photos, nextCursor: `${month}_${end}` };
        if (photos.length === limit)
          return { photos, nextCursor: months[index + 1] ? `${months[index + 1]}_0` : null };
      }
      return { photos, nextCursor: null };
    },

    async listAlbums(token) {
      const albums = await call('list albums', schemas.album.array(), () =>
        sdk.getAllAlbums({}, options(token)),
      );
      return albums.map((album) => ({
        id: album.id,
        name: album.albumName || 'Untitled album',
        count: album.assetCount,
        coverId: album.albumThumbnailAssetId,
        ownerId: album.albumUsers[0]!.user.id,
        shared: album.shared,
      }));
    },

    async findOwnAlbum(token, name) {
      const [existing] = await call('find album', schemas.album.array(), () =>
        sdk.getAllAlbums({ name, isOwned: true }, options(token)),
      );
      return existing?.id ?? null;
    },

    async createAlbum(token, name, description) {
      const created = await call('create album', schemas.album, () =>
        sdk.createAlbum({ createAlbumDto: { albumName: name, description } }, options(token)),
      );
      return created.id;
    },

    async addToAlbum(token, albumId, assetIds) {
      await perform('add to album', () =>
        sdk.addAssetsToAlbum({ id: albumId, bulkIdsDto: { ids: assetIds } }, options(token)),
      );
    },

    /**
     * Only the feed Immich's own app syncs from tells when something was added to an album. It
     * covers all albums, so it is read line by line and never kept whole.
     */
    async readAlbumAdditions(token, albumId) {
      const response = await openFile(
        '/sync/stream',
        { authorization: `Bearer ${token}` },
        {
          types: [sdk.SyncRequestType.AlbumToAssetsV1],
        },
      );
      const added = new Map<string, number>();
      try {
        for await (const line of readLines(response)) {
          const { type, ack, data } = schemas.albumAddition.parse(JSON.parse(line));
          if (type !== sdk.SyncEntityType.AlbumToAssetV1 || data.albumId !== albumId) continue;
          const time = timeOfUuid(ack.split('|')[1] ?? '');
          if (data.assetId && time !== null) added.set(data.assetId, time);
        }
      } catch (error) {
        throw new ImmichError(
          'unavailable',
          `read album history: ${error instanceof Error ? error.name : 'failed'}`,
        );
      }
      return added;
    },

    async removeFromAlbum(token, albumId, assetIds) {
      await perform('remove from album', () =>
        sdk.removeAssetFromAlbum({ id: albumId, bulkIdsDto: { ids: assetIds } }, options(token)),
      );
    },

    async listPeople(token) {
      // Named people come first, so one page is enough to find anyone by name.
      const { people } = await call('list people', schemas.people, () =>
        sdk.getAllPeople({ size: 1000 }, options(token)),
      );
      return people.map(({ id, name }) => ({ id, name: name?.trim() ?? '' }));
    },

    async openPersonThumbnail(token, personId) {
      return openFile(`/people/${encodeURIComponent(personId)}/thumbnail`, {
        authorization: `Bearer ${token}`,
      });
    },

    async getAsset(token, assetId) {
      try {
        return toAsset(
          await call('read photo', schemas.asset, () =>
            sdk.getAssetInfo({ id: assetId }, options(token)),
          ),
        );
      } catch (error) {
        if (error instanceof ImmichError && error.reason === 'rejected') return null;
        throw error;
      }
    },

    async isConverted(token, assetId, size) {
      const { assets } = await call('look up converted video', schemas.assetPage, () =>
        sdk.searchAssets(
          {
            metadataSearchDto: {
              size: 1,
              filter: {
                id: { eq: assetId },
                isEncoded: { eq: true },
                ...(size === undefined ? {} : { fileSizeInBytes: { ne: size } }),
              },
            },
          },
          options(token),
        ),
      );
      return assets.items.length > 0;
    },

    async createShare(token, assetIds, { originals } = { originals: false }) {
      return call('create share link', schemas.share, () =>
        sdk.createSharedLink(
          {
            sharedLinkCreateDto: {
              type: sdk.SharedLinkType.Individual,
              assetIds,
              description: 'Immich Connect',
              allowUpload: false,
              // Immich allows downloads only together with metadata.
              allowDownload: originals,
              showMetadata: originals,
            },
          },
          options(token),
        ),
      );
    },

    async openOriginal(credential, assetId) {
      const headers = authorize(credential);
      const details = await call('read original', schemas.original, () =>
        sdk.getAssetInfo({ id: assetId }, { ...options(), headers: { ...DEVICE, ...headers } }),
      );
      return {
        response: await openFile(
          `/assets/${encodeURIComponent(assetId)}/original?${AS_EDITED}`,
          headers,
        ),
        fileName: details.originalFileName,
        takenAt: details.fileCreatedAt,
        modifiedAt: details.fileModifiedAt,
      };
    },

    async upload(token, { response, fileName, takenAt, modifiedAt }) {
      // Built by hand, because FormData would hold a whole video in memory.
      const { body, contentType } = multipart(
        { filename: fileName, fileCreatedAt: takenAt, fileModifiedAt: modifiedAt },
        { field: 'assetData', fileName, content: response.body! },
      );
      let result: Response;
      try {
        result = await send(`${baseUrl}/assets`, {
          method: 'POST',
          headers: { ...DEVICE, authorization: `Bearer ${token}`, 'content-type': contentType },
          body,
          duplex: 'half',
          signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
        } as RequestInit);
      } catch {
        throw new ImmichError('unavailable', 'upload: interrupted');
      }
      if (!result.ok) {
        await result.body?.cancel();
        throw statusToError(result.status, 'upload');
      }
      const { id, status } = await call('upload', schemas.uploaded, () => result.json());
      return { id, duplicate: status === 'duplicate' };
    },

    async listLockedInShare(token, shareId) {
      try {
        const { assets } = await call('read share link', schemas.shareAssets, () =>
          sdk.getSharedLinkById({ id: shareId }, options(token)),
        );
        return assets.filter((asset) => asset.visibility === 'locked').map((asset) => asset.id);
      } catch (error) {
        if (error instanceof ImmichError && error.reason === 'rejected') return [];
        throw error;
      }
    },

    async removeFromShare(token, shareId, assetIds) {
      await perform('remove from share link', () =>
        sdk.removeSharedLinkAssets({ id: shareId, assetIdsDto: { assetIds } }, options(token)),
      );
    },

    async deleteShare(token, shareId) {
      try {
        await perform('delete share link', () =>
          sdk.removeSharedLink({ id: shareId }, options(token)),
        );
      } catch (error) {
        if (error instanceof ImmichError && error.reason === 'rejected') return;
        throw error;
      }
    },

    async openMedia(credential: MediaCredential, assetId, variant: MediaVariant, range) {
      const id = encodeURIComponent(assetId);
      const path =
        variant === 'video'
          ? `/assets/${id}/video/playback`
          : `/assets/${id}/thumbnail?size=${variant}&${AS_EDITED}`;
      const headers = authorize(credential);
      if (range) headers.range = range;
      return openFile(path, headers);
    },

    async openFull(credential, assetId, accept) {
      const path = `/assets/${encodeURIComponent(assetId)}`;
      const headers = authorize(credential);
      try {
        return await openFile(`${path}/thumbnail?size=fullsize&${AS_EDITED}`, headers);
      } catch (error) {
        // Immich answers with a redirect when it made no such version, which is the default.
        if (!(error instanceof ImmichError) || error.reason !== 'rejected') throw error;
      }
      const original = await openFile(`${path}/original?${AS_EDITED}`, headers);
      if (canShow(original.headers.get('content-type') ?? '', accept)) return original;
      await original.body?.cancel();
      return null;
    },

    async openAvatar(token, userId) {
      return openFile(`/users/${encodeURIComponent(userId)}/profile-image`, {
        authorization: `Bearer ${token}`,
      });
    },
  };
}
