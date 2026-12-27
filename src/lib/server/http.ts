import { isIPv6 } from 'node:net';
import { json, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { getConfig } from './config.ts';
import { AppError, type ErrorCode } from './errors.ts';
import type { Viewer } from './identity.ts';
import { ImmichError } from './immich/index.ts';
import { describeError, log } from './log.ts';

const isHttps = () => getConfig().ORIGIN.startsWith('https://');
/** The __Host- prefix stops other subdomains from planting a cookie. Browsers require HTTPS for it. */
export const sessionCookie = () => (isHttps() ? '__Host-connect_session' : 'connect_session');

/** Logs the browser in. Scripts cannot read this cookie. */
export function setSessionCookie(event: RequestEvent, value: string, expires: Date) {
  event.cookies.set(sessionCookie(), value, {
    path: '/',
    httpOnly: true,
    secure: isHttps(),
    sameSite: 'lax',
    expires,
  });
}

/** Removes the cookie. The session itself is ended in identity.ts. */
export function clearSessionCookie(event: RequestEvent) {
  event.cookies.delete(sessionCookie(), { path: '/', secure: isHttps() });
}

/** For the short-lived cookie of an OIDC login. */
export const cookieSecurity = () => ({
  httpOnly: true,
  secure: isHttps(),
  sameSite: 'lax' as const,
});

/**
 * An IPv6 connection comes with at least 2^64 addresses (a /64 network), so limiting each one would
 * limit nobody. All addresses of such a network count as one. IPv4 addresses stay as they are.
 */
export function network(address: string): string {
  if (!isIPv6(address)) return address;
  const mapped = /^::ffff:(\d+(?:\.\d+){3})$/i.exec(address);
  if (mapped) return mapped[1]!;
  // The URL parser brings all spellings of an address into one form. It knows no zones ("%eth0").
  const plain = new URL(`http://[${address.replace(/%.*/, '')}]`).hostname.slice(1, -1);
  const [start = '', end] = plain.split('::');
  const first = start ? start.split(':') : [];
  const last = end ? end.split(':') : [];
  const zeros = end === undefined ? 0 : 8 - first.length - last.length;
  const groups = [...first, ...Array<string>(zeros).fill('0'), ...last];
  return `${groups.slice(0, 4).join(':')}::/64`;
}

let warnedAboutAddress = false;
/**
 * The client's address or IPv6 network, for limiting login attempts. When ADDRESS_HEADER or XFF_DEPTH does not fit
 * the proxy, all such requests share one limit: logging in keeps working, and nobody gains attempts.
 */
export function clientAddress(event: Pick<RequestEvent, 'getClientAddress'>): string {
  try {
    return network(event.getClientAddress());
  } catch {
    if (!warnedAboutAddress)
      log.warn('no client address: check that the proxy sends ADDRESS_HEADER, and XFF_DEPTH');
    warnedAboutAddress = true;
    return 'unknown';
  }
}

/** Turns any error into an answer that reveals nothing internal. Details go to the log. */
export function errorResponse(error: unknown, requestId: string): Response {
  const respond = (code: ErrorCode, message: string, status: number) =>
    json({ error: { code, message } }, { status, headers: { 'cache-control': 'no-store' } });
  if (error instanceof AppError)
    return json(
      { error: { code: error.code, message: error.message }, ...error.details },
      { status: error.status, headers: { 'cache-control': 'no-store' } },
    );
  if (error instanceof ImmichError) {
    if (error.reason === 'unauthorized')
      return respond('unauthenticated', 'Your Immich session has ended. Log in again.', 401);
    log.warn('Immich request failed', { requestId, reason: error.message });
    return error.reason === 'rejected'
      ? respond('invalid_request', 'Immich refused this request', 400)
      : respond('immich_unavailable', 'Immich is not available right now', 503);
  }
  log.error('request failed', { requestId, reason: describeError(error) });
  return respond('internal', 'Something went wrong', 500);
}

type Handler = (event: RequestEvent, viewer: Viewer) => Promise<Response>;

/** Wraps every API route: requires a login and turns errors into safe responses. */
export function authenticated(handler: Handler) {
  return async (event: RequestEvent): Promise<Response> => {
    try {
      if (!event.locals.viewer) throw new AppError('unauthenticated', 'Log in first');
      return await handler(event, event.locals.viewer);
    } catch (error) {
      return errorResponse(error, event.locals.requestId);
    }
  };
}

/** Like `authenticated`, for the few routes that work without a login. */
export function open(handler: (event: RequestEvent) => Promise<Response>) {
  return async (event: RequestEvent): Promise<Response> => {
    try {
      return await handler(event);
    } catch (error) {
      return errorResponse(error, event.locals.requestId);
    }
  };
}

/** Checks input and reports the first problem in it. */
function check<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  const where = issue.path.length ? `${issue.path.join('.')}: ` : '';
  throw new AppError('invalid_request', `${where}${issue.message}`);
}

/** Reads and checks a JSON body. Insisting on the JSON type also keeps plain HTML forms out. */
export async function readBody<S extends z.ZodType>(event: RequestEvent, schema: S) {
  if (!event.request.headers.get('content-type')?.startsWith('application/json'))
    throw new AppError('invalid_request', 'Send JSON');
  let body: unknown;
  try {
    body = await event.request.json();
  } catch {
    throw new AppError('invalid_request', 'The request is not valid JSON');
  }
  return check(schema, body);
}

/** An ID from the address. Anything else is refused before it reaches the database or Immich. */
export const uuidParam = (event: RequestEvent, name: string) =>
  check(z.uuid(), event.params[name as keyof typeof event.params]);

/** Reads and checks the query string. */
export const readQuery = <S extends z.ZodType>(event: RequestEvent, schema: S) =>
  check(schema, Object.fromEntries(event.url.searchParams));

/** Checks the response against its contract, so the API cannot drift from its documentation. */
export const reply = <S extends z.ZodType>(schema: S, value: z.input<S>, status = 200) =>
  json(schema.parse(value), { status, headers: { 'cache-control': 'no-store' } });

/** For requests that have nothing to answer. */
export const noContent = () => new Response(null, { status: 204 });

const PASS_THROUGH = ['content-type', 'content-length', 'content-range', 'accept-ranges'];

/** Relays a file from Immich. Only known-safe headers are copied: file names and IDs are not. */
export function relayFile(upstream: Response): Response {
  const type = upstream.headers.get('content-type') ?? '';
  if (upstream.ok && !/^(image|video)\//.test(type)) {
    void upstream.body?.cancel();
    throw new ImmichError('unavailable', 'unexpected file type from Immich');
  }
  const headers = new Headers({
    'cache-control': 'private, max-age=300',
    'content-security-policy': "default-src 'none'; sandbox",
    'x-content-type-options': 'nosniff',
  });
  for (const name of PASS_THROUGH) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
