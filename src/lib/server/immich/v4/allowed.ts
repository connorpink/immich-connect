/**
 * Every request Connect may send to Immich. Session tokens would allow anything their user can do,
 * including deleting photos, so anything not listed here is refused before it leaves Connect.
 * Nothing on this list can delete, trash, replace or edit a photo, or delete an album.
 */
const ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

const ALLOWED: [method: string, path: string][] = [
  // Login
  ['GET', '/public/config'],
  ['POST', '/auth/login'],
  ['POST', '/auth/logout'],
  ['POST', '/oauth/authorize'],
  ['POST', '/oauth/callback'],
  // Reading
  ['GET', '/users'],
  ['GET', '/users/me'],
  ['GET', `/users/${ID}`],
  ['GET', `/users/${ID}/profile-image`],
  ['POST', '/search/metadata'],
  ['POST', '/sync/stream'],
  ['GET', '/people'],
  ['GET', '/partners'],
  ['GET', '/timeline/buckets'],
  ['GET', '/timeline/bucket'],
  ['GET', `/people/${ID}/thumbnail`],
  ['GET', `/assets/${ID}`],
  ['GET', `/assets/${ID}/thumbnail`],
  ['GET', `/assets/${ID}/video/playback`],
  ['GET', `/assets/${ID}/original`],
  // Connect's own share links
  ['POST', '/shared-links'],
  ['GET', `/shared-links/${ID}`],
  ['DELETE', `/shared-links/${ID}`],
  ['DELETE', `/shared-links/${ID}/assets`],
  // Albums. The DELETE takes photos out of an album; they stay in the library.
  ['GET', '/albums'],
  ['POST', '/albums'],
  ['PUT', `/albums/${ID}/assets`],
  ['DELETE', `/albums/${ID}/assets`],
  // Saving: adds a new file, never replaces one
  ['POST', '/assets'],
];

const patterns = ALLOWED.map(([method, path]) => [method, new RegExp(`^${path}$`)] as const);

/** Whether a request is on the list. `path` is without /api and without the query. */
export function isAllowed(method: string, path: string): boolean {
  return patterns.some(([allowed, pattern]) => allowed === method && pattern.test(path));
}

/** `fetch` for one Immich server that sends only the requests listed above. */
export function restrictedFetch(baseUrl: string): typeof fetch {
  const base = new URL(baseUrl);
  return async (input, init) => {
    const request = input instanceof Request ? input : null;
    // Parsing first resolves tricks such as "..", so what is checked is what is sent.
    const url = new URL(request?.url ?? String(input));
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    const path = url.pathname.slice(base.pathname.length);
    const inside = url.origin === base.origin && url.pathname.startsWith(`${base.pathname}/`);
    if (!inside || !isAllowed(method, path))
      throw new Error(`Connect is not allowed to send ${method} ${url.pathname} to Immich`);
    return fetch(input, init);
  };
}
