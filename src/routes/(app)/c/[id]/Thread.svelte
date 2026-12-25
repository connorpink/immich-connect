<script lang="ts">
  import { getContext, onMount, tick } from 'svelte';
  import { api, errorText } from '#lib/api.ts';
  import type { Chat } from '#lib/chat.svelte.ts';
  import Avatar from '#lib/components/Avatar.svelte';
  import Gallery from '#lib/components/Gallery.svelte';
  import Icon from '#lib/components/Icon.svelte';
  import Lightbox from '#lib/components/Lightbox.svelte';
  import MessagePhotos from '#lib/components/MessagePhotos.svelte';
  import PhotoPicker from '#lib/components/PhotoPicker.svelte';
  import {
    MAX_MESSAGE_LENGTH,
    MAX_PHOTOS_PER_MESSAGE,
    type LibraryPhoto,
    type Message,
  } from '#lib/contracts.ts';
  import { dayLabel, timeOfDay } from '#lib/format.ts';

  let { id }: { id: string } = $props();
  const chat = getContext<Chat>('chat');

  const ATTACHED_SHOWN = 6;
  let messages = $state<Message[]>([]);
  let hasMore = $state(false);
  let loaded = $state(false);
  let error = $state('');
  let draft = $state('');
  let attached = $state<LibraryPhoto[]>([]);
  let picking = $state(false);
  let sending = $state(false);
  let viewing = $state.raw<{ message: Message; index: number } | null>(null);
  let list: HTMLDivElement;
  /** Kept when a send fails, so trying again cannot create a second message. */
  let clientId = crypto.randomUUID();
  let markedSeq = 0;

  const attachedIds = $derived(new Set(attached.map((photo) => photo.id)));
  const waiting = $derived(chat.outbox?.photos.filter((photo) => !attachedIds.has(photo.id)) ?? []);
  const room = $derived(MAX_PHOTOS_PER_MESSAGE - attached.length);

  const conversation = $derived(chat.conversations.find((c) => c.id === id));
  const other = $derived(conversation && chat.other(conversation));
  const lastMine = $derived(messages.findLast((m) => m.senderId === chat.me.id && !m.unsent));

  const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 120;
  async function scrollToEnd() {
    await tick();
    list.scrollTop = list.scrollHeight;
  }

  function merge(incoming: Message[]) {
    const bySeq = new Map([...messages, ...incoming].map((message) => [message.seq, message]));
    messages = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  }

  function markRead() {
    const seq = messages.at(-1)?.seq ?? 0;
    if (seq <= markedSeq || document.visibilityState !== 'visible') return;
    markedSeq = seq;
    void api.markRead(id, seq).catch(() => (markedSeq = 0));
  }

  async function loadNewest() {
    try {
      const follow = !loaded || nearBottom();
      const result = await api.messages(id);
      if (!loaded) hasMore = result.hasMore;
      merge(result.messages);
      loaded = true;
      error = '';
      if (follow) await scrollToEnd();
      markRead();
    } catch (cause) {
      error = errorText(cause);
    }
  }

  async function loadOlder() {
    const height = list.scrollHeight;
    try {
      const result = await api.messages(id, messages[0]?.seq);
      hasMore = result.hasMore;
      merge(result.messages);
      await tick();
      list.scrollTop += list.scrollHeight - height;
    } catch (cause) {
      error = errorText(cause);
    }
  }

  async function send() {
    const body = draft.trim();
    if (sending || (!body && attached.length === 0)) return;
    sending = true;
    error = '';
    try {
      const assetIds = attached.map((photo) => photo.id);
      merge([await api.send(id, { clientId, body, assetIds })]);
      clientId = crypto.randomUUID();
      draft = '';
      attached = [];
      if (assetIds.length) void chat.refreshOutbox().catch(() => {});
      await scrollToEnd();
    } catch (cause) {
      error = errorText(cause);
    } finally {
      sending = false;
    }
  }

  async function unsend(message: Message) {
    const what = message.photos.length ? 'this message and its photos' : 'this message';
    if (!confirm(`Unsend ${what} for both of you?`)) return;
    try {
      await api.unsend(message.id);
      merge([{ ...message, body: '', photos: [], photoCount: 0, unsent: true }]);
    } catch (cause) {
      error = errorText(cause);
    }
  }

  async function clearWaiting() {
    const what = waiting.length === 1 ? 'this photo' : `these ${waiting.length} photos`;
    if (!confirm(`Take ${what} off the list? They stay in your Immich library.`)) return;
    try {
      await api.clearOutbox(waiting.map((photo) => photo.id));
      await chat.refreshOutbox();
    } catch (cause) {
      error = errorText(cause);
    }
  }

  onMount(() => {
    void loadNewest();
    return chat.onEvent((event) => {
      if (event.type === 'message' && event.conversationId === id) void loadNewest();
    });
  });
