import { getConfig } from '#lib/server/config.ts';
import { getImmich } from '#lib/server/immich/index.ts';
import { completeLogin } from '#lib/server/login.ts';
import { describeError, log } from '#lib/server/log.ts';
import type { RequestHandler } from './$types.js';

/** The way back from the OIDC provider. Immich checks the answer and creates the session. */
export const GET: RequestHandler = async (event) => {
  const [state, codeVerifier] = event.cookies.get('connect_oidc')?.split('.') ?? [];
  event.cookies.delete('connect_oidc', { path: '/auth/oidc' });
  let location = '/';
  try {
    // The state ties this response to the browser that started the login.
    if (!state || !codeVerifier || event.url.searchParams.get('state') !== state)
      throw new Error('state does not match');
    const immich = await getImmich();
    const session = await immich.finishOidc({
      callbackUrl: `${getConfig().ORIGIN}/auth/oidc/callback${event.url.search}`,
      state,
      codeVerifier,
    });
    await completeLogin(event, session);
  } catch (error) {
    log.warn('OIDC login failed', { reason: describeError(error) });
    location = '/login?error=sso';
  }
  return new Response(null, { status: 302, headers: { location } });
};
