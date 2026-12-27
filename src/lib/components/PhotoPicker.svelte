<!--
@component
Chooses photos to send: by date, from a partner, by person, by album, or collected in the Immich
app. Nothing is sent from here; `onpick` gets the choice.
-->
<script lang="ts">
  import { getContext } from 'svelte';
  import { api, errorText, type LibraryFilter } from '../api.ts';
  import type { Chat } from '../chat.svelte.ts';
  import {
    MAX_PHOTOS_PER_MESSAGE,
    type Album,
    type FaceList,
    type LibraryPhoto,
    type Member,
  } from '../contracts.ts';
  import { wholeList } from '../whole-list.ts';
  import Icon from './Icon.svelte';
  import LibraryGrid from './LibraryGrid.svelte';
  import Modal from './Modal.svelte';

  let {
    selected,
    other = null,
    onpick,
    onclose,
  }: {
    selected: LibraryPhoto[];
    /** The other person in a direct chat. Their photos can be picked if they are a partner. */
    other?: Member | null;
    onpick: (photos: LibraryPhoto[]) => void;
    onclose: () => void;
  } = $props();

  const chat = getContext<Chat>('chat');
  type Tab = 'Photos' | 'Partner' | 'People' | 'Albums' | 'From Immich';
  let isPartner = $state(false);
  const tabs = $derived<Tab[]>([
    'Photos',
    ...(isPartner ? (['Partner'] as const) : []),
    'People',
    'Albums',
    'From Immich',
  ]);
  let tab = $state<Tab>('Photos');
  // Only the starting value matters: the dialog is created anew each time it opens.
  // svelte-ignore state_referenced_locally
  let chosen = $state.raw<LibraryPhoto[]>([...selected]);
  let day = $state('');
  let find = $state('');
  let people = $state.raw<FaceList['people'] | null>(null);
  let albums = $state.raw<Album[] | null>(null);
  /** The person or album that is open. */
  let opened = $state.raw<{ title: string; filter: LibraryFilter; shared?: boolean } | null>(null);
  let onlyMine = $state(false);
  let error = $state('');
  let settingUp = $state(false);
  /** The album being added as a whole. */
  let adding = $state<string | null>(null);
  /** Why an album was not added completely. */
  let notice = $state('');
  let closed = false;
  $effect(() => () => {
    closed = true;
  });

  // svelte-ignore state_referenced_locally
  if (other)
    api.libraryPartners().then(
      (partners) => (isPartner = partners.some(({ id }) => id === other.immichUserId)),
      (cause) => (error = errorText(cause)),
    );

  const matches = (name: string) => name.toLowerCase().includes(find.trim().toLowerCase());
  const endOfDay = $derived.by(() => {
    if (!day) return undefined;
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year!, month! - 1, date! + 1).toISOString();
  });

  const albumGroups = $derived(
    [true, false].map((own) => ({
      title: own ? 'Your albums' : 'Shared with you',
      albums: albums?.filter((album) => album.own === own && matches(album.name)) ?? [],
    })),
  );

  function show(next: Tab) {
    tab = next;
    opened = null;
    onlyMine = false;
    find = '';
    error = '';
    notice = '';
    const failed = (cause: unknown) => (error = errorText(cause));
    if (next === 'People' && !people)
      api.libraryPeople().then((result) => (people = result), failed);
    if (next === 'Albums' && !albums)
      api
        .libraryAlbums()
        .then((result) => (albums = result.filter((album) => album.count > 0)), failed);
    if (next === 'From Immich') chat.refreshOutbox().catch(failed);
  }

  function finish() {
    onpick(chosen);
    onclose();
  }

  /** One tap for a whole album. Stays open only to explain why something is missing. */
  async function addAlbum(album: Album) {
    adding = album.id;
    error = '';
    notice = '';
    try {
      const all = await wholeList(
        (cursor) => api.library({ albumId: album.id, cursor, limit: 500 }),
        chosen,
        other?.immichUserId,
      );
      // Whoever closed this window meanwhile does not want the album anymore.
      if (closed) return;
      chosen = [...chosen, ...all.photos];
      if (all.tooMany)
        notice = `A message holds up to ${MAX_PHOTOS_PER_MESSAGE}, so only the newest ${all.photos.length} of “${album.name}” were added.`;
      else if (all.notSendable)
        notice = `Added ${all.photos.length} of ${all.photos.length + all.notSendable} from “${album.name}”. The others belong to someone else, and can be sent only to that person.`;
      else if (chosen.length === 0) notice = `Nothing in “${album.name}” can be sent.`;
      else finish();
    } catch (cause) {
      error = errorText(cause);
    } finally {
      adding = null;
    }
  }

  async function setUp() {
    settingUp = true;
    try {
      chat.outbox = await api.setUpOutbox();
    } catch (cause) {
      error = errorText(cause);
    } finally {
      settingUp = false;
    }
  }
