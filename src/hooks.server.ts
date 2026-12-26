import { randomUUID } from 'node:crypto';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { getConfig } from '#lib/server/config.ts';
import { getDb, migrate } from '#lib/server/db/index.ts';
import { describeDevice } from '#lib/server/device.ts';
import { AppError } from '#lib/server/errors.ts';
import { startEvents } from '#lib/server/events.ts';
import { clearSessionCookie, errorResponse, sessionCookie } from '#lib/server/http.ts';
import { authenticate } from '#lib/server/identity.ts';
import { describeError, log } from '#lib/server/log.ts';

/** Runs once at startup. Fails early on wrong settings, before any request is answered. */
export const init: ServerInit = async () => {
  getConfig();
  await migrate(getDb());
  await startEvents();
  log.info('Immich Connect is ready');
};

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** SvelteKit checks the origin of form posts only; this covers JSON requests too. */
function isCrossSite(request: Request): boolean {
  if (SAFE.has(request.method)) return false;
  const origin = request.headers.get('origin');
  if (origin) return origin !== getConfig().ORIGIN;
  // Browsers always send Origin here. Without it this is a non-browser client, which holds no
  // ambient cookies, unless a browser says otherwise.
  const site = request.headers.get('sec-fetch-site');
  return site !== null && site !== 'same-origin';
}

/**
 * Runs for every request: blocks cross-site writes, finds out who is asking, and adds security
 * headers. Everything after this can trust `event.locals.viewer`.
 */
export const handle: Handle = async ({ event, resolve }) => {
  const started = performance.now();
  event.locals.requestId = randomUUID();
  event.locals.viewer = null;

  let response: Response;
  try {
    if (isCrossSite(event.request)) throw new AppError('forbidden', 'Cross-site request blocked');
    const cookie = event.cookies.get(sessionCookie());
    if (cookie && !event.url.pathname.startsWith('/health')) {
      event.locals.viewer = await authenticate(
        getDb(),
        cookie,
        describeDevice(event.request.headers.get('user-agent')),
      );
      if (!event.locals.viewer) clearSessionCookie(event);
    }
    response = await resolve(event);
  } catch (error) {
    response = errorResponse(error, event.locals.requestId);
  }

  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'same-origin');
  response.headers.set('x-request-id', event.locals.requestId);
  log.debug('request', {
    requestId: event.locals.requestId,
    method: event.request.method,
    route: event.route.id,
    status: response.status,
    ms: Math.round(performance.now() - started),
  });
  return response;
};

/** Logs unexpected errors under the request ID and tells the browser nothing about them. */
export const handleError: HandleServerError = ({ kind, error, event }) => {
  if (kind !== 'unknown') return;
  log.error('unhandled error', {
    requestId: event.locals.requestId,
    reason: describeError(error),
  });
  return { message: 'Something went wrong' };
};
