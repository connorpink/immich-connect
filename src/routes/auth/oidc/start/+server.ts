import { getConfig } from '#lib/server/config.ts';
import { randomToken, sha256 } from '#lib/server/crypto.ts';
import { clientAddress, cookieSecurity } from '#lib/server/http.ts';
import { getImmich } from '#lib/server/immich/index.ts';
import { describeError, log } from '#lib/server/log.ts';
import { loginLimiter } from '#lib/server/rate-limit.ts';
import type { RequestHandler } from './$types.js';

/**
 * Sends the browser to the login page of Immich's OIDC provider. The state and the PKCE verifier
 * wait in a cookie, so only the browser that started a login can finish it.
 */
export const GET: RequestHandler = async (event) => {
  const state = randomToken();
  const verifier = randomToken();
  let location: string;
  try {
    loginLimiter.check(`oidc:${clientAddress(event)}`);
    location = await (
      await getImmich()
    ).startOidc({
      redirectUri: `${getConfig().ORIGIN}/auth/oidc/callback`,
      state,
      codeChallenge: sha256(verifier).toString('base64url'),
    });
  } catch (error) {
    log.warn('could not start OIDC login', { reason: describeError(error) });
    location = '/login?error=sso';
  }
  event.cookies.set('connect_oidc', `${state}.${verifier}`, {
    ...cookieSecurity(),
    path: '/auth/oidc',
    maxAge: 600,
  });
  return new Response(null, { status: 302, headers: { location } });
};
