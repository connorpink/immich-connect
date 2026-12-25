<script lang="ts">
  import { getContext } from 'svelte';
  import { api, errorText, type LibraryFilter } from '../api.ts';
  import type { Chat } from '../chat.svelte.ts';
  import {
    MAX_PHOTOS_PER_MESSAGE,
    type Album,
    type FaceList,
    type LibraryPhoto,
  } from '../contracts.ts';
  import Icon from './Icon.svelte';
  import LibraryGrid from './LibraryGrid.svelte';
  import Modal from './Modal.svelte';

  let {
    selected,
    onpick,
    onclose,
  }: {
    selected: LibraryPhoto[];
    onpick: (photos: LibraryPhoto[]) => void;
    onclose: () => void;
  } = $props();

  const chat = getContext<Chat>('chat');
  const tabs = ['Photos', 'People', 'Albums', 'From Immich'] as const;
  let tab = $state<(typeof tabs)[number]>('Photos');
  // Only the starting value matters: the dialog is created anew each time it opens.
  // svelte-ignore state_referenced_locally
  let chosen = $state.raw<LibraryPhoto[]>([...selected]);
  let day = $state('');
  let find = $state('');
  let people = $state.raw<FaceList['people'] | null>(null);
  let albums = $state.raw<Album[] | null>(null);
  /** The person or album that is open. */
  let opened = $state.raw<{ title: string; filter: LibraryFilter; shared?: boolean } | null>(null);
  let error = $state('');
  let settingUp = $state(false);

  const matches = (name: string) => name.toLowerCase().includes(find.trim().toLowerCase());
  const endOfDay = $derived.by(() => {
    if (!day) return undefined;
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year!, month! - 1, date! + 1).toISOString();
  });

  function show(next: (typeof tabs)[number]) {
    tab = next;
    opened = null;
    find = '';
    error = '';
    const failed = (cause: unknown) => (error = errorText(cause));
    if (next === 'People' && !people)
      api.libraryPeople().then((result) => (people = result), failed);
    if (next === 'Albums' && !albums)
      api.libraryAlbums().then((result) => (albums = result), failed);
    if (next === 'From Immich') chat.refreshOutbox().catch(failed);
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

<Modal title="Your photos" wide {onclose}>
  <div class="tabs" role="tablist" aria-label="Where to look">
    {#each tabs as name (name)}
      <button role="tab" aria-selected={tab === name} onclick={() => show(name)}>{name}</button>
    {/each}
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if tab === 'Photos'}
    <label class="tools">
      Jump to date <input type="date" bind:value={day} />
      {#if day}<button class="link" onclick={() => (day = '')}>Show newest</button>{/if}
    </label>
    {#key endOfDay}<LibraryGrid filter={{ before: endOfDay }} bind:chosen />{/key}
  {:else if opened}
    <div class="tools">
      <button class="icon-button" aria-label="Back to the list" onclick={() => (opened = null)}>
        <Icon name="back" />
      </button>
      <h3>{opened.title}</h3>
      {#if opened.shared}<span class="muted">Only your own photos are shown</span>{/if}
    </div>
    <LibraryGrid filter={opened.filter} bind:chosen selectAll />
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
    <div class="cards">
      {#each albums?.filter(({ name }) => matches(name)) ?? [] as album (album.id)}
        <button
          onclick={() =>
            (opened = {
              title: album.name,
              filter: { albumId: album.id },
              shared: album.shared,
            })}
        >
          {#if album.coverId}
            <img src="/api/v1/library/{album.coverId}/thumbnail" alt="" loading="lazy" />
          {/if}
          <span>{album.name}</span>
          <small class="muted">{album.count}</small>
        </button>
      {/each}
    </div>
    {#if albums?.length === 0}
      <p class="muted">You have no albums in Immich yet.</p>
    {:else if !albums && !error}<p class="muted">Loading…</p>{/if}
  {:else if chat.outbox?.ready}
    <p class="muted hint">
      In Immich, select photos and add them to the album “{chat.outbox.albumName}”. They show up
      here and leave that album once sent. They stay in your library.
    </p>
    {#key chat.outbox}
      <LibraryGrid filter={{ albumId: chat.outbox.albumId ?? undefined }} bind:chosen selectAll />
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
      <button
        class="button"
        onclick={() => {
          onpick(chosen);
          onclose();
        }}
      >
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
  input {
    min-height: 40px;
    padding: 0 12px;
    font-size: 1rem;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--bg);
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
