# Development

## The stack

`./scripts/stack.sh <command>` manages one Compose project, `immich-connect-dev`. It has its own networks, volumes and generated passwords (`dev/.env`), and cannot act on other projects.

| Command                    | Effect                                                             |
| -------------------------- | ------------------------------------------------------------------ |
| `up`                       | Build and start everything                                         |
| `seed`                     | Add test accounts and generated photos. Safe to repeat             |
| `seed --large`             | Also give Alice 3000 photos over eight years. Takes about a minute |
| `backend` then `dev`       | Run Connect from source with live reload                           |
| `test`, `e2e`, `mutate`    | See [testing](testing.md)                                          |
| `screenshots`              | Take the README's pictures again                                   |
| `status`, `logs [service]` | Look inside                                                        |
| `down`                     | Stop, keeping data                                                 |
| `reset`                    | **Delete all stack data**, then start and seed again               |

| Address                          | Service            |
| -------------------------------- | ------------------ |
| <http://localhost:13100>         | Connect            |
| <http://localhost:12283>         | Test Immich        |
| <http://dex.localhost:15556/dex> | Test OIDC provider |
| `127.0.0.1:13432`                | Connect's database |

All ports are bound to the local machine. This matters because ports published by Docker bypass `ufw`.

Accounts: `alice`, `bob`, `carol` and `admin`, all `@example.test`, password `connect-dev`. The admin has no SSO login. Some systems, and possibly Safari, do not resolve `dex.localhost`; add it to `/etc/hosts` as `127.0.0.1` or use the password login.

Machine learning is off to save memory. The seed adds people and faces by hand instead.

## Releasing

1. Wait until all tests passed on GitHub for `main`, and run `./scripts/stack.sh mutate`.
2. Update `version` in `package.json` and commit. If the tested Immich version changed, update the README.
3. Tag it `v<version>` and push the tag. GitHub Actions runs the tests again, then publishes `ghcr.io/connorpink/immich-connect:<version>` and `latest` for amd64 and arm64, and creates a GitHub release. Pushes to `main` publish `:main`. The tag also publishes the [demo](../demo/README.md).

## Conventions

- Only `src/lib/server/immich/` may know Immich's API. A new request must be added to `allowed.ts`, which must never allow deleting or editing photos.
- Every API route uses `authenticated(...)`, validates input with a contract, and is listed in `openapi.ts`.
- Conversation queries go through `requireMember` or join on the viewer's membership, and respect `joined_seq`.
- Every exported function, type, route and component starts with a short comment: what it is for, and what to watch out for. Do not repeat what the code already says.
- Never edit a released migration; add a new one.
- Links within the app use `resolve()`, since the [demo](../demo/README.md) is not at the root of its site.
- Never log message text, tokens or addresses.
