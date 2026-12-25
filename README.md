# <img src="static/icons/petals/icon.svg" alt="" width="36" height="36"> Immich Connect

[![Release](https://img.shields.io/github/v/release/connorpink/immich-connect)](https://github.com/connorpink/immich-connect/releases)
[![Immich](https://img.shields.io/badge/Immich-4.0.1-4250af)](#supported-immich-versions)
[![CI](https://img.shields.io/github/actions/workflow/status/connorpink/immich-connect/ci.yml?branch=main&label=CI)](https://github.com/connorpink/immich-connect/actions/workflows/ci.yml)
[![Image pulls](https://ghcr-badge.elias.eu.org/shield/connorpink/immich-connect/immich-connect)](https://github.com/connorpink/immich-connect/pkgs/container/immich-connect)
[![License](https://img.shields.io/github/license/connorpink/immich-connect)](LICENSE)

A self-hosted companion app for [Immich](https://immich.app). People on the same Immich server can chat and share photos and videos from their libraries. Connect runs next to an unmodified Immich and keeps no copies of media itself.

**Status:** early.

## Supported Immich versions

| Immich      | Works                                                     |
| ----------- | --------------------------------------------------------- |
| 4.0.1       | Yes. Every release is tested against it                   |
| Other 4.x   | Expected to, but not tested                               |
| 3 and older | No. Connect refuses to work with it                       |
| 5 and newer | Not until a Connect release adds it. Update Connect first |

Connect checks the version while running. With an unsupported one, login and photos stop working and `/healthz/ready` reports `"immich":false`. Nothing is sent to Immich that it might misunderstand.

## What works

- Sign in through Immich's own OIDC provider (such as Authentik), or with an Immich email and password
- Find the people Immich lets you see, and chat one to one or in groups of up to 50, with live updates, unread counts and read receipts
- Find your photos by date, person or album, or choose them in the Immich app
- Talk about photos a partner shares with you, or from a shared album, by sending them back to their owner without making a copy
- Share up to 500 of your own photos or videos per message, and unsend them
- Install it on a phone like an app, with notifications and an unread count on its icon
- Save photos others shared to your own Immich library or album, if the sender allows it

Not there yet: friend requests, replies, reactions and galleries.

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

1. Save the [Compose file](#compose-file) below as `compose.yml`, and [`deploy/.env.example`](deploy/.env.example) as `.env` next to it.
2. Fill in `.env`. Store a copy of `CONNECT_ENCRYPTION_KEY` somewhere safe.
3. Run `docker compose up -d --wait`.
4. Check that `<ORIGIN>/healthz/ready` answers `{"database":true,"immich":true}`.

By default it listens on the server itself only, at port 13200. To make it reachable, put an HTTPS reverse proxy in front, set `ORIGIN` to the public address, and turn off response buffering for `/api/v1/events`.

**Can it harm my photos?** Connect refuses to send Immich any request that deletes, trashes, edits or replaces a photo, or deletes an album. A [test](tests/integration/data-safety.test.ts) uses every feature and checks that the libraries are unchanged. See [security](docs/security.md). Keep backups anyway.

### Compose file

The same file as [`deploy/compose.yml`](deploy/compose.yml). Its values come from `.env`.

```yaml
# Runs Connect beside an existing Immich. It needs only Immich's address: no access to Immich's
# database, files or Docker networks. Copy .env.example to .env and fill it in first.
name: immich-connect

services:
  connect:
    image: ghcr.io/connorpink/immich-connect:${CONNECT_VERSION:-latest}
    environment:
      ORIGIN: ${ORIGIN:?}
      IMMICH_URL: ${IMMICH_URL:?}
      DATABASE_URL: postgres://connect:${CONNECT_DB_PASSWORD:?}@db:5432/connect
      CONNECT_ENCRYPTION_KEY: ${CONNECT_ENCRYPTION_KEY:?}
      PASSWORD_LOGIN: ${PASSWORD_LOGIN:-true}
      ADDRESS_HEADER: ${ADDRESS_HEADER:-}
    ports: ['${LISTEN:-127.0.0.1:13200}:3000']
    networks: [default, database]
    depends_on:
      db: { condition: service_healthy }
    restart: unless-stopped
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    mem_limit: 512m
    logging: { driver: json-file, options: { max-size: 10m, max-file: '3' } }

  db:
    image: docker.io/library/postgres:19-alpine
    environment:
      POSTGRES_USER: connect
      POSTGRES_PASSWORD: ${CONNECT_DB_PASSWORD:?}
      POSTGRES_DB: connect
    volumes: [database:/var/lib/postgresql]
    networks: [database]
    healthcheck:
      test: [CMD-SHELL, pg_isready -U connect -d connect]
      interval: 5s
      retries: 20
    restart: unless-stopped
    mem_limit: 512m
    logging: { driver: json-file, options: { max-size: 10m, max-file: '3' } }

networks:
  default:
  # No internet access, and nothing else is on it.
  database: { internal: true }

volumes:
  database:
```

### Behind Cloudflare

Set `ADDRESS_HEADER=CF-Connecting-IP`, and keep Connect's own port unreachable for strangers, since anyone who reaches it directly can fake that header.

## On a phone

Open Connect in the browser and add it to the home screen:

- **iPhone:** in Safari, tap Share, then "Add to Home Screen".
- **Android:** in Chrome, tap Install in the chat list, or "Add to Home screen" in the menu.

This needs HTTPS. Without a connection, the app opens but shows no chats: messages and photos are never stored on the device.

### Notifications

Tap the bell below the chat list, once on each device. On an iPhone this needs iOS 16.4 or newer, and works only after adding Connect to the home screen. To silence one chat, open it and tap its bell.

A notification says who wrote, or in which group, and nothing else. It travels through the push service of the browser's maker: Apple, Google, Mozilla or Microsoft. They cannot read it, but can see that your server sent something to that device, and when. Connect contacts them only for devices that turned this on, and needs internet access for it.

## Choosing photos in the Immich app

Turn this on once under **Add photos → From Immich**. Connect then adds a private album called "Send with Connect" to your Immich. Select photos in Immich, add them to that album, and they wait in Connect, latest added first, until you send them. Sending takes them out of the album; nothing is deleted.

This also works for photos of a partner: add one of theirs to the album, then open your chat with them. It is offered only there.

Delete the album to turn this off.

## Settings

| Variable                      | Meaning                                                                                                                      |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ORIGIN`                      | Public address of Connect, such as `https://connect.example.com`                                                             |
| `IMMICH_URL`                  | Address at which Connect reaches Immich                                                                                      |
| `DATABASE_URL`                | PostgreSQL database for Connect. Never use Immich's own                                                                      |
| `CONNECT_ENCRYPTION_KEY`      | 32 random bytes: `openssl rand -base64 32`. Changing it logs everyone out and breaks shared photos                           |
| `PASSWORD_LOGIN`              | `false` allows OIDC only. Default `true`                                                                                     |
| `LOGIN_ATTEMPTS_PER_MINUTE`   | Per client address. Default 10                                                                                               |
| `LOG_LEVEL`                   | `debug`, `info`, `warn` or `error`. Default `info`                                                                           |
| `PUSH_HOSTS`                  | Push services that notifications may be sent to, separated by commas. Default: those of Apple, Google, Mozilla and Microsoft |
| `ADDRESS_HEADER`, `XFF_DEPTH` | Behind a reverse proxy: where to find the client's address. Without it all visitors share one login limit                    |

For OIDC, add `<ORIGIN>/auth/oidc/callback` to the redirect addresses of Immich's provider.

## Documentation

[Architecture](docs/architecture.md) · [Plan](docs/implementation-plan.md) · [Immich API research](docs/immich-api-research.md) · [Database](docs/database-design.md) · [Security](docs/security.md) · [Testing](docs/testing.md) · [Development](docs/development.md) · [Decisions](docs/adr/)

## License

[AGPL-3.0](LICENSE), like Immich and its SDK. Not affiliated with the Immich project.
