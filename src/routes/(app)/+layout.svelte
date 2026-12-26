<!--
@component
The frame of all signed-in pages: the chat list and the live connection.
-->
<script lang="ts">
  import { setContext, untrack } from 'svelte';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { api, errorText } from '#lib/api.ts';
  import { Chat } from '#lib/chat.svelte.ts';
  import Devices from '#lib/components/Devices.svelte';
  import Avatar from '#lib/components/Avatar.svelte';
  import Icon from '#lib/components/Icon.svelte';
  import InstallHint from '#lib/components/InstallHint.svelte';
  import NotificationHint from '#lib/components/NotificationHint.svelte';
  import PeoplePicker from '#lib/components/PeoplePicker.svelte';
  import SearchDialog from '#lib/components/SearchDialog.svelte';
  import type { Conversation, Message } from '#lib/contracts.ts';
  import { dayLabel, noticeText, timeOfDay } from '#lib/format.ts';
  import { notifications } from '#lib/notifications.svelte.ts';
  import { followKeyboard, holdPageStill } from '#lib/viewport.ts';

  let { data, children } = $props();
  const chat = new Chat(untrack(() => data.me));
  setContext('chat', chat);
  let picking = $state(false);
  let searching = $state(false);
  let showDevices = $state(false);
  const unread = $derived(chat.conversations.reduce((sum, c) => sum + c.unreadCount, 0));

  $effect(() => chat.connect());
  $effect(() => followKeyboard());
  $effect(() => holdPageStill());

  let notificationError = $state('');
  /** Runs a change to the notifications and shows what went wrong. */
  async function change(action: Promise<unknown>) {
    notificationError = '';
    try {
      await action;
    } catch (cause) {
      notificationError = errorText(cause);
    }
  }
  $effect(() => {
    void change(untrack(() => notifications.start()));
  });
  const toNotify = $derived(
    chat.conversations.reduce((sum, c) => sum + (c.muted ? 0 : c.unreadCount), 0),
  );
  $effect(() => {
    if (chat.loaded) notifications.showCount(toNotify);
  });
  // A tapped notification, passed on by the service worker.
  $effect(() => {
    const workers = navigator.serviceWorker;
    if (!workers) return;
    const open = ({ data }: MessageEvent) => {
      if (typeof data?.open === 'string' && data.open.startsWith('/c/')) void goto(data.open);
    };
    workers.addEventListener('message', open);
    return () => workers.removeEventListener('message', open);
  });

  // The open chat is gone: this person left the group or was removed from it.
  $effect(() => {
    const open = page.params.id;
    if (chat.loaded && open && !chat.conversations.some(({ id }) => id === open)) void goto('/');
  });

  function summary({ kind, lastMessage }: Conversation): string {
    if (!lastMessage) return 'Say hello';
    if (lastMessage.notice) return noticeText(lastMessage, chat.me.id);
    const others = kind === 'group' ? `${lastMessage.senderName}: ` : '';
    const you = lastMessage.senderId === chat.me.id ? 'You: ' : others;
    if (lastMessage.unsent) return `${you}Message unsent`;
    if (lastMessage.body) return you + lastMessage.body;
    const count = lastMessage.photoCount;
    if (count > 1) return `${you}${count} photos`;
    return `${you}${lastMessage.photos[0]?.kind === 'video' ? 'Video' : 'Photo'}`;
  }

  /** Unsent text, except in the chat that is open and shows it already. */
  const draftOf = ({ id }: Conversation) =>
    page.params.id === id ? '' : chat.drafts.get(id).trim();

  async function openResult({ id, conversationId }: Message) {
    searching = false;
    chat.target = { id, conversationId };
    if (page.params.id !== conversationId) await goto(`/c/${conversationId}`);
  }

  function when({ lastMessage }: Conversation): string {
    if (!lastMessage) return '';
    const day = dayLabel(lastMessage.createdAt);
    return day === 'Today' ? timeOfDay(lastMessage.createdAt) : day;
  }

  async function logout() {
    // The server stops sending on its own, so a slow push service must not delay this.
    void notifications.forget().catch(() => {});
    await api.logout().catch(() => {});
    await goto('/login');
  }
</script>

<svelte:head><title>{unread ? `(${unread}) ` : ''}Immich Connect</title></svelte:head>

