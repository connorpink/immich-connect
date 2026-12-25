import { goto } from '$app/navigation';
import { api } from './api.ts';
import { LiveEvent, type Conversation, type Me, type Outbox } from './contracts.ts';

type Listener = (event: LiveEvent) => void;

/** The conversation list and the live connection, shared by all signed-in pages. */
export class Chat {
  conversations = $state<Conversation[]>([]);
  loaded = $state(false);
  /** Photos collected in the Immich app. */
  outbox = $state.raw<Outbox | null>(null);
  online = $state(true);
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

  /** Opens the live connection and keeps the list current. Returns a function that closes it. */
  connect() {
    const source = new EventSource('/api/v1/events');
    let opened = false;
    const refreshAll = () => {
      void this.refresh().catch(() => {});
    };
    source.onopen = () => {
      this.online = true;
      refreshAll();
      // After a dropped connection, open pages must catch up on what they missed.
      if (opened)
        for (const { id } of this.conversations)
          for (const listener of this.listeners) listener({ type: 'message', conversationId: id });
      opened = true;
    };
    source.onerror = () => {
      this.online = false;
      if (source.readyState === EventSource.CLOSED) refreshAll();
    };
    source.onmessage = ({ data }) => {
      const event = LiveEvent.parse(JSON.parse(data));
      refreshAll();
      for (const listener of this.listeners) listener(event);
    };
    source.addEventListener('signed-out', () => {
      source.close();
      void goto('/login');
    });
    // People come back here right after choosing photos in Immich.
    const checkOutbox = () => {
      if (document.visibilityState === 'visible') void this.refreshOutbox().catch(() => {});
    };
    checkOutbox();
    document.addEventListener('visibilitychange', checkOutbox);
    return () => {
      document.removeEventListener('visibilitychange', checkOutbox);
      source.close();
    };
  }
}
