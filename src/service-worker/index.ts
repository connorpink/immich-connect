import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';
import type { PushMessage } from '../lib/contracts.ts';

/**
 * Keeps the app's own code on the device, shows a page when there is no connection, and shows
 * notifications.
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

self.addEventListener('push', (event) => {
  const message = event.data?.json() as PushMessage | undefined;
  if (message) event.waitUntil(show(message));
});

/** Phones stop accepting messages from an app that does not show each one. */
async function show({ title, conversationId, unread }: PushMessage) {
  await self.registration.showNotification(title, {
    // One per chat: a new one replaces the last, with sound.
    tag: conversationId,
    ...{ renotify: true },
    icon: '/icons/petals/icon-192.png',
    badge: '/icons/petals/badge-96.png',
    data: { conversationId },
  });
  if ('setAppBadge' in self.navigator) await self.navigator.setAppBadge(unread).catch(() => {});
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openChat(`/c/${event.notification.data.conversationId}`));
});

/** Uses the app if it is already open, so nothing typed there is lost. */
async function openChat(path: string) {
  const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!open) return void (await self.clients.openWindow(path));
  await open.focus().catch(() => {});
  open.postMessage({ open: path });
}

/** The browser replaced this device's registration while the app was closed. */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(renew());
});

async function renew() {
  const answer = await fetch('/api/v1/push/key');
  if (!answer.ok) return;
  const { publicKey } = (await answer.json()) as { publicKey: string };
  const subscription = await self.registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: publicKey,
  });
  await fetch('/api/v1/push/subscription', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(subscription),
  });
}
