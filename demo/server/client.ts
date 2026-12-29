/** Sends requests to Connect's server inside this worker, as one person's browser would. */
import { server } from 'connect-server';

const ORIGIN = self.location.origin;

/**
 * Browsers forbid code to read and write cookies in requests and answers. So cookies are put in
 * separately, and caught where the server sets them. Only logging in and out does that, and the demo
 * never does two of those at once.
 */
let caught: string[] = [];
const append = Headers.prototype.append;
Headers.prototype.append = function (name, value) {
  if (name.toLowerCase() === 'set-cookie') caught.push(value);
  append.call(this, name, value);
};

export class Browser {
  private cookies = new Map<string, string>();

  constructor(readonly userAgent = navigator.userAgent) {}

  async request(
    url: string,
    init: { method?: string; headers?: HeadersInit; body?: BodyInit; signal?: AbortSignal } = {},
  ) {
    const { pathname, search } = new URL(url, ORIGIN);
    // The app asks for /api/..., wherever it is served.
    const path = pathname.startsWith('/api/') ? `${__BASE__}${pathname}` : pathname;
    const request = new Request(`${ORIGIN}${path}${search}`, {
      method: init.method,
      body: init.body,
      signal: init.signal,
    });
    const headers = new Headers(init.headers);
    headers.set('origin', ORIGIN);
    headers.set('user-agent', this.userAgent);
    headers.set('cookie', [...this.cookies].map((pair) => pair.join('=')).join('; '));
    Object.defineProperty(request, 'headers', { value: headers });
    caught = [];
    const response = await server.respond(request, { getClientAddress: () => '127.0.0.1' });
    for (const cookie of caught.splice(0)) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
      if (value) this.cookies.set(name!, value);
      else this.cookies.delete(name!);
    }
    return response;
  }

  /** Calls the API. Fails unless it worked. */
  async call(path: string, method = 'GET', body?: unknown) {
    const response = await this.request(`/api/v1${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!response.ok)
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return response.status === 204 ? null : response.json();
  }
}
