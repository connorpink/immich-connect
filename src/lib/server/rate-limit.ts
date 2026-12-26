import { getConfig } from './config.ts';
import { AppError } from './errors.ts';
import { ExpiringMap } from './expiring-map.ts';

/** Fixed window, kept in memory. With several app instances, each one counts for itself. */
export class RateLimiter {
  private readonly windows: ExpiringMap<{ count: number }>;

  constructor(
    private readonly limit: number,
    windowMs: number,
    now?: () => number,
  ) {
    this.windows = new ExpiringMap(windowMs, 10_000, now);
  }

  /** Counts one attempt for `key` and throws when there were too many. */
  check(key: string) {
    let window = this.windows.get(key);
    if (!window) this.windows.set(key, (window = { count: 0 }));
    if (++window.count > this.limit)
      throw new AppError('rate_limited', 'Too many attempts. Wait a minute and try again.');
  }
}

let logins: RateLimiter | undefined;
/** Per address, against password guessing. Created late because the limit is a setting. */
export const loginLimiter = {
  check: (key: string) =>
    (logins ??= new RateLimiter(getConfig().LOGIN_ATTEMPTS_PER_MINUTE, 60_000)).check(key),
};
/** Messages per user and minute. */
export const sendLimiter = new RateLimiter(60, 60_000);
/** Reactions per user and minute. */
export const reactionLimiter = new RateLimiter(120, 60_000);
/** Searches per user and minute. The app searches while someone types. */
export const searchLimiter = new RateLimiter(120, 60_000);
/** Chats started and groups changed, per user and minute. Every change is a line in the chat. */
export const changeLimiter = new RateLimiter(60, 60_000);
/** Chats marked as read per user and minute. High, because the app does this for every message. */
export const readLimiter = new RateLimiter(600, 60_000);
/** Saved photos per user and minute. High, because a whole album is saved one by one. */
export const saveLimiter = new RateLimiter(600, 60_000);
