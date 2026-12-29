import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { api } from './api.ts';
import { Drafts } from './drafts.svelte.ts';
import { LiveEvent, type Conversation, type Me, type Message, type Outbox } from './contracts.ts';

type Listener = (event: LiveEvent) => void;

/** How long to wait after the server refused the live connection. */
const RETRY_MS = 5000;
/** After this long in the background, the connection may be dead without the browser knowing. */
const STALE_MS = 15_000;

/** The conversation list and the live connection, shared by all signed-in pages. */
export class Chat {
  conversations = $state<Conversation[]>([]);
  loaded = $state(false);
  /** Photos collected in the Immich app. */
  outbox = $state.raw<Outbox | null>(null);
  online = $state(true);
  readonly drafts = new Drafts();
  /** A message to show once its chat is open. That chat takes it from here. */
  target = $state.raw<Pick<Message, 'id' | 'conversationId'> | null>(null);
  // Not shown anywhere, so it does not need to be reactive.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private readonly listeners = new Set<Listener>();

  constructor(readonly me: Me) {}

  async refresh() {
    this.conversations = await api.conversations();
    this.loaded = true;
  }

  async refreshOutbox() {
    this.outbox = await api.outbox();
  }

  /** Everyone in this conversation except me. */
  others(conversation: Conversation) {
    return conversation.members.filter((member) => member.id !== this.me.id);
  }

  /** The name of the group, or the names of the others. */
  title(conversation: Conversation): string {
    if (conversation.title) return conversation.title;
    return (
      this.others(conversation)
        .map((member) => member.name)
        .join(', ') || 'Only you'
    );
  }

  /** Calls `listener` for every live event. Returns a function that stops this. */
  onEvent(listener: Listener) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /**
   * Opens the live connection and keeps the list current. Phones cut connections of apps in the
   * background, often without a sign, so coming back opens a new one. Returns a function that
   * closes it.
   */
  connect() {
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let opened = false;
    let hiddenSince = 0;
    const refreshAll = () => {
      void this.refresh().catch(() => {});
    };
    const close = () => {
      clearTimeout(retry);
      source?.close();
    };
    const open = () => {
      close();
      source = new EventSource('/api/v1/events');
      source.onopen = () => {
        this.online = true;
        refreshAll();
        // After a dropped connection, open pages must catch up on what they missed.
        if (opened)
          for (const { id } of this.conversations)
            for (const listener of this.listeners)
              listener({ type: 'message', conversationId: id });
        opened = true;
      };
      source.onerror = () => {
        this.online = false;
        // The browser retries lost connections, but gives up after an error page, such as a proxy
        // sends while Connect restarts.
        if (source?.readyState !== EventSource.CLOSED) return;
        refreshAll();
        clearTimeout(retry);
        retry = setTimeout(open, RETRY_MS);
      };
      source.onmessage = ({ data }) => {
        const event = LiveEvent.parse(JSON.parse(data));
        refreshAll();
        for (const listener of this.listeners) listener(event);
      };
      source.addEventListener('signed-out', () => {
        close();
        void goto(resolve('/login'));
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenSince = Date.now();
        return;
      }
      if (hiddenSince && Date.now() - hiddenSince > STALE_MS) open();
      // People come back here right after choosing photos in Immich.
      void this.refreshOutbox().catch(() => {});
    };
    open();
    this.drafts.load();
    void this.refreshOutbox().catch(() => {});
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', open);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', open);
      close();
    };
  }
}
