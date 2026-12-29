/**
 * Starts the demo: Connect's server in a worker, then the page that this server makes. From then on
 * the app talks to that worker as if it were a real server.
 */
import type { Answer, Ask } from '../messages.ts';

const HOME = `${__BASE__}/`;
const status = (text: string) => {
  const element = document.querySelector('#status');
  if (element) element.textContent = text;
};

const networkFetch = window.fetch.bind(window);
const worker = new Worker(`${__BASE__}/demo/worker.js`, { type: 'module' });

let lastId = 0;
interface Receiver {
  head(status: number, headers: [string, string][]): void;
  chunk(chunk: Uint8Array<ArrayBuffer>): void;
  end(): void;
}
const receivers = new Map<number, Receiver>();
const ready = new Promise<void>((resolve, reject) => {
  worker.onerror = (event) => reject(new Error(event.message || 'The worker did not start'));
  worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
    if (data.type === 'ready') return resolve();
    if (data.type === 'failed') return reject(new Error(data.reason));
    const receiver = receivers.get(data.id);
    if (data.type === 'head') receiver?.head(data.status, data.headers);
    else if (data.type === 'chunk') receiver?.chunk(data.chunk);
    else {
      receiver?.end();
      receivers.delete(data.id);
    }
  });
});

/** Passes a request to the server in the worker. */
async function ask(request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const body = request.method === 'GET' ? undefined : await request.arrayBuffer();
  const id = ++lastId;
  return new Promise((resolve, reject) => {
    let stream: ReadableStreamDefaultController<Uint8Array>;
    let open = true;
    const stop = () => {
      open = false;
      receivers.delete(id);
      worker.postMessage({ id } satisfies Ask);
    };
    receivers.set(id, {
      head(code, headers) {
        const empty = code === 204 || code === 304;
        const content = new ReadableStream<Uint8Array>({
          start: (controller) => void (stream = controller),
          cancel: stop,
        });
        resolve(new Response(empty ? null : content, { status: code, headers }));
      },
      chunk: (chunk) => open && stream.enqueue(chunk),
      end() {
        if (open) stream?.close();
        open = false;
        reject(new TypeError('The demo server gave no answer'));
      },
    });
    request.signal.addEventListener('abort', () => {
      if (!open) return;
      stop();
      stream?.error(request.signal.reason);
      reject(request.signal.reason);
    });
    const ask: Ask = {
      id,
      url: pathname + search,
      method: request.method,
      headers: [...request.headers],
      body,
    };
    worker.postMessage(ask, body ? [body] : []);
  });
}

/** Requests of the app: its API, and the data of its pages. Files come from the network. */
const isForServer = ({ origin, pathname }: URL) =>
  origin === location.origin && (pathname.startsWith('/api/') || pathname.endsWith('/__data.json'));

window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  if (!isForServer(url)) return networkFetch(input, init);
  const response = await ask(new Request(input instanceof Request ? input : url, init));
  // There is nobody else to log in as, so logging out starts over.
  if (url.pathname === '/api/v1/auth/logout' || response.status === 401) location.replace(HOME);
  return response;
};

/** The part of EventSource that the app uses, on top of the fetch above. */
class DemoEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  private readonly controller = new AbortController();

  constructor(url: string) {
    super();
    void this.listen(url).catch(() => {
      if (this.readyState === 2) return;
      this.readyState = 2;
      this.onerror?.();
    });
  }

  private async listen(url: string) {
    const response = await fetch(url, { signal: this.controller.signal });
    if (!response.ok) throw new Error('refused');
    this.readyState = 1;
    this.onopen?.();
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let rest = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error('ended');
      const events = (rest + decoder.decode(value, { stream: true })).split('\n\n');
      rest = events.pop()!;
      for (const text of events) this.emit(text);
    }
  }

  private emit(text: string) {
    const data = /^data: (.*)$/m.exec(text)?.[1];
    if (data === undefined) return;
    const event = new MessageEvent(/^event: (.*)$/m.exec(text)?.[1] ?? 'message', { data });
    if (event.type === 'message') this.onmessage?.(event);
    this.dispatchEvent(event);
  }

  close() {
    this.readyState = 2;
    this.controller.abort();
  }
}
window.EventSource = DemoEventSource as unknown as typeof EventSource;

/** Resolves once pictures go through the service worker. */
async function takeControl() {
  const workers = navigator.serviceWorker;
  if (!workers)
    throw new Error(
      'Your browser turns off a needed feature here. Try a window that is not private.',
    );
  workers.addEventListener('message', async ({ data, ports }) => {
    const headers = { accept: data.accept as string };
    const response = await ask(new Request(new URL(data.url, location.origin), { headers }));
    const body = await response.arrayBuffer();
    ports[0]!.postMessage({ status: response.status, headers: [...response.headers], body }, [
      body,
    ]);
  });
  workers.startMessages();
  const controlled = new Promise<void>((resolve) => {
    if (workers.controller) resolve();
    workers.addEventListener('controllerchange', () => resolve());
  });
  await workers.register(`${__BASE__}/demo-sw.js`, { scope: HOME });
  if (!workers.controller) (await workers.ready).active?.postMessage('claim');
  await controlled;
}

/** Leaves out what only makes sense for a real installation, and forgets the last visit. */
function tidy() {
  for (const name of Object.keys(localStorage))
    if (name.startsWith('connect.')) localStorage.removeItem(name);
  localStorage.setItem('connect.installDismissed', 'yes');
  delete (window as { PushManager?: unknown }).PushManager;
}

async function start() {
  // Chats get a new address on every visit.
  history.replaceState(null, '', HOME);
  tidy();
  await Promise.all([takeControl(), ready]);
  const html = await (await ask(new Request(new URL(HOME, location.origin)))).text();
  const extras = document.querySelector<HTMLTemplateElement>('#extras')!;
  const banner = extras.content.querySelector('aside')!.outerHTML;
  const style = extras.content.querySelector('style')!.outerHTML;
  const page = html
    // The app's template expects to be at the root of its site. The demo is not for installing.
    .replace(/<link rel="manifest"[^>]*>/, '')
    .replaceAll('href="/icons/', `href="${HOME}icons/`)
    .replace('</head>', `${style}</head>`)
    .replace(/<body[^>]*>/, `$&${banner}`);
  document.open();
  document.write(page);
  document.close();
}

start().catch((error) => {
  console.error(error);
  status(`The demo could not start. ${error instanceof Error ? error.message : ''}`);
});
