<!--
@component
A grid of photos, loaded while scrolling: those of one message, or of a whole chat.
-->
<script lang="ts" generics="P extends MessagePhoto, Cursor extends string | number">
  import { errorText } from '../api.ts';
  import type { MessagePhoto } from '../contracts.ts';
  import type { Keep } from '../keep.ts';
  import { duration } from '../format.ts';
  import { whenVisible } from '../when-visible.ts';
  import Lightbox from './Lightbox.svelte';
  import Modal from './Modal.svelte';

  let {
    title,
    load,
    total,
    group = () => '',
    keepLabel,
    keep,
    onsave,
    onshow,
    onclose,
  }: {
    title: string;
    load: (after?: Cursor) => Promise<{ photos: P[]; next: Cursor | null }>;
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
    onclose: () => void;
  } = $props();
  let photos = $state.raw<P[]>([]);
  let next = $state.raw<Cursor | null | undefined>(undefined);
  let viewing = $state<number | null>(null);
  let gone = $state<Record<string, true>>({});
  let error = $state('');
  let loading = false;

  async function loadMore() {
    if (loading || next === null) return;
    loading = true;
    error = '';
    try {
      const page = await load(next);
      photos = [...photos, ...page.photos];
      next = page.next;
    } catch (cause) {
      error = errorText(cause);
    } finally {
      loading = false;
    }
  }
</script>

<Modal {title} wide {onclose}>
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
          aria-label="{photo.kind === 'video' ? 'Play video' : 'Open photo'} {index + 1}"
          onclick={() => (viewing = index)}
        >
          <img
            src="/api/v1/media/{photo.id}/thumbnail"
            alt=""
            loading="lazy"
            onerror={() => (gone[photo.id] = true)}
          />
          {#if photo.kind === 'video'}<span class="length">{duration(photo.durationMs)}</span>{/if}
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
    {#if keepLabel}<button class="button quiet" onclick={onsave}>{keepLabel}</button>{/if}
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
    onnearend={loadMore}
    onclose={() => (viewing = null)}
  />
{/if}

<style>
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
