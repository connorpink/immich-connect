# Immich Connect

A self-hosted companion app for [Immich](https://immich.app). People on the same Immich server can chat and share photos and videos from their libraries. Connect runs next to an unmodified Immich and keeps no copies of media itself.

**Status:** early. Tested with Immich 4.0.1 only.

## What works

- Sign in through Immich's own OIDC provider (such as Authentik), or with an Immich email and password
- Find the people Immich lets you see, and chat one to one or in groups of up to 50, with live updates, unread counts and read receipts
- Find your photos by date, person or album, or choose them in the Immich app
- Talk about photos a partner shares with you, or from a shared album, by sending them back to their owner without making a copy
- Share up to 500 of your own photos or videos per message, and unsend them
- Save photos others shared to your own Immich library or album, if the sender allows it

Not there yet: friend requests, replies, reactions, galleries, push notifications and mobile apps.

Connect is **not** end-to-end encrypted. Whoever runs the server can read messages.

## Try it with a disposable Immich

You need Docker with Compose, Node 22.17 or newer, and pnpm.

```sh
pnpm install
./scripts/stack.sh up     # starts Connect and a separate, disposable Immich
./scripts/stack.sh seed   # adds test accounts with generated photos
./scripts/stack.sh seed --large   # optional: gives Alice 3000 more
```

Open <http://localhost:13100> and log in as `alice@example.test`, `bob@example.test` or `carol@example.test`, password `connect-dev`. Use a private window for the second person.

Everything listens on the local machine only. To test from another computer, forward the ports:

```sh
ssh -L 13100:127.0.0.1:13100 -L 15556:127.0.0.1:15556 -L 12283:127.0.0.1:12283 user@server
```

## Install beside your Immich

You need Docker with Compose and the address of an Immich 4 server. Connect changes nothing in Immich's setup and does not touch its database or files.

1. Copy [`deploy/compose.yml`](deploy/compose.yml), and [`deploy/.env.example`](deploy/.env.example) as `.env` next to it.
2. Fill in `.env`. Store a copy of `CONNECT_ENCRYPTION_KEY` somewhere safe.
3. Run `docker compose up -d --wait`.
4. Check that `<ORIGIN>/healthz/ready` answers `{"database":true,"immich":true}`.

By default it listens on the server itself only, at port 13200. To make it reachable, put an HTTPS reverse proxy in front, set `ORIGIN` to the public address, and turn off response buffering for `/api/v1/events`.

**Can it harm my photos?** Connect refuses to send Immich any request that deletes, trashes, edits or replaces a photo, or deletes an album. A [test](tests/integration/data-safety.test.ts) uses every feature and checks that the libraries are unchanged. See [security](docs/security.md). Keep backups anyway.

## Choosing photos in the Immich app

Turn this on once under **Add photos → From Immich**. Connect then adds a private album called "Send with Connect" to your Immich. Select photos in Immich, add them to that album, and they wait in Connect, latest added first, until you send them. Sending empties the album; the photos stay in your library. Delete the album to turn this off.

## Settings

| Variable                      | Meaning                                                                                                   |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| `ORIGIN`                      | Public address of Connect, such as `https://connect.example.com`                                          |
| `IMMICH_URL`                  | Address at which Connect reaches Immich                                                                   |
| `DATABASE_URL`                | PostgreSQL database for Connect. Never use Immich's own                                                   |
| `CONNECT_ENCRYPTION_KEY`      | 32 random bytes: `openssl rand -base64 32`. Changing it logs everyone out and breaks shared photos        |
| `PASSWORD_LOGIN`              | `false` allows OIDC only. Default `true`                                                                  |
| `LOGIN_ATTEMPTS_PER_MINUTE`   | Per client address. Default 10                                                                            |
| `LOG_LEVEL`                   | `debug`, `info`, `warn` or `error`. Default `info`                                                        |
| `ADDRESS_HEADER`, `XFF_DEPTH` | Behind a reverse proxy: where to find the client's address. Without it all visitors share one login limit |

For OIDC, add `<ORIGIN>/auth/oidc/callback` to the redirect addresses of Immich's provider.

## Documentation

[Architecture](docs/architecture.md) · [Plan](docs/implementation-plan.md) · [Immich API research](docs/immich-api-research.md) · [Database](docs/database-design.md) · [Security](docs/security.md) · [Testing](docs/testing.md) · [Development](docs/development.md) · [Decisions](docs/adr/)

## License

[AGPL-3.0](LICENSE), like Immich and its SDK. Not affiliated with the Immich project.
