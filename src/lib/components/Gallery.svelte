<!--
@component
A grid of photos, loaded while scrolling: those of one message, or of a whole chat. Several can be
selected and saved together.
-->
<script lang="ts" generics="P extends MessagePhoto, Cursor extends string | number">
  import { errorText } from '../api.ts';
  import type { MessagePhoto } from '../contracts.ts';
  import type { Keep } from '../keep.ts';
  import { duration } from '../format.ts';
  import { whenVisible } from '../when-visible.ts';
  import Lightbox from './Lightbox.svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import SaveDialog from './SaveDialog.svelte';

  let {
    title,
    load,
    start,
    total,
    group = () => '',
    keepLabel,
    keep,
    onsave,
    onshow,
    onreply,
    onclose,
  }: {
    title: string;
    load: (after?: Cursor) => Promise<{ photos: P[]; next: Cursor | null }>;
    /** Opens this one at once. Closing it then closes everything. */
    start?: number;
    /** Known before everything is loaded. */
    total?: number;
    /** A heading, shown wherever it changes. */
    group?: (photo: P) => string;
    /** Without one, there is no button for saving everything. */
    keepLabel?: string;
    keep: (photo: P) => Keep;
    onsave?: () => void;
    /** Offers to show the message that an open photo belongs to. */
    onshow?: (photo: P) => void;
    /** Offers to answer the open photo. */
    onreply?: (photo: P) => void;
    onclose: () => void;
  } = $props();
  let photos = $state.raw<P[]>([]);
  let next = $state.raw<Cursor | null | undefined>(undefined);
  let viewing = $state<number | null>(null);
  let gone = $state<Record<string, true>>({});
  let error = $state('');
  let loading = false;
  let selecting = $state(false);
  let selected = $state.raw<P[]>([]);
  let saving = $state.raw<{ id: string; own: boolean }[] | null>(null);

  const own = $derived(selected.filter((photo) => keep(photo) === 'own').length);
  const copies = $derived(selected.length - own);
  const selectable = $derived(photos.some((photo) => keep(photo) && !gone[photo.id]));
  const numbers = $derived(new Set(selected.map(({ id }) => id)));

  function toggle(photo: P) {
    selected = numbers.has(photo.id)
      ? selected.filter(({ id }) => id !== photo.id)
      : [...selected, photo];
  }

  function endSelecting() {
    selecting = false;
    selected = [];
  }

  async function loadMore() {
    if (loading || next === null) return;
    loading = true;
    error = '';
    try {
      const page = await load(next);
      photos = [...photos, ...page.photos];
      next = page.next;
      if (start !== undefined && viewing === null && photos.length > start) viewing = start;
    } catch (cause) {
      error = errorText(cause);
    } finally {
      loading = false;
    }
    // The photo to open is further on.
    if (!error && start !== undefined && photos.length <= start) await loadMore();
  }
</script>

<Modal title={selecting ? `${selected.length} selected` : title} wide {onclose}>
  <div class="photo-grid">
    {#each photos as photo, index (photo.id)}
      {const heading = $derived(group(photo))}
      {#if heading && (index === 0 || group(photos[index - 1]!) !== heading)}
        <h3>{heading}</h3>
      {/if}
      {#if gone[photo.id]}
        <div class="gone muted">No longer shared</div>
      {:else}
        <button
          aria-label="{selecting
            ? photo.kind === 'video'
              ? 'Video'
              : 'Photo'
            : photo.kind === 'video'
              ? 'Play video'
              : 'Open photo'} {index + 1}"
          aria-pressed={selecting ? numbers.has(photo.id) : undefined}
          disabled={selecting && !keep(photo)}
          onclick={() => (selecting ? toggle(photo) : (viewing = index))}
        >
          <img
            src="/api/v1/media/{photo.id}/thumbnail"
            alt=""
            loading="lazy"
            onerror={() => (gone[photo.id] = true)}
          />
          {#if photo.kind === 'video'}<span class="length">{duration(photo.durationMs)}</span>{/if}
          {#if selecting && keep(photo)}
            <span class="tick">
              {#if numbers.has(photo.id)}<Icon name="check" size={16} />{/if}
            </span>
          {/if}
        </button>
      {/if}
    {/each}
  </div>
  {#if next === null && photos.length === 0}
    <p class="muted empty">No photos yet.</p>
  {/if}
  {#if error}
    <p class="error" role="alert">{error}</p>
    <button class="button quiet" onclick={loadMore}>Try again</button>
  {:else if next !== null}
    {#key next}<p class="muted" {@attach whenVisible(loadMore)}>Loading…</p>{/key}
  {/if}
  {#snippet footer()}
    {#if selecting}
      <div class="actions">
        <button class="button quiet" onclick={endSelecting}>Cancel</button>
        <button
          class="button"
          disabled={selected.length === 0}
          onclick={() =>
            (saving = selected.map((photo) => ({ id: photo.id, own: keep(photo) === 'own' })))}
        >
          {copies || !own ? 'Save' : 'Add to album'}
        </button>
      </div>
    {:else if keepLabel || selectable}
      <div class="actions">
        {#if selectable}
          <button class="button quiet" onclick={() => (selecting = true)}>Select</button>
        {/if}
        {#if keepLabel}<button class="button quiet" onclick={onsave}>{keepLabel}</button>{/if}
      </div>
    {/if}
  {/snippet}
</Modal>

{#if viewing !== null}
  <Lightbox
    {photos}
    start={viewing}
    total={total ?? (next === null ? photos.length : photos.length + 1)}
    counted={total !== undefined || next === null}
    keep={(photo) => keep(photo as P)}
    onshow={onshow && ((photo) => onshow(photo as P))}
    onreply={onreply && ((photo) => onreply(photo as P))}
    onnearend={loadMore}
    onclose={() => (start === undefined ? (viewing = null) : onclose())}
  />
{/if}
{#if saving}
  {const items = $derived(saving)}
  <SaveDialog
    load={async () => items}
    copies={items.filter((item) => !item.own).length}
    own={items.filter((item) => item.own).length}
    ondone={endSelecting}
    onclose={() => (saving = null)}
  />
{/if}

<style>
  .actions {
    display: flex;
    justify-content: space-between;
    gap: 10px;
  }
  .tick {
    position: absolute;
    top: 6px;
    right: 6px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 2px solid #fff;
    border-radius: 50%;
    color: #fff;
    background: rgb(0 0 0 / 0.4);
  }
  [aria-pressed='true'] .tick {
    background: var(--mine);
  }
  [aria-pressed='true'] img {
    transform: scale(0.86);
  }
  h3 {
    grid-column: 1 / -1;
    margin: 12px 0 2px;
    font-size: 0.95rem;
  }
  h3:first-child {
    margin-top: 0;
  }
  .empty {
    padding: 32px 0;
    text-align: center;
  }
  .gone {
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    text-align: center;
    font-size: 0.8rem;
    background: var(--panel);
    border-radius: 6px;
  }
</style>
