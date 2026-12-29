# The demo

<https://connorpink.github.io/immich-connect/> is Connect itself with an invented family, for trying it without installing anything. It has no server: everything runs in the visitor's browser, nothing is sent anywhere, and reloading starts over.

## How it works

```
page ──fetch──> web worker: Connect's built server ──> Postgres in WebAssembly (PGlite)
  └─ pictures ─> service worker ─> page ─┘    └── demo/immich.ts, in place of Immich
```

The build takes the normal pages, API, database migrations and rules from `src/`, unchanged. Only what a browser does not have is replaced:

| Part                            | Stands in for                                                       |
| ------------------------------- | ------------------------------------------------------------------- |
| `immich.ts`                     | Immich, as an `ImmichGateway`                                       |
| `shims/`                        | `pg`, `node:crypto`, `node:net` and `web-push`                      |
| `page/`                         | The start page, and `fetch` and `EventSource` that reach the worker |
| `server/client.ts`              | Cookies, which browsers hide from code                              |
| `family.ts`, `server/story.ts`  | The people, photos and chats, and the answers to the visitor        |
| `adapter.ts`, `build.config.ts` | The build                                                           |

## Commands

```sh
pnpm demo         # builds it into demo-build/
pnpm demo:serve   # http://localhost:13300/immich-connect/
pnpm test:demo    # tries the build in Chromium and Safari's engine
```

## When Connect changes

A release publishes the demo again, after testing it (`.github/workflows/demo.yml`). Most changes need nothing here. Exceptions:

- **`ImmichGateway` changed:** `pnpm check` fails until `immich.ts` follows.
- **The server uses something new from Node:** the build or `pnpm test:demo` fails. Add it to `shims/`, and to `alias` in `adapter.ts`.
- **A new feature should be seen:** add to the stories in `family.ts`.

Links in the app must use `resolve()`, because the demo is not at the root of its site. The linter checks that.

## Differences from a real Connect

- No login, notifications, installing, videos or recognized people.
- PGlite can be based on an older Postgres than the one Connect is tested with.
- Logging out starts the demo again.

## Photos

All are in the public domain (CC0), from [Wikimedia Commons](../tests/screenshots/sample-photos.json), made smaller. `photos.json` holds their sizes. Use only photos marked CC0, without recognizable people.
