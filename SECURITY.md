# Reporting a security problem

Please do not open a public issue for it. Use [Report a vulnerability](https://github.com/connorpink/immich-connect/security/advisories/new) instead. Only the maintainer can read what you write there.

Helpful to include:

- the version (Settings → About) and the version of Immich
- what someone could do with it, and the steps to get there
- whether they need an account first

Leave out passwords, cookies, keys and photos of real people.

This is a hobby project by one person. Expect a first answer within about a week. Once a fix is released, the problem is described publicly, with credit if you want it.

## Supported versions

Only the latest release gets fixes.

## What counts

Anything that breaks a promise in [docs/security.md](docs/security.md): reading chats or photos without being in the chat, acting as someone else, getting an Immich token or a link key out of Connect, or changing someone's Immich library.

That page also lists [known limits](docs/security.md#known-limits), such as the missing end-to-end encryption. Ideas for improving those are welcome as normal issues. Problems in Immich itself belong to [the Immich project](https://github.com/immich-app/immich/security).
