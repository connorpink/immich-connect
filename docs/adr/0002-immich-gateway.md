# 2. One gateway to Immich, with an adapter per major version

**Decision.** The app depends on our `ImmichGateway` interface. Only `src/lib/server/immich/` may import the SDK, enforced by lint. Responses are validated there.

**Why.** Immich changes its API in major versions; version 4 moved many updates from `PUT` to `PATCH`. A change should affect one folder and fail clearly.

**Cost.** A little translation code, and a new adapter for each major version.
