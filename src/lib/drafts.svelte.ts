const PREFIX = 'connect.draft.';

/**
 * Text that was typed but not sent, per chat. Kept on this device, so it survives closing the app.
 * It is the person's own text; nothing that others wrote is stored. See docs/adr/0010.
 */
export class Drafts {
  private texts = $state<Record<string, string>>({});

  /** Needs a browser, so this is not done when creating it. */
  load() {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(PREFIX)) this.texts[key.slice(PREFIX.length)] = localStorage.getItem(key)!;
  }

  get(conversationId: string): string {
    return this.texts[conversationId] ?? '';
  }

  set(conversationId: string, text: string) {
    this.texts[conversationId] = text;
    try {
      if (text) localStorage.setItem(PREFIX + conversationId, text);
      else localStorage.removeItem(PREFIX + conversationId);
    } catch {
      // The storage is full or turned off. The text still survives until the app is closed.
    }
  }
}

/** For the login page, which every way of being logged out leads to. */
export function forgetDrafts() {
  for (const key of Object.keys(localStorage))
    if (key.startsWith(PREFIX)) localStorage.removeItem(key);
}