</script>

<svelte:document onvisibilitychange={markRead} />

<section aria-label={other ? `Chat with ${other.name}` : 'Chat'}>
  <header>
    <a class="icon-button back" href="/" aria-label="Back to chats"><Icon name="back" /></a>
    {#if other}
      <Avatar immichUserId={other.immichUserId} name={other.name} size={36} />
      <h2>{other.name}</h2>
    {/if}
  </header>

  <div class="messages" bind:this={list}>
    {#if hasMore}<button class="button quiet older" onclick={loadOlder}>
        Earlier messages
      </button>{/if}
    {#if loaded && messages.length === 0}
      <p class="muted hello">No messages yet. Say hello or share a photo.</p>
    {/if}
    {#each messages as message, index (message.id)}
      {const mine = $derived(message.senderId === chat.me.id)}
      {const day = $derived(dayLabel(message.createdAt))}
      {const previous = $derived(messages[index - 1])}
      {#if !previous || dayLabel(previous.createdAt) !== day}<p class="day muted">{day}</p>{/if}
      <article class={{ mine }}>
        <div class="bubbles">
          {#if message.unsent}
            <p class="bubble unsent">Message unsent</p>
          {:else}
            {#if message.photos.length}
              <MessagePhotos
                photos={message.photos}
                count={message.photoCount}
                onopen={(index) => (viewing = { message, index })}
              />
            {/if}
            {#if message.body}<p class="bubble">{message.body}</p>{/if}
          {/if}
          <small class="muted">
            {timeOfDay(message.createdAt)}
            {#if message.id === lastMine?.id && other && other.lastReadSeq >= message.seq}· Seen{/if}
          </small>
        </div>
        {#if mine && !message.unsent}
          <button class="icon-button unsend" aria-label="Unsend" onclick={() => unsend(message)}>
            <Icon name="trash" size={18} />
          </button>
        {/if}
      </article>
    {/each}
  </div>

  {#if error}<p class="error notice" role="alert">{error}</p>{/if}
  <form
    onsubmit={(event) => {
      event.preventDefault();
      void send();
    }}
  >
    {#if waiting.length && room > 0}
      <div class="waiting">
        <span>
          {waiting.length}{chat.outbox?.hasMore ? '+' : ''} waiting from Immich
          {#if chat.outbox?.skipped}
            <small class="muted">({chat.outbox.skipped} skipped: not yours)</small>
          {/if}
        </span>
        <button
          type="button"
          class="button quiet"
          onclick={() => (attached = [...attached, ...waiting.slice(0, room)])}
        >
          Add
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label="Clear waiting photos"
          onclick={clearWaiting}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
    {/if}
    {#if attached.length}
      <ul class="attached" aria-label="Photos to send">
        {#each attached.slice(0, ATTACHED_SHOWN) as photo (photo.id)}
          <li>
            <img src="/api/v1/library/{photo.id}/thumbnail" alt="" />
            <button
              type="button"
              aria-label="Remove photo"
              onclick={() => (attached = attached.filter((other) => other.id !== photo.id))}
            >
              <Icon name="close" size={14} />
            </button>
          </li>
        {/each}
        {#if attached.length > ATTACHED_SHOWN}
          <li class="rest">
            +{attached.length - ATTACHED_SHOWN}
            <button type="button" aria-label="Remove all photos" onclick={() => (attached = [])}>
              <Icon name="close" size={14} />
            </button>
          </li>
        {/if}
      </ul>
    {/if}
    <div class="compose">
      <button
        type="button"
        class="icon-button"
        aria-label="Add photos"
        onclick={() => (picking = true)}
      >
        <Icon name="photo" />
      </button>
      <textarea
        rows="1"
        aria-label="Message"
        placeholder="Message"
        maxlength={MAX_MESSAGE_LENGTH}
        bind:value={draft}
        onkeydown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
          event.preventDefault();
          void send();
        }}></textarea>
      <button
        class="icon-button"
        aria-label={sending ? 'Sending' : 'Send'}
        disabled={sending || (!draft.trim() && !attached.length)}
      >
        <Icon name="send" />
      </button>
    </div>
  </form>
</section>

{#if picking}
  <PhotoPicker
    selected={attached}
    onpick={(photos) => (attached = photos)}
    onclose={() => (picking = false)}
  />
{/if}
{#if viewing && viewing.message.photoCount > viewing.message.photos.length}
  <Gallery
    messageId={viewing.message.id}
    count={viewing.message.photoCount}
    onclose={() => (viewing = null)}
  />
{:else if viewing}
  <Lightbox
    photos={viewing.message.photos}
    start={viewing.index}
    onclose={() => (viewing = null)}
  />
{/if}

<style>
  section {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 64px;
    padding: 8px 16px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    font-size: 1.05rem;
  }
  .back {
    display: none;
  }
  .messages {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .older,
  .hello,
  .day {
    align-self: center;
  }
  .hello {
    margin: auto;
  }
  .day {
    font-size: 0.85rem;
    padding: 8px;
  }
  article {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .mine {
    flex-direction: row-reverse;
  }
  .bubbles {
    display: grid;
    justify-items: start;
    gap: 3px;
    max-width: min(76%, 560px);
  }
  .mine .bubbles {
    justify-items: end;
  }
  .bubble {
    padding: 8px 14px;
    border-radius: 18px;
    background: var(--panel);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .mine .bubble {
    background: var(--mine);
    color: #fff;
  }
  .bubble.unsent {
    background: none;
    border: 1px solid var(--line);
    color: var(--muted);
    font-style: italic;
  }
  small {
    font-size: 0.76rem;
    padding: 0 6px;
  }
  @media (hover: hover) {
    .unsend {
      opacity: 0;
    }
    article:hover .unsend,
    .unsend:focus-visible {
      opacity: 1;
    }
  }
  .notice {
    padding: 4px 20px;
  }
  form {
    padding: 8px 12px max(12px, env(safe-area-inset-bottom));
  }
  .compose {
    display: flex;
    align-items: flex-end;
    gap: 4px;
    padding: 4px;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--raised);
  }
  textarea {
    flex: 1;
    min-width: 0;
    max-height: 160px;
    padding: 10px 6px;
    border: 0;
    outline: 0;
    resize: none;
    background: none;
    field-sizing: content;
  }
  .compose:focus-within {
    border-color: var(--accent);
  }
  .attached {
    display: flex;
    gap: 8px;
    margin: 0;
    padding: 6px 4px 10px;
    list-style: none;
    overflow-x: auto;
  }
  .attached li {
    position: relative;
    flex: none;
  }
  .attached img {
    width: 72px;
    height: 72px;
    object-fit: cover;
    border-radius: 10px;
    display: block;
  }
  .attached .rest {
    align-self: center;
    color: var(--muted);
  }
  .waiting {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
    padding: 4px 4px 4px 14px;
    border-radius: 12px;
    background: var(--accent-soft);
  }
  .waiting span {
    flex: 1;
  }
  .waiting small {
    padding: 0;
  }
  .attached li button {
    position: absolute;
    top: -6px;
    right: -6px;
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: #fff;
    background: #333;
  }
  @media (max-width: 720px) {
    .back {
      display: inline-grid;
    }
    header {
      padding-inline-start: 4px;
    }
  }
</style>
