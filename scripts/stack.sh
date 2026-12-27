#!/usr/bin/env bash
# Manages the development stack only. The project name is fixed, so no other stack can be affected.
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT=immich-connect-dev
ENV_FILE=dev/.env
compose() { docker compose --project-name "$PROJECT" --env-file "$ENV_FILE" -f dev/compose.yml "$@"; }

make_env() {
  [[ -f $ENV_FILE ]] && return
  umask 077
  local password=connect-dev hash
  hash=$(docker run --rm docker.io/library/node:26-alpine sh -c \
    "apk add -q apache2-utils >/dev/null && htpasswd -bnBC 10 '' '$password'" | tr -d ':\n')
  {
    echo "IMMICH_VERSION=v4.0.1"
    echo "IMMICH_DB_PASSWORD=$(openssl rand -hex 24)"
    echo "CONNECT_DB_PASSWORD=$(openssl rand -hex 24)"
    echo "CONNECT_ENCRYPTION_KEY=$(openssl rand -base64 32)"
    echo "OIDC_CLIENT_SECRET=$(openssl rand -hex 24)"
    echo "# Shared by the throwaway test accounts only."
    echo "TEST_PASSWORD=$password"
    echo "TEST_PASSWORD_HASH='$hash'"
  } >"$ENV_FILE"
  echo "Created $ENV_FILE"
}

# Tests run against the container, so it must hold the current code. Quick when nothing changed.
update_connect() { compose up -d --build --wait connect >/dev/null 2>&1 || compose up -d --build --wait connect; }

load_env() { set -a; source "$ENV_FILE"; set +a; }
host_env() {
  load_env
  export IMMICH_URL=http://127.0.0.1:12283 ORIGIN=http://localhost:13100
  export DATABASE_URL="postgres://connect:$CONNECT_DB_PASSWORD@127.0.0.1:13432/connect"
}

case "${1:-}" in
  up) make_env; compose up -d --build --wait ;;
  backend) make_env; compose up -d --wait immich dex connect-db ;;
  seed) shift; host_env; pnpm exec tsx scripts/seed.ts "$@" ;;
  dev) host_env; compose stop connect; pnpm dev ;;
  test) shift; host_env; update_connect; pnpm build >/dev/null; pnpm test:integration "$@" ;;
  e2e) shift; host_env; update_connect; pnpm test:e2e "$@" ;;
  screenshots) host_env; update_connect; pnpm exec playwright test -c playwright.screenshots.config.ts ;;
  mutate) host_env; pnpm exec tsx scripts/mutate.ts ;;
  status) compose ps ;;
  logs) shift; compose logs --tail 100 "$@" ;;
  down) compose down ;;
  reset)
    echo "Deleting all data of the $PROJECT stack (test accounts, sample photos, chats)."
    compose down --volumes
    "$0" up && "$0" seed
    ;;
  *) echo "Usage: $0 {up|backend|seed|dev|test|e2e|screenshots|mutate|status|logs|down|reset}" >&2; exit 2 ;;
esac
