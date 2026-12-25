# Testing

| Command                   | What it covers                                                       | Needs                                                                 |
| ------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `pnpm check && pnpm lint` | Types, style, and that only the adapter uses the Immich SDK          | Nothing                                                               |
| `pnpm test:unit`          | Encryption, log redaction, limits, version choice, API documentation | Nothing                                                               |
| `./scripts/stack.sh test` | Connect and its Immich adapter against real servers                  | `up` and `seed`                                                       |
| `./scripts/stack.sh e2e`  | Two people using the app in a browser, including OIDC login          | `up`, `seed` and `pnpm exec playwright install --only-shell chromium` |

`stack.sh test` and `e2e` test the **running container**. After changing code, run `./scripts/stack.sh up` first.

## Integration tests

- `immich-contract.test.ts` checks what Connect expects from Immich. Run it first against a new Immich version.
- `chat.test.ts` covers login, messages and everything an outsider might try.
- `library.test.ts` covers finding photos by album, person and date, and the "Send with Connect" album.
- `photos.test.ts` covers sharing, unsending, locked photos, and that no key reaches a browser.
- `revocation.test.ts` covers ended sessions and deleted users. It takes about 35 seconds because it waits for the real recheck interval.

Tests create their own accounts and delete them afterwards. A new endpoint needs a test in which an outsider is refused.

## Not covered

- Authentik itself. Dex stands in for it.
- Video decoding, because headless Chromium lacks the codec. The test checks that byte ranges are served.
- CI runs only the first two rows. The others need Docker inside the runner.
- Load, and several Connect processes at once.
