<!--
@component
One open chat: its messages, and the box for writing and adding photos. Created anew for every
chat, so nothing carries over from one to the next.
-->
<script lang="ts">
  import { getContext, onMount, tick } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { api, errorText } from '#lib/api.ts';
  import type { Chat } from '#lib/chat.svelte.ts';
  import Avatar from '#lib/components/Avatar.svelte';
  import Gallery from '#lib/components/Gallery.svelte';
  import GroupInfo from '#lib/components/GroupInfo.svelte';
  import Icon from '#lib/components/Icon.svelte';
  import Lightbox from '#lib/components/Lightbox.svelte';
  import MessagePhotos from '#lib/components/MessagePhotos.svelte';
  import PhotoPicker from '#lib/components/PhotoPicker.svelte';
  import SaveDialog from '#lib/components/SaveDialog.svelte';
  import {
    MAX_MESSAGE_LENGTH,
    MAX_PHOTOS_PER_MESSAGE,
    type LibraryPhoto,
    type Message,
    type MessagePhoto,
  } from '#lib/contracts.ts';
  import { notifications } from '#lib/notifications.svelte.ts';
  import { newId } from '#lib/new-id.ts';
  import { dayLabel, noticeText, timeOfDay } from '#lib/format.ts';
  import { isSendable } from '#lib/sendable.ts';
  import { isTouch } from '#lib/viewport.ts';

  let { id }: { id: string } = $props();
  const chat = getContext<Chat>('chat');

  const ATTACHED_SHOWN = 6;
  const ALLOW_SAVE = 'connect.allowSave';
  let messages = $state<Message[]>([]);
  let hasMore = $state(false);
  let loaded = $state(false);
  let error = $state('');
  let draft = $state('');
  let attached = $state<LibraryPhoto[]>([]);
  let picking = $state(false);
  let sending = $state(false);
  let showGroup = $state(false);
  let saving = $state.raw<Message | null>(null);
  let allowSave = $state(true);
  let viewing = $state.raw<{ message: Message; index: number } | null>(null);
  let list: HTMLDivElement;
  /** Kept when a send fails, so trying again cannot create a second message. */
  let clientId = newId();
  let markedSeq = 0;

  const attachedIds = $derived(new Set(attached.map((photo) => photo.id)));
  const room = $derived(MAX_PHOTOS_PER_MESSAGE - attached.length);

  const conversation = $derived(chat.conversations.find((c) => c.id === id));
  const isGroup = $derived(conversation?.kind === 'group');
  const others = $derived(conversation ? chat.others(conversation) : []);
  const otherId = $derived(isGroup ? undefined : others[0]?.immichUserId);
  /** Photos from the Immich album that can be sent in this chat. */
  const waiting = $derived(
    chat.outbox?.photos.filter(
      (photo) => isSendable(photo, otherId) && !attachedIds.has(photo.id),
    ) ?? [],
  );
  const title = $derived(conversation ? chat.title(conversation) : '');
  const lastMine = $derived(
    messages.findLast((m) => m.senderId === chat.me.id && !m.unsent && !m.notice),
  );

  /** Whether the page before this one in the browser's history is the chat list. */
  let cameFromList = false;
  afterNavigate(({ from, type }) => {
    cameFromList = from?.url.pathname === '/' && type !== 'popstate';
  });

  /** Goes back instead of forward to the list. Otherwise a phone's own Back would reopen this chat. */
  function back(event: MouseEvent) {
    if (!cameFromList || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    history.back();
  }

  const nearBottom = (node: HTMLElement = list) =>
    node.scrollHeight - node.scrollTop - node.clientHeight < 120;

  /** Keeps the newest message in view when the keyboard opens or the message box grows. */
  function stayAtEnd(node: HTMLElement) {
    let atEnd = true;
    let height = node.clientHeight;
    const onScroll = () => {
      // While the height changes, the position says nothing about what the person was looking at.
      if (node.clientHeight === height) atEnd = nearBottom(node);
    };
    const observer = new ResizeObserver(() => {
      height = node.clientHeight;
      if (atEnd) node.scrollTop = node.scrollHeight;
    });
    node.addEventListener('scroll', onScroll);
    observer.observe(node);
    return () => {
      node.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }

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
    void notifications.clear(id).catch(() => {});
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

  function seenBy(message: Message): string {
    const readers = others.filter((member) => member.lastReadSeq >= message.seq);
    if (readers.length === 0) return '';
    if (!isGroup || readers.length === others.length) return '· Seen';
    return `· Seen by ${readers.map((member) => member.name).join(', ')}`;
  }

  const canSave = (message: Message) => (photo: MessagePhoto) =>
    message.canSave && message.senderId !== chat.me.id && photo.ownerId === message.senderId;

  /** Says whose photo it is when the sender shared one that is not theirs. */
  function ownerNote(message: Message): string {
    const photo = message.photos.find(({ ownerId }) => ownerId !== message.senderId);
    if (!photo) return '';
    const name = others.find(({ id }) => id === photo.ownerId)?.name ?? 'Someone';
    const whose = photo.ownerId === chat.me.id ? 'your' : `${name}’s`;
    const all = message.photos.every(({ ownerId }) => ownerId !== message.senderId);
    if (!all) return `Includes ${whose} photos`;
    const text = `${whose} ${message.photoCount > 1 ? 'photos' : 'photo'}`;
    return text[0]!.toUpperCase() + text.slice(1);
  }

  async function savableIds(message: Message): Promise<string[]> {
    const ids: string[] = [];
    let after: number | undefined;
    do {
      const page = await api.messagePhotos(message.id, after);
      ids.push(...page.photos.filter(canSave(message)).map((photo) => photo.id));
      after = page.next ?? undefined;
    } while (after !== undefined);
    return ids;
  }

  async function send() {
    const body = draft.trim();
    if (sending || (!body && attached.length === 0)) return;
    sending = true;
    error = '';
    try {
      const assetIds = attached.map((photo) => photo.id);
      merge([await api.send(id, { clientId, body, assetIds, allowSave })]);
      clientId = newId();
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
    if (!confirm(`Unsend ${what} for everyone?`)) return;
    try {
      await api.unsend(message.id);
      merge([
        {
          ...message,
          body: '',
          photos: [],
          photoCount: 0,
          canSave: false,
          saveCount: 0,
          unsent: true,
        },
      ]);
    } catch (cause) {
      error = errorText(cause);
    }
  }

  async function toggleMuted() {
    try {
      await api.mute(id, !conversation?.muted);
      await chat.refresh();
    } catch (cause) {
      error = errorText(cause);
    }
  }

  async function clearWaiting() {
    const what = waiting.length === 1 ? 'this photo' : `these ${waiting.length} photos`;
    if (!confirm(`Take ${what} off the list? Nothing is deleted from Immich.`)) return;
    try {
      await api.clearOutbox(waiting.map((photo) => photo.id));
      await chat.refreshOutbox();
    } catch (cause) {
      error = errorText(cause);
    }
  }

  onMount(() => {
    // Remembered on this device, so the choice is made once.
    allowSave = localStorage.getItem(ALLOW_SAVE) !== 'no';
    void loadNewest();
    return chat.onEvent((event) => {
      if (event.type === 'message' && event.conversationId === id) void loadNewest();
    });
  });
</script>

<svelte:document onvisibilitychange={markRead} />

<section aria-label="Chat with {title}">
  <header>
    <a class="icon-button back" href="/" aria-label="Back to chats" onclick={back}>
      <Icon name="back" />
    </a>
    {#if isGroup}
      <Avatar group name={title} size={36} />
      <h1>{title}</h1>
      <button class="button quiet people" onclick={() => (showGroup = true)}>
        {conversation?.members.length}
        {conversation?.members.length === 1 ? 'person' : 'people'}
      </button>
    {:else if others[0]}
      <Avatar immichUserId={others[0].immichUserId} name={others[0].name} size={36} />
      <h1>{title}</h1>
    {/if}
    {#if conversation}
      <button
        class={['icon-button', { mute: !isGroup }]}
        aria-label="Mute this chat"
        aria-pressed={conversation.muted}
        onclick={toggleMuted}
      >
        <Icon name={conversation.muted ? 'bell-off' : 'bell'} />
      </button>
    {/if}
  </header>

  <div class="messages" bind:this={list} {@attach stayAtEnd}>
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
      {#if message.notice}
        <p class="day muted">{noticeText(message, chat.me.id)}</p>
      {:else}
        <article class={{ mine }}>
          {#if isGroup && !mine}
            <span class="sender muted">{message.senderName}</span>
          {/if}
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
              {#if ownerNote(message)}<small class="muted">{ownerNote(message)}</small>{/if}
              {#if message.body}<p class="bubble">{message.body}</p>{/if}
            {/if}
            <small class="muted">
              {timeOfDay(message.createdAt)}
              {#if message.id === lastMine?.id}{seenBy(message)}{/if}
            </small>
          </div>
          {#if !mine && message.canSave}
            <button class="icon-button" aria-label="Save" onclick={() => (saving = message)}>
              <Icon name="save" size={18} />
            </button>
          {/if}
          {#if mine && !message.unsent}
            <button class="icon-button unsend" aria-label="Unsend" onclick={() => unsend(message)}>
              <Icon name="trash" size={18} />
            </button>
          {/if}
        </article>
      {/if}
    {/each}
  </div>

  {#if !chat.online}<p class="muted notice offline" role="status">Reconnecting…</p>{/if}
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
    {#if attached.some((photo) => photo.own)}
      <label class="allow">
        <input
          type="checkbox"
          bind:checked={allowSave}
          onchange={() => localStorage.setItem(ALLOW_SAVE, allowSave ? 'yes' : 'no')}
        />
        <span>
          Recipients can save the originals
          <small class="muted">These include location and camera details</small>
        </span>
      </label>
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
          // On-screen keyboards have no Shift+Enter, so there Enter starts a new line.
          if (isTouch()) return;
          event.preventDefault();
          void send();
        }}></textarea>
      <button
        class="icon-button"
        aria-label={sending ? 'Sending' : 'Send'}
        onmousedown={(event) => event.preventDefault()}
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
    other={isGroup ? null : others[0]}
    onpick={(photos) => (attached = photos)}
    onclose={() => (picking = false)}
  />
{/if}
{#if viewing && viewing.message.photoCount > viewing.message.photos.length}
  <Gallery
    messageId={viewing.message.id}
    count={viewing.message.photoCount}
    saveCount={viewing.message.senderId === chat.me.id ? 0 : viewing.message.saveCount}
    canSave={canSave(viewing.message)}
    onsave={() => (saving = viewing!.message)}
    onclose={() => (viewing = null)}
  />
{:else if viewing}
  <Lightbox
    photos={viewing.message.photos}
    start={viewing.index}
    canSave={canSave(viewing.message)}
    onclose={() => (viewing = null)}
  />
{/if}

{#if saving}
  <SaveDialog
    load={() => savableIds(saving!)}
    count={saving.saveCount}
    onclose={() => (saving = null)}
  />
{/if}
{#if showGroup && conversation}
  <GroupInfo {conversation} onclose={() => (showGroup = false)} />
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
  h1 {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 1.05rem;
  }
  /* Wider screens say this below the chat list. */
  .back,
  .offline {
    display: none;
  }
  .messages {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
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
    flex-wrap: wrap;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .sender {
    flex-basis: 100%;
    padding-inline-start: 14px;
    font-size: 0.8rem;
    font-weight: 600;
  }
  .people,
  .mute {
    margin-inline-start: auto;
    flex: none;
    font-size: 0.9rem;
  }
  .allow {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 6px 10px;
    font-size: 0.92rem;
  }
  .allow small {
    display: block;
    padding: 0;
  }
  .allow input {
    width: 18px;
    height: 18px;
    accent-color: var(--mine);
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
    padding: 8px 12px max(12px, var(--safe-bottom));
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
    .offline {
      display: block;
    }
    header {
      padding-inline-start: 4px;
    }
  }
</style>
