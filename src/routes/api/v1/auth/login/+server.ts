import { LoginRequest, Me } from '#lib/contracts.ts';
import { getConfig } from '#lib/server/config.ts';
import { AppError } from '#lib/server/errors.ts';
import { clientAddress, open, readBody, reply } from '#lib/server/http.ts';
import { getImmich, ImmichError } from '#lib/server/immich/index.ts';
import { completeLogin } from '#lib/server/login.ts';
import { loginLimiter } from '#lib/server/rate-limit.ts';

/**
 * Logs in with an Immich password, which is passed on and never stored. Every refusal gets the same
 * answer, so it does not tell which accounts exist.
 */
export const POST = open(async (event) => {
  if (!getConfig().PASSWORD_LOGIN) throw new AppError('forbidden', 'Password login is turned off');
  loginLimiter.check(clientAddress(event));
  const { email, password } = await readBody(event, LoginRequest);
  const immich = await getImmich();
  try {
    return reply(Me, await completeLogin(event, await immich.loginWithPassword(email, password)));
  } catch (error) {
    if (error instanceof ImmichError && error.reason !== 'unavailable')
      throw new AppError('unauthenticated', 'Wrong email or password');
    throw error;
  }
});
