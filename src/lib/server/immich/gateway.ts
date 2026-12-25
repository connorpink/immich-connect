/**
 * Everything Connect needs from Immich, in Connect's own terms. The rest of the app depends on this
 * file only, so an Immich API change is fixed inside one adapter. See docs/adr/0002.
 */
export interface ImmichUser {
  id: string;
  name: string;
}

export interface ImmichSession {
  token: string;
  user: ImmichUser;
}

export interface ImmichAsset {
  id: string;
  ownerId: string;
  kind: 'image' | 'video';
  width: number | null;
  height: number | null;
  durationMs: number | null;
  takenAt: string;
  trashed: boolean;
  /** False for locked, hidden or trashed assets. */
  shareable: boolean;
}

/** Narrows a photo list. Without any of these it covers the whole library. */
export interface AssetFilter {
  albumId?: string;
  personId?: string;
  /** Only photos taken before this moment. */
  before?: string;
}

export interface ImmichAlbum {
  id: string;
  name: string;
  count: number;
  coverId: string | null;
  ownerId: string;
  shared: boolean;
}

export type ListedPhoto = Pick<ImmichAsset, 'id' | 'kind' | 'durationMs' | 'takenAt'>;

/** Someone recognized in photos, not a user account. */
export interface ImmichPerson {
  id: string;
  name: string;
}

export interface OriginalFile {
  response: Response;
  fileName: string;
  takenAt: string;
  modifiedAt: string;
}

export interface LoginOptions {
  password: boolean;
  oidc: { enabled: boolean; buttonText: string };
}

export type MediaCredential = { type: 'session'; token: string } | { type: 'share'; key: string };
export type MediaVariant = 'thumbnail' | 'preview' | 'video';

export interface ImmichGateway {
  readonly supports: { major: number };
  loginOptions(): Promise<LoginOptions>;
  loginWithPassword(email: string, password: string): Promise<ImmichSession>;
  startOidc(input: { redirectUri: string; state: string; codeChallenge: string }): Promise<string>;
  finishOidc(input: {
    callbackUrl: string;
    state: string;
    codeVerifier: string;
  }): Promise<ImmichSession>;
  logout(token: string): Promise<void>;
  getMe(token: string): Promise<ImmichUser>;
  /** Only the users Immich's privacy setting lets this user see. */
  listVisibleUsers(token: string): Promise<ImmichUser[]>;
  /** For people already in a conversation. Ignores Immich's privacy setting: never for discovery. */
  isUserActive(token: string, userId: string): Promise<boolean>;
  /**
   * Newest first, limited to one owner if given. A page can hold fewer than `limit` items even when
   * more follow.
   */
  listAssets(
    token: string,
    page: { ownerId?: string; cursor?: string; limit: number } & AssetFilter,
  ): Promise<{
    assets: ImmichAsset[];
    nextCursor: string | null;
    /** How many photos of other people were left out of this page. */
    skipped: number;
  }>;
  /** Users who share their whole timeline with this user. */
  listPartners(token: string): Promise<ImmichUser[]>;
  /**
   * What a partner shares, newest first. Refused by Immich when they are not a partner. A page can
   * hold fewer than `limit` items even when more follow.
   */
  listPartnerPhotos(
    token: string,
    page: { partnerId: string; cursor?: string; limit: number; before?: string },
  ): Promise<{ photos: ListedPhoto[]; nextCursor: string | null }>;
  listAlbums(token: string): Promise<ImmichAlbum[]>;
  findOwnAlbum(token: string, name: string): Promise<string | null>;
  createAlbum(token: string, name: string, description?: string): Promise<string>;
  addToAlbum(token: string, albumId: string, assetIds: string[]): Promise<void>;
  /** When each photo was added to the album, in milliseconds. Unknown ones are left out. */
  readAlbumAdditions(token: string, albumId: string): Promise<Map<string, number>>;
  /** The photos themselves stay in the library. */
  removeFromAlbum(token: string, albumId: string, assetIds: string[]): Promise<void>;
  listPeople(token: string): Promise<ImmichPerson[]>;
  openPersonThumbnail(token: string, personId: string): Promise<Response>;
  /** Null when the asset does not exist or this user may not see it. */
  getAsset(token: string, assetId: string): Promise<ImmichAsset | null>;
  createShare(
    token: string,
    assetIds: string[],
    options?: { originals: boolean },
  ): Promise<{ id: string; key: string }>;
  /** Needs a share created with `originals`. */
  openOriginal(shareKey: string, assetId: string): Promise<OriginalFile>;
  /** Copies a file into this user's library. A file they already have is not stored twice. */
  upload(token: string, file: OriginalFile): Promise<{ id: string; duplicate: boolean }>;
  /** Photos of this share that their owner has since locked. Empty when the share is gone. */
  listLockedInShare(token: string, shareId: string): Promise<string[]>;
  removeFromShare(token: string, shareId: string, assetIds: string[]): Promise<void>;
  /** Succeeds when the share is already gone. */
  deleteShare(token: string, shareId: string): Promise<void>;
  openMedia(
    credential: MediaCredential,
    assetId: string,
    variant: MediaVariant,
    range?: string | null,
  ): Promise<Response>;
  openAvatar(token: string, userId: string): Promise<Response>;
}

export class ImmichError extends Error {
  override name = 'ImmichError';
  constructor(
    /** unauthorized: credential refused. rejected: request refused. unavailable: try again later. */
    readonly reason: 'unauthorized' | 'rejected' | 'unavailable',
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