<div class={['app', { reading: page.params.id }]}>
  <!-- Without an open chat, the list is the main thing on the page: on a phone, the only one. -->
  <section class="list" role={page.params.id ? 'complementary' : 'main'}>
    <header>
      <h1>Chats</h1>
      <button
        class="icon-button search"
        aria-label="Search all chats"
        onclick={() => (searching = true)}
      >
        <Icon name="search" />
      </button>
      <button class="icon-button" aria-label="New chat" onclick={() => (picking = true)}>
        <Icon name="plus" />
      </button>
    </header>
    {#if chat.outbox?.photos.length && !page.params.id}
      <p class="waiting">
        {chat.outbox.photos.length}{chat.outbox.hasMore ? '+' : ''}
        {chat.outbox.photos.length === 1 ? 'photo' : 'photos'} waiting from Immich. Open a chat to send
        {chat.outbox.photos.length === 1 ? 'it' : 'them'}.
      </p>
    {/if}
    <nav aria-label="Chats">
      {#each chat.conversations as conversation (conversation.id)}
        {const other = $derived(chat.others(conversation)[0])}
        <a
          href="/c/{conversation.id}"
          aria-current={page.params.id === conversation.id ? 'page' : undefined}
        >
          {#if conversation.kind === 'group' || !other}
            <Avatar group name={chat.title(conversation)} />
          {:else}
            <Avatar immichUserId={other.immichUserId} name={other.name} />
          {/if}
          <span class="text">
            <span class="row">
              <strong>{chat.title(conversation)}</strong>
              <small class="muted">{when(conversation)}</small>
            </span>
            <span class="row">
              <span class={['preview', { unread: conversation.unreadCount }]}>
                {#if draftOf(conversation)}
                  <span class="draft">Draft:</span> {draftOf(conversation)}
                {:else}
                  {summary(conversation)}
                {/if}
              </span>
              {#if conversation.muted}
                <span class="muted" role="img" aria-label="Muted">
                  <Icon name="bell-off" size={16} />
                </span>
              {/if}
              {#if conversation.unreadCount}
                <span class="count" aria-label="{conversation.unreadCount} unread">
                  {conversation.unreadCount}
                </span>
              {/if}
            </span>
          </span>
        </a>
      {/each}
      {#if chat.loaded && chat.conversations.length === 0}
        <div class="empty">
          <p class="muted">No chats yet.</p>
          <button class="button" onclick={() => (picking = true)}>Start a chat</button>
        </div>
      {/if}
    </nav>
    <InstallHint />
    <NotificationHint onturnon={() => change(notifications.turnOn())} />
    {#if notificationError}<p class="error note" role="alert">{notificationError}</p>{/if}
    <footer>
      <span>{chat.me.name}</span>
      {#if !chat.online}<span class="muted" role="status">Reconnecting…</span>{/if}
      {#if notifications.state === 'blocked'}
        <small class="muted">Notifications are blocked in this device’s settings</small>
      {:else if notifications.state !== 'unsupported'}
        <button
          class="icon-button bell"
          aria-label="Notifications on this device"
          aria-pressed={notifications.state === 'on'}
          disabled={notifications.busy}
          onclick={() =>
            change(notifications.state === 'on' ? notifications.turnOff() : notifications.turnOn())}
        >
          <Icon name={notifications.state === 'on' ? 'bell' : 'bell-off'} />
        </button>
      {/if}
      <button
        class="icon-button"
        aria-label="Signed-in devices"
        onclick={() => (showDevices = true)}
      >
        <Icon name="devices" />
      </button>
      <button class="icon-button" aria-label="Log out" onclick={logout}>
        <Icon name="logout" />
      </button>
    </footer>
  </section>
  <section class="content" role={page.params.id ? 'main' : undefined}>{@render children()}</section>
</div>

{#if picking}<PeoplePicker onclose={() => (picking = false)} />{/if}
{#if searching}<SearchDialog onpick={openResult} onclose={() => (searching = false)} />{/if}
{#if showDevices}<Devices onclose={() => (showDevices = false)} />{/if}

<style>
  /* Only the lists inside scroll, never the page. */
  :global(html:has(.app)) {
    overflow: hidden;
  }
  .app {
    height: var(--app-height);
    display: grid;
    grid-template-columns: 320px minmax(0, 1fr);
  }
  .list {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--panel);
    border-inline-end: 1px solid var(--line);
  }
  header,
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 10px 10px 18px;
  }
  footer {
    padding-bottom: max(10px, var(--safe-bottom));
    border-top: 1px solid var(--line);
  }
  footer > span:first-child {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  footer small {
    flex: 0 1 auto;
  }
  .bell[aria-pressed='true'] {
    color: var(--accent);
  }
  .note {
    padding: 4px 18px;
    font-size: 0.92rem;
  }
  h1 {
    font-size: 1.3rem;
  }
  .waiting {
    margin: 0 12px 10px;
    padding: 10px 14px;
    border-radius: 12px;
    font-size: 0.92rem;
    background: var(--accent-soft);
  }
  nav {
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 8px;
  }
  nav a {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px;
    border-radius: 12px;
  }
  nav a:hover,
  nav a[aria-current] {
    background: var(--accent-soft);
  }
  .text {
    flex: 1;
    min-width: 0;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    flex: none;
  }
  .preview {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.92rem;
    color: var(--muted);
  }
  .search {
    margin-inline-start: auto;
  }
  .draft {
    color: var(--danger);
  }
  .unread {
    color: var(--text);
    font-weight: 600;
  }
  .count {
    flex: none;
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    display: grid;
    place-items: center;
    border-radius: 11px;
    font-size: 0.78rem;
    font-weight: 700;
    color: #fff;
    background: var(--mine);
  }
  .empty {
    display: grid;
    justify-items: center;
    gap: 14px;
    padding: 48px 16px;
  }
  .content {
    min-width: 0;
    min-height: 0;
  }
  @media (max-width: 720px) {
    .app {
      /* Not just 1fr: that grows with the longest message in the list. */
      grid-template-columns: minmax(0, 1fr);
    }
    .app:not(.reading) .content,
    .app.reading .list {
      display: none;
    }
  }
</style>
