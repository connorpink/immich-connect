import { redirect } from '@sveltejs/kit';
import { getConfig } from '#lib/server/config.ts';
import { getImmich, type LoginOptions } from '#lib/server/immich/index.ts';
import { describeError, log } from '#lib/server/log.ts';
import type { PageServerLoad } from './$types.js';

/** Offers only the ways to log in that both Immich and Connect have turned on. */
export const load: PageServerLoad = async ({ locals, url }) => {
  if (locals.viewer) redirect(303, '/');
  let options: LoginOptions | null = null;
  try {
    options = await (await getImmich()).loginOptions();
  } catch (error) {
    log.warn('login options unavailable', { reason: describeError(error) });
  }
  return {
    available: options !== null,
    password: Boolean(options?.password) && getConfig().PASSWORD_LOGIN,
    sso: options?.oidc.enabled ? options.oidc.buttonText : null,
    ssoFailed: url.searchParams.get('error') === 'sso',
  };
};
