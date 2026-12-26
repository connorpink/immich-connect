# Architecture

```
browser ──cookie──> Connect (SvelteKit, Node) ──> Connect's PostgreSQL
                            │
                            └── ImmichGateway ──> Immich (unmodified)
```

One Node process serves the web app, the JSON API under `/api/v1` and the media proxy. The API is described at `/api/v1/openapi.json`, generated from `src/lib/contracts.ts`.

## Parts

| Path                                           | Responsibility                                                |
| ---------------------------------------------- | ------------------------------------------------------------- |
| `src/lib/server/immich/`                       | The only code that knows Immich's API                         |
| `src/lib/server/identity.ts`                   | Sessions and devices, and rechecking them with Immich         |
| `src/lib/server/membership.ts`                 | The one check of who is in a chat, and since when             |
| `src/lib/server/conversations.ts`, `groups.ts` | Direct chats, groups and who belongs to them                  |
| `src/lib/server/messages.ts`                   | Messages, replies, reactions, search and the photos of a chat |
| `src/lib/server/people.ts`                     | Whom a user may find                                          |
| `src/lib/server/media.ts`                      | Who may see or save a shared photo, and how it is fetched     |
| `src/lib/server/outbox.ts`                     | Photos collected in the Immich app, waiting to be sent        |
| `src/lib/server/events.ts`                     | Live updates                                                  |
| `src/lib/server/push.ts`                       | Notifications                                                 |
| `src/lib/server/http.ts`                       | Wrapper for API routes: login check, validation, safe errors  |
| `src/lib/contracts.ts`                         | Request and response shapes                                   |
| `src/routes/`                                  | Pages and thin API routes                                     |

## When Immich's API changes

The app uses the `ImmichGateway` interface and its own types. An adapter translates them for one Immich major version (`immich/v4/`). It validates every response, so a renamed field fails in one place with a clear message. Connect reads Immich's version at startup and every minute, then picks the adapter.

To support a new major version:

1. Copy `immich/v4` to `immich/v5` and register it in `immich/index.ts`.
2. Run the contract tests against that version and fix what fails.
3. Nothing outside that folder should change. Lint blocks imports of the SDK or an adapter from elsewhere.

## Sending a photo

1. Check that the sender is a member and owns every photo.
2. Create one Immich share link for the message, using the sender's session.
3. Save the message, photo references and encrypted link key in one transaction. If that fails, delete the link.
4. Notify members. The event has IDs only.

## Viewing a photo

The browser asks for `/api/v1/media/<Connect photo ID>/preview`. Connect checks membership, that the message was not unsent, that the owner's account is active and that the photo is not locked. It then streams the file from Immich, passing the link key in a header. Nothing is written to disk.

One request to Immich checks all photos of a message for locking, and its answer is kept for 30 seconds, so opening a gallery of 500 stays fast. A message carries only its first 4 photos; the gallery loads the rest in pages.

## Saving a photo

A photo that already belongs to the user only joins the chosen album. For others, after the same checks and if the sender allowed it, Connect streams the original from the sender's link straight into an upload with the recipient's session. The browser sends one request per photo, three at a time, so it can show progress. Immich reports a photo the recipient already has as a duplicate; Connect then only adds it to the chosen album. A copy that breaks off halfway is not kept.

## Order in "Send with Connect"

Immich's search cannot sort by when a photo joined an album. Its sync stream does carry that moment, inside the ID of each change, so Connect reads it from there. If that fails, photos are ordered by their own date.

## Live updates

Browsers hold a Server-Sent Events connection. Events pass through PostgreSQL `LISTEN/NOTIFY`, so several Connect processes can share a database. After a reconnect, the app fetches what it missed. Rate limits and short caches are per process.

## If Immich is down

Existing sessions and text history keep working. Logins and photos do not.
