# 1. A companion app in SvelteKit with PostgreSQL

**Decision.** Connect is a separate app that uses Immich's API. It is one SvelteKit process with its own PostgreSQL database.

**Why.** A fork would have to follow every Immich release. Sharing Immich's database would break on its migrations. Immich itself uses TypeScript and Svelte, so the SDK fits and contributors know the tools. PostgreSQL also carries live updates, which avoids running Redis.

**Cost.** Connect can only do what Immich's API allows.
