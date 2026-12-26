const PREFIX = 'connect.draft.';
const TRY_PREFIX = 'connect.try.';

/**
 * A message that was sent without learning whether it arrived. Trying again with the same `clientId`
 * cannot create a second one.
 */
export interface Try {
  clientId: string;
  body: string;
  /** Everything that was sent, for comparing. */
  content: string;
  /** Sent more than once with different content, so it is unknown which version arrived. */
  mixed: boolean;
}

/** The next try of a message. Keeps the ID of the one before, if that is still open. */
export function nextTry(before: Try | null, body: string, content: string, newId: () => string) {
  return {
    clientId: before?.clientId ?? newId(),
    body,
    content,
    mixed: before !== null && (before.mixed || before.content !== content),
  } satisfies Try;
}

function readTry(stored: string): Try | null {
  try {
    const value = JSON.parse(stored);
    return typeof value?.clientId === 'string' && typeof value.body === 'string' ? value : null;
  } catch {
    return null;
  }
}

/** Without a value, removes it. When the storage is full or off, it lasts until the app is closed. */
function store(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // See above.
  }
}

/**
 * Text that was typed but not sent, per chat, and whether sending it was tried. Kept on this device,
 * so it survives closing the app. It is the person's own text; nothing that others wrote is stored.
 * See docs/adr/0014 and 0016.
 */
export class Drafts {
  private texts = $state<Record<string, string>>({});
  private tries: Record<string, Try> = {};
  /** Before this, an empty text can also mean that it was not read yet. */
  ready = $state(false);

  /** Needs a browser, so this is not done when creating it. */
  load() {
    for (const key of Object.keys(localStorage)) {
      const value = localStorage.getItem(key)!;
      if (key.startsWith(PREFIX)) this.texts[key.slice(PREFIX.length)] = value;
      const attempt = key.startsWith(TRY_PREFIX) && readTry(value);
      if (attempt) this.tries[key.slice(TRY_PREFIX.length)] = attempt;
    }
    this.ready = true;
  }

  get(conversationId: string): string {
    return this.texts[conversationId] ?? '';
  }

  set(conversationId: string, text: string) {
    this.texts[conversationId] = text;
    store(PREFIX + conversationId, text);
  }

  getTry(conversationId: string): Try | null {
    return this.tries[conversationId] ?? null;
  }

  /** Null once it is known what became of the message, or when the person gave it up. */
  setTry(conversationId: string, attempt: Try | null) {
    if (attempt) this.tries[conversationId] = attempt;
    else delete this.tries[conversationId];
    store(TRY_PREFIX + conversationId, attempt && JSON.stringify(attempt));
  }
}

/** For the login page, which every way of being logged out leads to. */
export function forgetDrafts() {
  for (const key of Object.keys(localStorage))
    if (key.startsWith(PREFIX) || key.startsWith(TRY_PREFIX)) localStorage.removeItem(key);
}
