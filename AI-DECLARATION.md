# How AI was used

Immich Connect is vibe-coded: a person decided what it should do and tried it out, and AI wrote it.

| Part           | AI involvement |
| -------------- | -------------- |
| Design         | Generated      |
| Implementation | Generated      |
| Testing        | Generated      |
| Documentation  | Generated      |
| Review         | Generated      |
| Deployment     | Generated      |

"Generated" means that a human gave the instructions and AI did the work. The categories and levels are those of the [selfhosted community on Lemmy](https://lemmy.world/post/49151085), based on [ai-declaration.md](https://ai-declaration.md/).

## What the human did

- Had the idea, chose the features and made the decisions about them.
- Uses it with family on a real Immich server, and reported bugs found there.
- Approves each release.

## What this means for you

- **No independent person has audited the code.** The security checks were done with AI too.
- There are automated tests, which run against a real Immich. They were also written by AI. [Testing](docs/testing.md) says what they do not cover.
- [Security](docs/security.md) describes how it works and its known limits. Read it before making Connect reachable from the internet.
- The photos in the screenshots are real, not generated.

Reviews by people are very welcome, as are reports of [security problems](SECURITY.md).
