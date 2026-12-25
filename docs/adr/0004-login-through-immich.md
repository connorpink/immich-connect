# 4. Login through Immich, with OIDC first

**Decision.** Connect runs Immich's own OIDC login with its own callback address, so each login gives an Immich session. An Immich email and password is the fallback. Connect has no accounts or passwords of its own.

**Why.** Connect needs an Immich session to list people and create links. Logging in to Authentik directly would prove who someone is but give no Immich access. Jellyfin login has the same problem, though it could later serve guests without Immich photos.

**Cost.** The callback address must be registered with the OIDC provider. Connect holds powerful session tokens, so it encrypts them and rechecks them often.
