<!--
@component
A grid of photos to choose from. Loads pages of the library, or shows exactly `items`. Photos that
cannot be sent in this chat are dimmed.
-->
<script lang="ts">
  import { api, errorText, type LibraryFilter } from '../api.ts';
  import { MAX_PHOTOS_PER_MESSAGE, type LibraryPhoto } from '../contracts.ts';
  import { duration } from '../format.ts';
  import { isSendable } from '../sendable.ts';
  import { whenVisible } from '../when-visible.ts';

  let {
    filter = {},
    items,
    chosen = $bindable(),
    otherId,
    selectAll = false,
  }: {
    filter?: LibraryFilter;
    /** Shows exactly these instead of asking the library. */
    items?: LibraryPhoto[];
    chosen: LibraryPhoto[];
    /** Immich ID of the other person in a direct chat, who may be sent their own photos. */
    otherId?: string;
    selectAll?: boolean;
  } = $props();

  // Both are fixed for the lifetime of this grid: another list gets a new grid.
  // svelte-ignore state_referenced_locally
  let photos = $state<LibraryPhoto[]>(items ? [...items] : []);
  // svelte-ignore state_referenced_locally
  let cursor = $state<string | null | undefined>(items ? null : undefined);
  let loading = $state(false);
  let selecting = $state(false);
  let error = $state('');

  const order = $derived(new Map(chosen.map((photo, index) => [photo.id, index + 1])));
  const full = $derived(chosen.length >= MAX_PHOTOS_PER_MESSAGE);

  const sendable = (photo: LibraryPhoto) => isSendable(photo, otherId);

  async function loadMore() {
    if (loading || cursor === null) return;
    loading = true;
    error = '';
    try {
      const page = await api.library({ ...filter, cursor });
      photos.push(...page.photos);
      cursor = page.nextCursor;
    } catch (cause) {
      error = errorText(cause);
    } finally {
      loading = false;
    }
  }

  function toggle(photo: LibraryPhoto) {
    if (order.has(photo.id)) chosen = chosen.filter((other) => other.id !== photo.id);
    else if (!full) chosen = [...chosen, photo];
  }

  async function chooseAll() {
    if (items) {
      const added = items.filter((photo) => sendable(photo) && !order.has(photo.id));
      chosen = [...chosen, ...added].slice(0, MAX_PHOTOS_PER_MESSAGE);
      return;
    }
    selecting = true;
    error = '';
    try {
      let next: string | null | undefined = undefined;
      do {
        const page = await api.library({ ...filter, cursor: next, limit: 500 });
        const added = page.photos.filter((photo) => sendable(photo) && !order.has(photo.id));
        chosen = [...chosen, ...added].slice(0, MAX_PHOTOS_PER_MESSAGE);
        next = page.nextCursor;
      } while (next && chosen.length < MAX_PHOTOS_PER_MESSAGE);
    } catch (cause) {
      error = errorText(cause);
    } finally {
      selecting = false;
    }
  }
</script>

{#if selectAll && photos.length > 0}
  <button class="button quiet all" disabled={selecting || full} onclick={chooseAll}>
    {selecting ? 'Selecting…' : 'Select all'}
  </button>
{/if}
{#if photos.some((photo) => !sendable(photo))}
  <p class="muted note">
    Dimmed photos belong to someone else. You can send them only to that person.
  </p>
{/if}
<div class="photo-grid">
  {#each photos as photo, index (photo.id)}
    {const position = $derived(order.get(photo.id))}
    <button
      class={{ chosen: position, dimmed: !sendable(photo) }}
      aria-pressed={Boolean(position)}
      aria-label="{photo.kind === 'video' ? 'Video' : 'Photo'} {index + 1}, {new Date(
        photo.takenAt,
      ).toLocaleDateString()}"
      disabled={!position && (full || !sendable(photo))}
      onclick={() => toggle(photo)}
    >
      <img src="/api/v1/library/{photo.id}/thumbnail" alt="" loading="lazy" />
      {#if photo.kind === 'video'}<span class="length">{duration(photo.durationMs)}</span>{/if}
      {#if position}<span class="badge">{position}</span>{/if}
    </button>
  {/each}
</div>
{#if error}
  <p class="error" role="alert">{error}</p>
  <button class="button quiet" onclick={loadMore}>Try again</button>
{:else if cursor !== null}
  {#key cursor}<p class="muted" {@attach whenVisible(loadMore)}>Loading…</p>{/key}
{:else if photos.length === 0}
  <p class="muted">No photos here.</p>
{/if}

<style>
  .all {
    margin-bottom: 10px;
  }
  .note {
    margin-bottom: 10px;
  }
  .dimmed img {
    opacity: 0.4;
  }
  .chosen img {
    transform: scale(0.86);
    border-radius: 6px;
  }
  .badge {
    position: absolute;
    top: 6px;
    right: 6px;
    min-width: 24px;
    height: 24px;
    padding: 0 6px;
    display: grid;
    place-items: center;
    border-radius: 12px;
    font-size: 0.8rem;
    font-weight: 700;
    color: #fff;
    background: var(--mine);
  }
</style>
