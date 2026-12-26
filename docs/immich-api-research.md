# Immich API research

Based on the source of Immich 4.0.1, compared with 3.4.3. "Tested" means a test in `tests/integration` proves it against a real 4.0.1 server.

## Accounts

- `POST /auth/login` returns a session token that works as a Bearer token. _Tested._
- Immich is not an identity provider, so there is no "log in with Immich" for other apps.
- `/oauth/authorize` accepts another app's redirect address, state and PKCE challenge. Connect can therefore run Immich's OIDC login itself and receive an Immich session. _Tested with Dex, not yet with Authentik._
- The one-time code exchange is alpha and only redirects to the mobile app, so passkeys do not work for a web companion.
- Sessions do not expire by default. Immich removes them after 90 unused days. Logout, revocation, password change and account deletion end them. _Logout and revocation tested._
- A session token gives full account access. API keys can be narrower but do not end on logout or password change.

## People

- `GET /users` respects the "public users" setting. With it off, users see only themselves.
- `GET /users/{id}` and profile pictures ignore that setting. Connect uses them only for people already found or already in a chat with the viewer.

## Photos

- Every media request checks the user's access. A guessed ID is refused. _Tested._
- Access comes from ownership, a shared album or partner sharing. A photo cannot be shared directly with one user.
- `POST /search/metadata` returns a `nextCursor` only when the request uses the newer `filter`/`orderBy`/`cursor` fields. The older flat fields get the deprecated page numbers. _Tested._
- Timeline buckets are marked internal, so Connect does not use them.
- `GET /assets/{id}/video/playback` gives the converted copy, or else the original with all its metadata, also through a link with metadata and downloads off. Nothing in the answer tells which. _Tested._
- `filter.isEncoded` in `POST /search/metadata` tells whether there is a converted copy, and `filter.fileSizeInBytes` compares the size of the original. Converted copies contain no metadata. _Tested._

## Albums and people

- `filter` in `POST /search/metadata` accepts album, person and date conditions. _Tested._
- Reading one share link lists its photos with their visibility, so one request finds locked ones. _Tested._
- A photo can be taken out of a link without replacing the link. _Tested._
- Search cannot sort by when a photo joined an album. `POST /sync/stream` with `AlbumToAssetsV1` lists every album entry with a version 7 UUID, which contains that time. _Tested._
- A photo of someone else can join an album only through a shared album or partner sharing. Saving therefore needs a copy.
- `size=fullsize` of a photo redirects unless the administrator turned on full-size images: to the original for its viewers, to the preview for a link. A partner may download originals. _Tested._
- `POST /assets` answers `duplicate` with the existing ID when the user already has the file, also when it is in their trash. A full quota gives status 400. _Tested._
- No way was found to add an action to Immich's menus. Its "Share" action hands over copies of the files, and "Share link" creates a public link. Adding to an album hands over references privately.

## Share links

- The key can be sent in the `x-immich-share-key` header, which keeps it out of URLs and access logs. _Tested._
- With metadata off, originals and photo details are refused. Immich allows downloads only together with metadata. _Tested._
- Deleting a link takes effect at once. A trashed photo stops opening. _Tested._

Gaps that Connect works around:

- A link still opens a photo after it moves to the **locked folder**. _Tested._
- A link still works after its owner is **soft-deleted** (from the source; Connect's own handling is tested).
- A link's password is not checked on media requests (from the source). Connect does not rely on it.

## SDK

`@immich/sdk` is AGPL-3.0. Its `init()` stores credentials globally, which could mix up users on a server, so Connect passes them with each call.
