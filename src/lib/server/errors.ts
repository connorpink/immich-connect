/** For programs to react to. The message next to it is for people. */
export type ErrorCode =
  | 'invalid_request'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'already_sent'
  | 'photo_unavailable'
  | 'rate_limited'
  | 'immich_unavailable'
  | 'internal';

const STATUS: Record<ErrorCode, number> = {
  invalid_request: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  already_sent: 409,
  photo_unavailable: 410,
  rate_limited: 429,
  immich_unavailable: 503,
  internal: 500,
};

/** An error whose message is safe to show to the user. */
export class AppError extends Error {
  override name = 'AppError';
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    /** Sent along, for programs that can use more than the code. */
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

/**
 * Used for both "does not exist" and "not yours", so that the answer never reveals which one it is.
 */
export const notFound = (what: string) => new AppError('not_found', `${what} not found`);
