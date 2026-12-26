<!--
@component
Finds messages by their text, in one chat or all of them.
-->
<script lang="ts">
  import { getContext } from 'svelte';
  import { api, errorText } from '../api.ts';
  import type { Chat } from '../chat.svelte.ts';
  import { MAX_SEARCH_LENGTH, type Conversation, type Message } from '../contracts.ts';
  import { dayLabel, timeOfDay } from '../format.ts';
  import { excerpt } from '../search.ts';
  import { whenVisible } from '../when-visible.ts';
  import Modal from './Modal.svelte';

  let {
    within,
    onpick,
    onclose,
  }: {
    /** Leave out to search all chats. */
    within?: Conversation;
    onpick: (message: Message) => void;
    onclose: () => void;
  } = $props();
  const chat = getContext<Chat>('chat');
  /** Long enough that not every letter is a search. */
  const PAUSE_MS = 250;

  let query = $state('');
  /** What the results below belong to. */
  let searched = $state('');
  let results = $state.raw<Message[]>([]);
  let hasMore = $state(false);
  let error = $state('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;

  $effect(() => () => clearTimeout(timer));

  /** Newest first. Answers to an earlier search are ignored when they arrive late. */
  async function search(more = false) {
    clearTimeout(timer);
    const turn = ++latest;
    const text = query.trim();
    error = '';
    if (!text) {
      [results, hasMore, searched] = [[], false, ''];
      return;
    }
    try {
      const before = more ? results.at(-1)?.seq : undefined;
      const page = await api.search({ query: text, conversationId: within?.id, before });
      if (turn !== latest) return;
      const found = page.messages.toReversed();
      results = more ? [...results, ...found] : found;
      hasMore = page.hasMore;
      searched = text;
    } catch (cause) {
      if (turn === latest) error = errorText(cause);
    }
  }

  function typed() {
    clearTimeout(timer);
    timer = setTimeout(search, PAUSE_MS);
  }

  /** Where it was said, unless the sender's name already tells. */
  function place({ conversationId, senderId }: Message): string {
    const found = chat.conversations.find(({ id }) => id === conversationId);
    if (within || !found) return '';
    if (found.kind === 'group') return `in ${chat.title(found)}`;
    return senderId === chat.me.id ? `to ${chat.title(found)}` : '';
  }
</script>

<Modal title={within ? `Search ${chat.title(within)}` : 'Search all chats'} {onclose}>
  <form
    role="search"
    onsubmit={(event) => {
      event.preventDefault();
      void search();
    }}
  >
    <!-- The dialog was opened to type here. -->
    <!-- svelte-ignore a11y_autofocus -->
    <input
      type="search"
      aria-label="Search messages"
      placeholder="Search messages"
      autocomplete="off"
      enterkeyhint="search"
      maxlength={MAX_SEARCH_LENGTH}
      autofocus
      bind:value={query}
      oninput={typed}
    />
  </form>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <ul>
    {#each results as message (message.id)}
      <li>
        <button onclick={() => onpick(message)}>
          <span class="row">
            <strong>
              {message.senderId === chat.me.id ? 'You' : message.senderName}
              <span class="muted">{place(message)}</span>
            </strong>
            <small class="muted">
              {dayLabel(message.createdAt)}, {timeOfDay(message.createdAt)}
            </small>
          </span>
          <span class="text">
            {#each excerpt(message.body, searched) as { text, hit }, i (i)}
              {#if hit}<mark>{text}</mark>{:else}{text}{/if}
            {/each}
          </span>
        </button>
      </li>
    {/each}
  </ul>
  {#if hasMore}
    {#key results.length}
      <p class="muted" {@attach whenVisible(() => void search(true))}>Loading…</p>
    {/key}
  {/if}
  <p class="muted none" role="status">
    {searched && results.length === 0 && !error ? `Nothing found for “${searched}”` : ''}
  </p>
</Modal>

<style>
  input {
    width: 100%;
  }
  ul {
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
  }
  li button {
    display: grid;
    gap: 2px;
    width: 100%;
    padding: 10px 8px;
    border-radius: 10px;
    text-align: start;
  }
  li button:hover {
    background: var(--accent-soft);
  }
  .row {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }
  strong {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.92rem;
  }
  strong span {
    font-weight: 400;
  }
  small {
    flex: none;
  }
  .text {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  mark {
    color: inherit;
    font-weight: 600;
    background: light-dark(#ffe58a, #6b5600);
    border-radius: 3px;
  }
  .none {
    text-align: center;
  }
</style>
