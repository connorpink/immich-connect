<!--
@component
One open chat: its messages, and the box for writing and adding photos. Created anew for every
chat, so nothing carries over from one to the next.
-->
<script lang="ts">
  import { getContext, onMount, tick, type ComponentProps } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { AlreadySentError, api, errorText } from '#lib/api.ts';
  import type { Chat } from '#lib/chat.svelte.ts';
  import Avatar from '#lib/components/Avatar.svelte';
  import EmojiPicker from '#lib/components/EmojiPicker.svelte';
  import Gallery from '#lib/components/Gallery.svelte';
  import GroupInfo from '#lib/components/GroupInfo.svelte';
  import Icon from '#lib/components/Icon.svelte';
  import Lightbox from '#lib/components/Lightbox.svelte';
  import Menu from '#lib/components/Menu.svelte';
  import MessageMenu from '#lib/components/MessageMenu.svelte';
  import MessagePhotos from '#lib/components/MessagePhotos.svelte';
  import MessageText from '#lib/components/MessageText.svelte';
  import PhotoPicker from '#lib/components/PhotoPicker.svelte';
  import QuoteText from '#lib/components/QuoteText.svelte';
  import SaveDialog from '#lib/components/SaveDialog.svelte';
  import SearchDialog from '#lib/components/SearchDialog.svelte';
  import {
    MAX_MESSAGE_LENGTH,
    MAX_MESSAGE_PAGE,
    MAX_PHOTOS_PER_MESSAGE,
    MAX_QUOTE_LENGTH,
    type LibraryPhoto,
    type Message,
    type MessagePhoto,
    type Quote,
    type SendMessageRequest,
    type SharedPhoto,
  } from '#lib/contracts.ts';
  import { nextTry } from '#lib/drafts.svelte.ts';
  import { notifications } from '#lib/notifications.svelte.ts';
  import { keepable, keepPhoto } from '#lib/keep.ts';
  import { messageGestures } from '#lib/message-gestures.ts';
  import { newId } from '#lib/new-id.ts';
  import { dayLabel, noticeText, timeOfDay } from '#lib/format.ts';
  import { isSendable } from '#lib/sendable.ts';
  import { isTouch, scrollToEndOf } from '#lib/viewport.ts';

  let { id }: { id: string } = $props();
  const chat = getContext<Chat>('chat');

  const ATTACHED_SHOWN = 6;
  const ALLOW_SAVE = 'connect.allowSave';
  let messages = $state<Message[]>([]);
  let hasMore = $state(false);
  let loaded = $state(false);
  /** Loaded, and scrolled to the end. */
  let settled = $state(false);
  let error = $state('');
  const draft = $derived(chat.drafts.get(id));
  let attached = $state<LibraryPhoto[]>([]);
  let picking = $state(false);
  let sending = $state(false);
  let showGroup = $state(false);
  let searching = $state(false);
  let showPhotos = $state(false);
  let options = $state.raw<DOMRect | null>(null);
  let saving = $state.raw<Message | null>(null);
  /** The message to choose an emoji for. */
  let reactingTo = $state.raw<Message | null>(null);
  let allowSave = $state(true);
  /** `quoted`: opened from a reply, so the message itself may be far away. */
  let viewing = $state.raw<{ message: Message; index: number; quoted?: true } | null>(null);
  let menu = $state.raw<{ id: string; near: DOMRect } | null>(null);
  let answering = $state.raw<{ message: Message; photo?: MessagePhoto } | null>(null);
  let editing = $state.raw<{ id: string; text: string } | null>(null);
  /** The first message that had not been seen when this chat was opened or came back into view. */
  let firstNew = $state<string | null>(null);
  /** What arrives before the chat is on the screen counts as not seen. */
  let away = true;
  let atEnd = $state(true);
  /** The newest message that was in view at the end of the chat. */
  let reached = $state(0);
  /** Briefly marked after jumping to it from a reply. */
  let found = $state<string | null>(null);
  let list: HTMLDivElement;
  let composer: HTMLTextAreaElement;
  /** Photos are not kept when the chat is closed, so a try from before cannot be compared fully. */
  let triedHere = false;
  let markedSeq = 0;
  /** Everything up to here is loaded. A message of my own can be newer, with a gap before it. */
  let completeSeq = 0;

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
  const inMenu = $derived(messages.find(({ id, unsent }) => id === menu?.id && !unsent));
  /** Null again when the message was unsent elsewhere. */
  const edit = $derived(
    editing && messages.some(({ id, unsent }) => id === editing!.id && !unsent) ? editing : null,
  );
  const editHasPhotos = $derived(
    messages.some(({ id, photoCount }) => id === edit?.id && photoCount > 0),
  );
  /** Messages from others further down. */
  const below = $derived(
    atEnd
      ? 0
      : messages.filter((m) => m.seq > reached && m.senderId !== chat.me.id && !m.notice).length,
  );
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
    let height = node.clientHeight;
    const onScroll = () => {
      // While the height changes, the position says nothing about what the person was looking at.
      if (node.clientHeight === height) checkEnd(node);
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

  function checkEnd(node: HTMLElement = list) {
    atEnd = nearBottom(node);
    if (atEnd) reached = messages.at(-1)?.seq ?? 0;
  }

  async function scrollToEnd() {
    await tick();
    list.scrollTop = list.scrollHeight;
  }

  /** To the end, or to where the new messages start if they do not all fit. */
  async function showNewest() {
    await scrollToEnd();
    const line = list.querySelector('.new');
    if (line && line.getBoundingClientRect().top < list.getBoundingClientRect().top)
      line.scrollIntoView({ block: 'start' });
  }

  function merge(incoming: Message[]) {
    const bySeq = new Map([...messages, ...incoming].map((message) => [message.seq, message]));
    messages = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
    updateQuotes(incoming);
  }

  /** Replies carry a part of what they answer. When that is changed or unsent, so are they. */
  function updateQuotes(changed: Message[]) {
    const now = new Map(changed.map((message) => [message.id, message]));
    for (const { replyTo } of messages) {
      const original = replyTo && now.get(replyTo.id);
      if (!original) continue;
      if (original.unsent)
        Object.assign(replyTo, { body: '', photo: null, photoIndex: null, unsent: true });
      else replyTo.body = [...original.body].slice(0, MAX_QUOTE_LENGTH).join('');
    }
    const answered = answering && now.get(answering.message.id);
    if (answered) answering = answered.unsent ? null : { ...answering, message: answered };
  }

  /** How far this person had read before opening the chat now. */
  async function readSoFar(): Promise<number> {
    if (!conversation) await chat.refresh();
    return conversation?.members.find(({ id }) => id === chat.me.id)?.lastReadSeq ?? 0;
  }

  /** Everything since `seq`, so that no gap is left after a long time away. At least one page. */
  async function loadSince(seq: number) {
    let page = await api.messages(id);
    const found = page.messages;
    while (page.hasMore && page.messages[0] && page.messages[0].seq > seq) {
      page = await api.messages(id, page.messages[0].seq, MAX_MESSAGE_PAGE);
      found.unshift(...page.messages);
    }
    return { messages: found, hasMore: page.hasMore };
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
      const known = loaded ? completeSeq : await readSoFar();
      const result = await loadSince(known);
      // Two of these can run at once, and the second one must not scroll again.
      const before = new Set(messages.map((message) => message.id));
      const arrived = result.messages.some((message) => !before.has(message.id));
      const follow = !loaded || (arrived && nearBottom());
      const marked = firstNew;
      if (!loaded) {
        hasMore = result.hasMore;
        reached = known;
      }
      merge(result.messages);
      settleTry();
      completeSeq = Math.max(completeSeq, result.messages.at(-1)?.seq ?? 0);
      if (away)
        firstNew ??=
          result.messages.find(
            (m) => m.seq > known && m.senderId !== chat.me.id && !m.notice && !m.unsent,
          )?.id ?? null;
      if (document.visibilityState === 'visible') away = false;
      loaded = true;
      error = '';
      // The line stays while the chat is open, but only leads the way once.
      if (follow) await (firstNew === marked ? scrollToEnd() : showNewest());
      checkEnd();
      settled = true;
      markRead();
    } catch (cause) {
      error = errorText(cause);
    }
  }

  /** After someone reacted to a message or unsent it. */
  async function update(messageId: string) {
    const loaded = messages.some(({ id }) => id === messageId);
    const quoted =
      answering?.message.id === messageId ||
      messages.some(({ replyTo }) => replyTo?.id === messageId);
    if (!loaded && !quoted) return;
    try {
      const changed = await api.message(messageId);
      // An older message must not appear on its own, far from those around it.
      await keepEnd(() => (loaded ? merge([changed]) : updateQuotes([changed])));
    } catch (cause) {
      error = errorText(cause);
    }
  }

  /** Reactions make a message taller, which would push the newest one out of view. */
  async function keepEnd(change: () => void) {
    const follow = nearBottom();
    change();
    if (follow) await scrollToEnd();
  }

  async function loadOlder(limit?: number) {
    const height = list.scrollHeight;
    try {
      const result = await api.messages(id, messages[0]?.seq, limit);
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

  /** What the button for keeping photos says. Undefined when there is nothing to keep. */
  function keepLabel(message: Message): string | undefined {
    const { copies, own } = keepable(message, chat.me.id);
    if (copies) return 'Save to my Immich';
    return own ? 'Add to album' : undefined;
  }

  async function setReaction(message: Message, emoji: string | null) {
    try {
      const changed = await api.react(message.id, emoji);
      await keepEnd(() => merge([changed]));
      error = '';
    } catch (cause) {
      error = errorText(cause);
    }
  }

  /** The same emoji of several people counts together. */
  function reactionCounts({ reactions }: Message) {
    const names: Record<string, string[]> = {};
    for (const { userId, name, emoji } of reactions)
      (names[emoji] ??= []).push(userId === chat.me.id ? 'You' : name);
    return Object.entries(names);
  }

  function answer(message: Message, photo?: MessagePhoto) {
    editing = null;
    answering = { message, photo };
    composer.focus();
  }

  /** From an open photo, whose message may not be loaded here. */
  async function answerPhoto(messageId: string, photo: MessagePhoto) {
    viewing = null;
    showPhotos = false;
    try {
      const message = messages.find(({ id }) => id === messageId) ?? (await api.message(messageId));
      // The box can be written in only after the viewer is gone.
      await tick();
      answer(message, photo);
    } catch (cause) {
      error = errorText(cause);
    }
  }

  function startEditing(message: Message) {
    answering = null;
    editing = { id: message.id, text: message.body };
    composer.focus();
  }

  async function saveEdit() {
    if (!edit || sending || (!edit.text.trim() && !editHasPhotos)) return;
    sending = true;
    error = '';
    try {
      const { id, text } = edit;
      const changed = await api.edit(id, text.trim());
      await keepEnd(() => merge([changed]));
      // Unless it was changed again in the meantime.
      if (editing?.id === id && editing.text === text) editing = null;
    } catch (cause) {
      error = errorText(cause);
    } finally {
      sending = false;
    }
  }

  async function copyText(message: Message) {
    try {
      await navigator.clipboard.writeText(message.body);
    } catch {
      error = 'The text could not be copied';
    }
  }

  function openMenu(message: Message, near: Element) {
    if (!message.unsent && !message.notice)
      menu = { id: message.id, near: near.getBoundingClientRect() };
  }

  const actionsFor = (message: Message): ComponentProps<typeof MessageMenu>['actions'] => {
    const label = keepLabel(message);
    const copies = keepable(message, chat.me.id).copies > 0;
    return [
      { label: 'Reply', icon: 'reply', run: () => answer(message) },
      ...(label
        ? [{ label, icon: copies ? 'save' : 'album', run: () => (saving = message) } as const]
        : []),
      ...(message.body
        ? [{ label: 'Copy text', icon: 'copy', run: () => copyText(message) } as const]
        : []),
      ...(message.senderId === chat.me.id
        ? ([
            { label: 'Edit', icon: 'edit', run: () => startEditing(message) },
            { label: 'Unsend', icon: 'trash', danger: true, run: () => unsend(message) },
          ] as const)
        : []),
    ];
  };

  /** Shows a message from a reply, a search or the photos, loading older ones if needed. */
  async function jumpTo(target: { id: string }) {
    error = '';
    while (!messages.some(({ id }) => id === target.id) && hasMore && !error)
      await loadOlder(MAX_MESSAGE_PAGE);
    await tick();
    const node = document.getElementById(`message-${target.id}`);
    if (!node) return;
    node.scrollIntoView({ block: 'center' });
    found = null;
    await tick();
    found = target.id;
  }

  /** A reply to one photo opens that photo. Other replies go to their message. */
  async function openQuoted(quote: Quote) {
    if (quote.photoIndex === null || quote.unsent) return jumpTo(quote);
    try {
      const message = messages.find(({ id }) => id === quote.id) ?? (await api.message(quote.id));
      viewing = { message, index: quote.photoIndex, quoted: true };
      error = '';
    } catch (cause) {
      error = errorText(cause);
    }
  }

  // Picked in the search of all chats. Waits until this chat has scrolled to its end by itself.
  $effect(() => {
    if (!settled || chat.target?.conversationId !== id) return;
    const { target } = chat;
    chat.target = null;
    void jumpTo(target);
  });

  function showQuoted() {
    const { id } = viewing!.message;
    viewing = null;
    void jumpTo({ id });
  }

  /** Such as "December 2026". */
  const month = ({ sentAt }: SharedPhoto) =>
    new Date(sentAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const chatActions: ComponentProps<typeof Menu>['actions'] = $derived([
    { label: 'Search', icon: 'search', run: () => (searching = true) },
    { label: 'Photos and videos', icon: 'photo', run: () => (showPhotos = true) },
    conversation?.muted
      ? { label: 'Unmute', icon: 'bell', run: toggleMuted }
      : { label: 'Mute', icon: 'bell-off', run: toggleMuted },
  ]);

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

  async function keepablePhotos(message: Message) {
    const found: { id: string; own: boolean }[] = [];
    let after: number | undefined;
    do {
      const page = await api.messagePhotos(message.id, after);
      for (const photo of page.photos) {
        const keep = keepPhoto(message, photo, chat.me.id);
        if (keep) found.push({ id: photo.id, own: keep === 'own' });
      }
      after = page.next ?? undefined;
    } while (after !== undefined);
    return found;
  }

  async function send() {
    if (edit) return saveEdit();
    const body = draft.trim();
    if (sending || (!body && attached.length === 0)) return;
    sending = true;
    error = '';
    const text = draft;
    const answered = answering;
    const request = contentNow();
    const attempt = nextTry(chat.drafts.getTry(id), body, JSON.stringify(request), newId);
    // Stored first, so that even closing the app now cannot lead to a second message.
    chat.drafts.setTry(id, attempt);
    triedHere = true;
    try {
      const sent = await deliver({ clientId: attempt.clientId, ...request });
      merge([sent]);
      chat.drafts.setTry(id, null);
      firstNew = null;
      // What was added while sending belongs to the next message.
      if (answering?.message.id === answered?.message.id && answering?.photo === answered?.photo)
        answering = null;
      if (draft.startsWith(text)) chat.drafts.set(id, draft.slice(text.length).trimStart());
      attached = attached.filter((photo) => !request.assetIds.includes(photo.id));
      if (request.assetIds.length) void chat.refreshOutbox().catch(() => {});
      await tick();
      void scrollToEndOf(list);
    } catch (cause) {
      if (cause instanceof AlreadySentError) {
        // Shows what was sent. Everything stays in the box, and sending it again is a new message.
        merge([cause.answer.sent]);
        chat.drafts.setTry(id, null);
      }
      error = errorText(cause);
    } finally {
      sending = false;
    }
  }

  /** What sending would send now. */
  const contentNow = () => ({
    body: draft.trim(),
    assetIds: attached.map((photo) => photo.id),
    allowSave,
    replyTo: answering?.message.id,
    replyPhoto: answering?.photo?.id,
  });

  /** Sends a message, also when an earlier try arrived without this app knowing. */
  async function deliver(message: SendMessageRequest): Promise<Message> {
    try {
      return await api.send(id, message);
    } catch (cause) {
      if (cause instanceof AlreadySentError && cause.answer.onlyText)
        return api.edit(cause.answer.sent.id, message.body);
      // The answer got lost, but the live connection has shown the message already.
      const arrived = arrivedTry();
      if (arrived) return arrived;
      throw cause;
    }
  }

  /** The message of the last try, if it is here and certainly has the content of that try. */
  function arrivedTry() {
    const attempt = chat.drafts.getTry(id);
    if (!attempt || attempt.mixed) return;
    return messages.find((m) => m.clientId === attempt.clientId && m.senderId === chat.me.id);
  }

  /**
   * Empties the box when a message that seemed to have failed turns out to have arrived. Not if it was
   * changed since: then sending it changes the message.
   */
  function settleTry() {
    const attempt = chat.drafts.getTry(id);
    if (sending || !attempt || !arrivedTry()) return;
    const unchanged = triedHere
      ? attempt.content === JSON.stringify(contentNow())
      : attempt.body === draft.trim() && !attached.length;
    if (!unchanged) return;
    chat.drafts.setTry(id, null);
    chat.drafts.set(id, '');
    attached = [];
    answering = null;
  }

  // Emptying the box gives the message up. What is written next is another one.
  $effect(() => {
    if (chat.drafts.ready && !sending && !draft.trim() && !attached.length)
      chat.drafts.setTry(id, null);
  });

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
          senderPhotoCount: 0,
          replyTo: null,
          reactions: [],
          edited: false,
          unsent: true,
        },
      ]);
    } catch (cause) {
      error = errorText(cause);
    }
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') return void loadNewest();
    away = true;
    firstNew = null;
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
      if (event.type !== 'message' || event.conversationId !== id) return;
      void (event.messageId && loaded ? update(event.messageId) : loadNewest());
    });
  });