</script>

<Modal title="Choose photos" wide {onclose}>
  <div class="tabs" role="tablist" aria-label="Where to look">
    {#each tabs as name (name)}
      <button role="tab" aria-selected={tab === name} onclick={() => show(name)}>
        {name === 'Partner' ? `${other?.name}’s photos` : name}
      </button>
    {/each}
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}

  {#if tab === 'Photos' || tab === 'Partner'}
    <label class="tools">
      Jump to date <input type="date" bind:value={day} />
      {#if day}<button class="link" onclick={() => (day = '')}>Show newest</button>{/if}
    </label>
    {#if tab === 'Partner'}
      <p class="muted hint">
        {other?.name} shares these with you in Immich. You can send them only in this chat. No copy or
        link is made.
      </p>
    {/if}
    {#key `${tab} ${endOfDay}`}
      <LibraryGrid
        filter={{
          before: endOfDay,
          partnerId: tab === 'Partner' ? other?.immichUserId : undefined,
        }}
        otherId={other?.immichUserId}
        bind:chosen
      />
    {/key}
  {:else if opened}
    <div class="tools">
      <button class="icon-button" aria-label="Back to the list" onclick={() => (opened = null)}>
        <Icon name="back" />
      </button>
      <h3>{opened.title}</h3>
      {#if opened.shared}
        <label class="mine"><input type="checkbox" bind:checked={onlyMine} /> Only mine</label>
      {/if}
    </div>
    {#key onlyMine}
      <LibraryGrid
        filter={{ ...opened.filter, mine: onlyMine ? 'true' : undefined }}
        otherId={other?.immichUserId}
        bind:chosen
        selectAll
      />
    {/key}
  {:else if tab === 'People'}
    <input class="find" type="search" placeholder="Find a person" bind:value={find} />
    <div class="cards round">
      {#each people?.filter(({ name }) => matches(name)) ?? [] as person (person.id)}
        <button
          onclick={() =>
            (opened = { title: person.name || 'Unnamed', filter: { personId: person.id } })}
        >
          <img src="/api/v1/library/people/{person.id}/thumbnail" alt="" loading="lazy" />
          <span class={{ muted: !person.name }}>{person.name || 'Unnamed'}</span>
        </button>
      {/each}
    </div>
    {#if people?.length === 0}
      <p class="muted">Immich has not recognized anyone in your photos yet.</p>
    {:else if !people && !error}<p class="muted">Loading…</p>{/if}
  {:else if tab === 'Albums'}
    <input class="find" type="search" placeholder="Find an album" bind:value={find} />
    {#each albumGroups as group (group.title)}
      {#if group.albums.length}
        <h3 class="group">{group.title}</h3>
        <div class="cards">
          {#each group.albums as album (album.id)}
            <div class="album">
              <button
                class="open"
                onclick={() => {
                  onlyMine = false;
                  notice = '';
                  opened = {
                    title: album.name,
                    filter: { albumId: album.id },
                    shared: album.shared,
                  };
                }}
              >
                <span class="cover">
                  {#if album.coverId}
                    <img src="/api/v1/library/{album.coverId}/thumbnail" alt="" loading="lazy" />
                  {/if}
                </span>
                <span>{album.name}</span>
                <small class="muted">
                  {album.count}{album.own && album.shared ? ' · shared' : ''}
                </small>
              </button>
              <button
                class="add"
                aria-label="Add all of “{album.name}”"
                disabled={adding !== null || chosen.length >= MAX_PHOTOS_PER_MESSAGE}
                onclick={() => addAlbum(album)}
              >
                {adding === album.id ? 'Adding…' : 'Add all'}
              </button>
            </div>
          {/each}
        </div>
      {/if}
    {/each}
    {#if albums?.length === 0}
      <p class="muted">You have no albums in Immich yet.</p>
    {:else if !albums && !error}<p class="muted">Loading…</p>{/if}
  {:else if chat.outbox?.ready}
    <p class="muted hint">
      In Immich, select photos and add them to the album “{chat.outbox.albumName}”. They show up
      here and leave that album once sent. Nothing is deleted. A photo of someone else can be sent
      only to that person.
    </p>
    {#key chat.outbox}
      <LibraryGrid items={chat.outbox.photos} otherId={other?.immichUserId} bind:chosen selectAll />
    {/key}
  {:else if chat.outbox}
    <div class="setup">
      <h3>Choose photos in the Immich app</h3>
      <p>
        Connect can add a private album called “{chat.outbox.albumName}” to your Immich. Photos you
        put in it wait here until you send them. Nobody else can see that album.
      </p>
      <button class="button" disabled={settingUp} onclick={setUp}>Create the album</button>
    </div>
  {/if}

  {#snippet footer()}
    <div class="actions">
      <span class="muted">
        {chosen.length === 0
          ? `Choose up to ${MAX_PHOTOS_PER_MESSAGE}`
          : `${chosen.length} selected`}
        {#if chosen.length}
          <button class="link" onclick={() => (chosen = [])}>Clear</button>
        {/if}
      </span>
      <button class="button" onclick={finish}>
        <Icon name="check" size={18} />&nbsp;Done
      </button>
    </div>
  {/snippet}
</Modal>

<style>
  .tabs {
    display: flex;
    gap: 4px;
    margin-bottom: 12px;
    overflow-x: auto;
  }
  .tabs button {
    flex: none;
    min-height: 40px;
    padding: 0 14px;
    border-radius: 10px;
    color: var(--muted);
    font-weight: 600;
  }
  .tabs button[aria-selected='true'] {
    background: var(--accent-soft);
    color: var(--accent);
  }
  @media (max-width: 420px) {
    /* Fits all four on a phone. */
    .tabs button {
      padding: 0 9px;
      font-size: 0.92rem;
    }
  }
  .tools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 12px;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
  }
  .group {
    margin: 18px 0 10px;
  }
  .mine {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-inline-start: auto;
  }
  .mine input {
    width: 18px;
    height: 18px;
    min-height: 0;
    accent-color: var(--mine);
  }
  .find {
    width: 100%;
    margin-bottom: 12px;
  }
  .link {
    color: var(--accent);
    text-decoration: underline;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 14px 10px;
  }
  .cards button {
    display: grid;
    align-content: start;
    justify-items: start;
    text-align: start;
    overflow-wrap: anywhere;
  }
  .cards img {
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: 12px;
    background: var(--panel);
  }
  .album {
    position: relative;
  }
  .album .open {
    width: 100%;
  }
  .cover {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 12px;
    background: var(--panel);
  }
  .cover img {
    display: block;
  }
  /* In a corner: the middle of the tile must keep opening the album. */
  .album .add {
    position: absolute;
    align-content: center;
    top: 6px;
    right: 6px;
    min-height: 36px;
    padding: 0 12px;
    border-radius: 18px;
    background: var(--mine);
    color: #fff;
    font-size: 0.85rem;
    font-weight: 600;
  }
  .notice {
    margin-bottom: 12px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--accent-soft);
  }
  .round button {
    justify-items: center;
    text-align: center;
  }
  .round img {
    border-radius: 50%;
  }
  .hint {
    margin-bottom: 12px;
  }
  .setup {
    display: grid;
    justify-items: start;
    gap: 14px;
    max-width: 480px;
    padding: 16px 4px;
  }
  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
</style>
