import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';

/**
 * Keeps the app's own code on the device, and shows a page when there is no connection.
 *
 * Never stores chats, photos or pages: they must be gone after logging out, and someone who lost
 * access to a photo must not find it here. Everything not listed in FILES goes to the network.
 */
const CACHE = `app-${version}`;
const FILES = new Set([...immutable, ...assets].map(({ path }) => `/${path.replace(/^\//, '')}`));
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  // Asks the server even if the browser holds a copy: proxies may let it keep an old one for hours.
  const files = [...FILES].map((path) => new Request(path, { cache: 'no-cache' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(files)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))),
      ),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (FILES.has(url.pathname)) event.respondWith(stored(url.pathname, request));
  else if (request.mode === 'navigate')
    event.respondWith(fetch(request).catch(() => stored(OFFLINE, request)));
});

/** Answers from the device, or from the network if the browser has cleaned up. */
async function stored(path: string, request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  return (await cache.match(path)) ?? fetch(request);
}
