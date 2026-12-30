# Testing

| Command                     | What it covers                                                                                                         | Needs                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `pnpm check && pnpm lint`   | Types, style, and that only the adapter uses the Immich SDK                                                            | Nothing                                                                             |
| `pnpm test:unit`            | Encryption, log redaction, limits, settings, version choice, emojis, sorting, uploads, whole albums, API documentation | Nothing                                                                             |
| `./scripts/stack.sh test`   | Connect and its Immich adapter against real servers                                                                    | `up` and `seed`                                                                     |
| `./scripts/stack.sh e2e`    | Several people using the app in a browser, including OIDC login and automated accessibility checks                     | `up`, `seed --large` and `pnpm exec playwright install --with-deps chromium webkit` |
| `./scripts/stack.sh mutate` | Whether the tests notice missing protections. Takes over a minute                                                      | `up` and `seed`                                                                     |

`stack.sh test` and `e2e` test the container, and rebuild it first if the code changed. `test` and `e2e` accept file names to run less.

The [demo](../demo/README.md) has tests of its own: `pnpm demo && pnpm test:demo`. They need no other server, and GitHub runs them too.

## Integration tests

- `immich-contract.test.ts` checks what Connect expects from Immich. Run it first against a new Immich version.
- `access.test.ts` tries every route without a login, and every route with an ID as an outsider. It takes the list from the API description, so a new route without a case fails.
- `chat.test.ts` covers login, messages and invalid input.
- `groups.test.ts` covers joining, leaving, removal and what each person may still see.
- `replies.test.ts` covers replies and reactions, and what they reveal of unsent and older messages.
- `save.test.ts` covers copying originals, adding my own to an album, who gets the sharp version, duplicates, the trash, full storage and refusals.
- `data-safety.test.ts` uses every feature, then checks that no photo or album changed and that Connect sent Immich only expected requests.
- `resilience.test.ts` starts a second Connect behind a proxy that breaks Immich on demand: outages, broken downloads, malformed answers. It also checks settings and that logs hold no secrets.
- `push.test.ts` starts a second Connect and an imitation of a push service. It decrypts what arrives and checks who gets a notification, what it reveals and where the server may send. It waits for the recheck interval too.
- `search.test.ts` covers finding messages and the photos of a chat, and what stays hidden there.
- `devices.test.ts` covers my own account, the list of logins and ending one from another.
- `photo-edits.test.ts` covers photos that were cropped or turned in Immich.
- `edits.test.ts` covers changing sent messages and answering one photo.
- `retries.test.ts` covers sending again after a lost answer, with and without changes.
- `migrations.test.ts` upgrades a database that holds data from the first version.
- `videos.test.ts` covers who gets the original of a video and who only a converted copy.
- `sessions.test.ts` covers logins that ran out, ended in Immich, or were made with another encryption key.
- `library.test.ts` covers finding photos by album, person and date, and the "Send with Connect" album.
- `photos.test.ts` covers sharing, unsending, locked photos, and that no key reaches a browser.
- `revocation.test.ts` covers ended sessions and deleted users. It takes about 35 seconds because it waits for the real recheck interval.

## Browser tests

`phone.test.ts` runs twice, as an Android phone and as an iPhone. `finding.test.ts`, `talking.test.ts` and `retrying.test.ts` run on those and on a desktop screen, the other files only on the desktop. To run one group: `./scripts/stack.sh e2e --project=iphone`.

Tests create their own accounts and delete them afterwards.

## Screenshots

`./scripts/stack.sh screenshots` takes the pictures in the README again. Do that after changing how the app looks. It invents a family, fills their libraries with public domain photos from Wikimedia Commons (`tests/screenshots/sample-photos.json`), and removes the accounts afterwards. The photos are downloaded once, into `dev/sample-media`, and appear in the repository only as part of the screenshots and, made smaller, in the [demo](../demo/README.md). Use only photos marked CC0, without recognizable people.

## Testing the tests

A test that cannot fail proves nothing. `stack.sh mutate` copies the code, removes one protection at a time (such as the membership check), and fails unless the tests notice. When you add a protection, add it to `scripts/mutate.ts`.

## Not covered

- Authentik itself. Dex stands in for it.
- Pinching and dragging the page with real touches in Safari's engine. There the tests send the same events by script; in Chromium they also use real touches.
- A list that keeps gliding after a swipe on iOS. The test for the button to the latest message imitates it.
- Video decoding, because headless Chromium lacks the codec. The test checks that byte ranges are served.
- CI on GitHub runs everything except `stack.sh mutate`. Run that before a release.
- The push services of Apple, Google and Mozilla, and tapping a notification on a real phone. The browser tests imitate both, on Android only.
- HEIC photos in Safari. Only the choice of who gets them is tested.
- Firefox, and real phones. `phone.test.ts` runs in the engines of Chrome and Safari with a phone's screen, but the on-screen keyboard, installing on iOS and the space around the camera are only imitated. Try those by hand on an iPhone and an Android phone after changing them.
- What a screen reader user experiences; the automated checks find only some problems.
- Load, and several Connect processes at once.
