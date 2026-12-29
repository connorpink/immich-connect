/**
 * The demo's service worker. Pictures are loaded by the browser itself, so only a service worker can
 * pass their requests on to the server, which runs in a worker of the page.
 */
/// <reference lib="webworker" />
const worker = self as unknown as ServiceWorkerGlobalScope;

worker.addEventListener('install', () => void worker.skipWaiting());
worker.addEventListener('activate', (event) => event.waitUntil(worker.clients.claim()));
// A page that was reloaded without its cache is not under control until this.
worker.addEventListener('message', (event) => event.waitUntil(worker.clients.claim()));

worker.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== worker.location.origin || !url.pathname.startsWith('/api/v1/')) return;
  event.respondWith(ask(event.clientId, url.pathname + url.search, event.request));
});

async function ask(clientId: string, url: string, request: Request): Promise<Response> {
  const page = await worker.clients.get(clientId);
  if (!page) return new Response(null, { status: 503 });
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise<Response>((resolve) => {
    port1.onmessage = ({ data }) =>
      resolve(new Response(data.body, { status: data.status, headers: data.headers }));
  });
  page.postMessage({ url, accept: request.headers.get('accept') ?? '' }, [port2]);
  return answer;
}
