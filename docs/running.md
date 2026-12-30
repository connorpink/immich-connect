# Running Connect

Run these commands in the folder with `compose.yml` and `.env`.

## Back up

Connect's database holds the chats. It holds no photos: those are in Immich, which needs a backup of its own.

```sh
docker compose exec -T db pg_dump -U connect -Fc connect > connect.dump
```

Also keep a copy of `.env`, in a different place than the dump. It holds `CONNECT_ENCRYPTION_KEY`. Without that key, a restored Connect shows the messages but not the photos shared so far. With both the key and the dump, someone can use the logins of everybody in it.

## Restore

This **replaces all chats** with those in the backup. On a new server, first put `compose.yml` and the saved `.env` in place.

```sh
docker compose stop connect
docker compose up -d --wait db
docker compose exec -T db dropdb -U connect --if-exists --force connect
docker compose exec -T db createdb -U connect connect
docker compose exec -T db pg_restore -U connect -d connect --exit-on-error < connect.dump
docker compose up -d --wait
```

## Update

Read the [release notes](https://github.com/connorpink/immich-connect/releases), make a backup, then:

```sh
docker compose pull
docker compose up -d --wait
```

Connect brings its database up to date when it starts. Going back to an older version is not supported once that happened: restore the backup from before the update instead.

To decide yourself when to update, set `CONNECT_VERSION` in `.env` to a version such as `0.11.1`.