</script>

<svelte:document onvisibilitychange={onVisibility} />

<section aria-label="Chat with {title}">
  <header>
    <a class="icon-button back" href={resolve('/(app)')} aria-label="Back to chats" onclick={back}>
      <Icon name="back" />
    </a>
    {#if isGroup}
      <Avatar group name={title} size={36} />
      <h1>{title}</h1>
    {:else if others[0]}
      <Avatar immichUserId={others[0].immichUserId} name={others[0].name} size={36} />
      <h1>{title}</h1>
    {/if}
    {#if conversation}
      {#if conversation.muted}
        <span class="muted silent" role="img" aria-label="Muted">
          <Icon name="bell-off" size={16} />
        </span>
      {/if}
      {#if isGroup}
        <button class="button quiet people" onclick={() => (showGroup = true)}>
          {conversation.members.length}
          {conversation.members.length === 1 ? 'person' : 'people'}
        </button>
      {/if}
      <button
        class="icon-button more"
        aria-label="Chat options"
        aria-haspopup="dialog"
        onclick={(event) => (options = event.currentTarget.getBoundingClientRect())}
      >
        <Icon name="more" />
      </button>
    {/if}
  </header>

  <div class="messages" bind:this={list} {@attach stayAtEnd}>
    {#if hasMore}<button class="button quiet older" onclick={() => loadOlder()}>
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
      {#if message.id === firstNew}<p class="new">New messages</p>{/if}
      {#if message.notice}
        <p class="day muted">{noticeText(message, chat.me.id)}</p>
      {:else}
        <article
          id="message-{message.id}"
          class={{ mine, found: found === message.id }}
          onanimationend={() => (found = null)}
          {@attach message.unsent
            ? undefined
            : messageGestures({
                onhold: () => openMenu(message, document.getElementById(`message-${message.id}`)!),
                onreply: () => answer(message),
              })}
        >
          <span class="pull"><Icon name="reply" size={18} /></span>
          {#if isGroup && !mine}
            <span class="sender muted">{message.senderName}</span>
          {/if}
          <div class="bubbles">
            {#if message.unsent}
              <p class="bubble unsent">Message unsent</p>
            {:else}
              {#if message.replyTo}
                {const quote = $derived(message.replyTo)}
                <button
                  class="quoted"
                  title={quote.photoIndex === null || quote.unsent
                    ? 'Go to this message'
                    : 'Open this photo'}
                  onclick={() => openQuoted(quote)}
                >
                  <QuoteText {quote} me={chat.me.id} />
                </button>
              {/if}
              {#if message.photos.length}
                <MessagePhotos
                  photos={message.photos}
                  count={message.photoCount}
                  onopen={(index) => (viewing = { message, index })}
                />
              {/if}
              {#if ownerNote(message)}<small class="muted">{ownerNote(message)}</small>{/if}
              {#if message.body}<p class="bubble"><MessageText text={message.body} /></p>{/if}
              {#if message.reactions.length}
                <div class="reactions">
                  {#each reactionCounts(message) as [emoji, names] (emoji)}
                    <button
                      class={{ chosen: names.includes('You') }}
                      aria-label="{emoji} {names.join(', ')}"
                      title={names.join(', ')}
                      onclick={(event) => openMenu(message, event.currentTarget)}
                    >
                      {emoji}{#if names.length > 1}<span>{names.length}</span>{/if}
                    </button>
                  {/each}
                </div>
              {/if}
            {/if}
            <small class="muted">
              {timeOfDay(message.createdAt)}{message.edited ? ' · Edited' : ''}
              {#if message.id === lastMine?.id}{seenBy(message)}{/if}
            </small>
          </div>
          {#if !message.unsent}
            <button
              class="icon-button options"
              aria-label="Message options"
              aria-haspopup="dialog"
              onclick={(event) => openMenu(message, event.currentTarget)}
            >
              <Icon name="more" size={18} />
            </button>
          {/if}
        </article>
      {/if}
    {/each}
  </div>

  {#if !atEnd && loaded}
    <div class="latest">
      <button
        class="icon-button"
        aria-label={below ? `Go to the latest message, ${below} new` : 'Go to the latest message'}
        onclick={() => scrollToEndOf(list)}
      >
        <Icon name="down" />
        {#if below}<span class="count">{below > 99 ? '99+' : below}</span>{/if}
      </button>
    </div>
  {/if}
  {#if !chat.online}<p class="muted notice offline" role="status">Reconnecting…</p>{/if}
  {#if error}<p class="error notice" role="alert">{error}</p>{/if}
  <form
    onsubmit={(event) => {
      event.preventDefault();
      void send();
    }}
  >
    {#if waiting.length && room > 0 && !edit}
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
    {#if attached.length && !edit}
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
    {#if attached.some((photo) => photo.own) && !edit}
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
    {#if edit}
      <div class="answering" role="group" aria-label="Editing">
        <span class="muted">Editing your message</span>
        <button
          type="button"
          class="icon-button"
          aria-label="Cancel editing"
          onclick={() => (editing = null)}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
    {:else if answering}
      {const { id, seq, senderId, senderName, body, photos } = $derived(answering.message)}
      {const { photo } = $derived(answering)}
      <div class="answering" role="group" aria-label="Replying to">
        <QuoteText
          quote={{
            ...{ id, seq, senderId, senderName, body, unsent: false },
            photo: photo ?? photos[0] ?? null,
            // Only whether there is one matters here.
            photoIndex: photo ? 0 : null,
          }}
          me={chat.me.id}
        />
        <button
          type="button"
          class="icon-button"
          aria-label="Cancel reply"
          onclick={() => (answering = null)}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
    {/if}
    <div class="compose">
      {#if !edit}
        <button
          type="button"
          class="icon-button"
          aria-label="Add photos"
          onclick={() => (picking = true)}
        >
          <Icon name="photo" />
        </button>
      {/if}
      <textarea
        rows="1"
        aria-label="Message"
        placeholder="Message"
        maxlength={MAX_MESSAGE_LENGTH}
        bind:value={
          () => (edit ? edit.text : draft),
          (text) => (edit ? (editing = { id: edit.id, text }) : chat.drafts.set(id, text))
        }
        bind:this={composer}
        onkeydown={(event) => {
          if (event.key === 'Escape') answering = editing = null;
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
          // On-screen keyboards have no Shift+Enter, so there Enter starts a new line.
          if (isTouch()) return;
          event.preventDefault();
          void send();
        }}></textarea>
      <button
        class="icon-button"
        aria-label={edit ? 'Save change' : sending ? 'Sending' : 'Send'}
        onmousedown={(event) => event.preventDefault()}
        disabled={sending ||
          (edit ? !edit.text.trim() && !editHasPhotos : !draft.trim() && !attached.length)}
      >
        <Icon name={edit ? 'check' : 'send'} />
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
    title="{viewing.message.photoCount} items"
    total={viewing.message.photoCount}
    load={(after?: number) => api.messagePhotos(viewing!.message.id, after)}
    keepLabel={keepLabel(viewing.message)}
    keep={(photo) => keepPhoto(viewing!.message, photo, chat.me.id)}
    onsave={() => (saving = viewing!.message)}
    start={viewing.quoted && viewing.index}
    onreply={(photo) => answerPhoto(viewing!.message.id, photo)}
    onshow={viewing.quoted && showQuoted}
    onclose={() => (viewing = null)}
  />
{:else if viewing}
  <Lightbox
    photos={viewing.message.photos}
    start={viewing.index}
    onreply={(photo) => answerPhoto(viewing!.message.id, photo)}
    onshow={viewing.quoted && showQuoted}
    keep={(photo) => keepPhoto(viewing!.message, photo, chat.me.id)}
    onclose={() => (viewing = null)}
  />
{/if}

{#if options}
  <Menu
    label="Chat options"
    near={options}
    actions={chatActions}
    onclose={() => (options = null)}
  />
{/if}
{#if searching && conversation}
  <SearchDialog
    within={conversation}
    onpick={(message) => {
      searching = false;
      void jumpTo(message);
    }}
    onclose={() => (searching = false)}
  />
{/if}
{#if showPhotos}
  <Gallery
    title="Photos and videos"
    load={(after?: string) => api.sharedPhotos(id, after)}
    group={month}
    keep={(photo) => keepPhoto(photo, photo, chat.me.id)}
    onshow={(photo) => {
      showPhotos = false;
      void jumpTo({ id: photo.messageId });
    }}
    onreply={(photo) => answerPhoto(photo.messageId, photo)}
    onclose={() => (showPhotos = false)}
  />
{/if}
{#if saving}
  <SaveDialog
    load={() => keepablePhotos(saving!)}
    {...keepable(saving, chat.me.id)}
    onclose={() => (saving = null)}
  />
{/if}
{#if menu && inMenu}
  {const message = $derived(inMenu)}
  <MessageMenu
    {message}
    me={chat.me.id}
    near={menu.near}
    actions={actionsFor(message)}
    onreact={(emoji) => setReaction(message, emoji)}
    onmore={() => (reactingTo = message)}
    onclose={() => (menu = null)}
  />
{/if}
{#if reactingTo}
  {const message = $derived(reactingTo)}
  <EmojiPicker
    onpick={(emoji) => {
      void setReaction(message, emoji);
      reactingTo = null;
    }}
    onclose={() => (reactingTo = null)}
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
    overflow: hidden auto;
    overscroll-behavior: contain;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .new {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--accent);
  }
  .new::before,
  .new::after {
    content: '';
    flex: 1;
    border-top: 1px solid var(--accent);
  }
  /* Takes no space, so it can come and go without moving the messages. */
  .latest {
    position: relative;
    height: 0;
  }
  .latest button {
    position: absolute;
    right: 14px;
    bottom: 10px;
    border: 1px solid var(--line);
    border-radius: 50%;
    color: var(--accent);
    background: var(--raised);
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.18);
  }
  .count {
    position: absolute;
    top: -8px;
    right: -4px;
    min-width: 22px;
    padding: 0 6px;
    border-radius: 11px;
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 22px;
    color: #fff;
    background: var(--mine);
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
    position: relative;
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
  .people {
    flex: none;
    font-size: 0.9rem;
  }
  h1 {
    flex: 1;
  }
  .silent {
    flex: none;
    display: grid;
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
  .quoted {
    max-width: 100%;
  }
  .quoted,
  .answering {
    display: grid;
  }
  .answering {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px;
    padding: 0 0 8px 4px;
  }
  .reactions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .mine .reactions {
    justify-content: flex-end;
  }
  .reactions button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: 15px;
    background: var(--raised);
    font-size: 0.95rem;
  }
  .reactions .chosen {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .reactions span {
    font-size: 0.8rem;
    color: var(--muted);
  }
  .found .bubbles {
    animation: found 1.4s ease-out;
    border-radius: 18px;
  }
  @keyframes found {
    0%,
    40% {
      box-shadow: 0 0 0 4px var(--accent);
    }
  }
  /* Appears from the left while a message is pulled to the right. */
  .pull {
    position: absolute;
    left: -56px;
    display: grid;
    padding: 7px;
    border-radius: 50%;
    color: var(--muted);
    background: var(--panel);
  }
  article:global([data-reply]) .pull {
    color: #fff;
    background: var(--mine);
  }
  @media (hover: hover) {
    .options {
      opacity: 0;
    }
    article:hover .options,
    .options:focus-visible {
      opacity: 1;
    }
  }
  @media (hover: none) {
    article {
      /* Sideways is for answering. Holding opens the options, not the phone's own menu. */
      touch-action: pan-y;
      -webkit-touch-callout: none;
      -webkit-user-select: none;
      user-select: none;
    }
    article :global(button) {
      touch-action: pan-y;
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
