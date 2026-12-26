<!--
@component
All photos of a message, loaded while scrolling.
-->
<script lang="ts">
  import { api, errorText } from '../api.ts';
  import type { MessagePhoto } from '../contracts.ts';
  import type { Keep } from '../keep.ts';
  import { duration } from '../format.ts';
  import { whenVisible } from '../when-visible.ts';
  import Lightbox from './Lightbox.svelte';
  import Modal from './Modal.svelte';

  let {
    messageId,
    count,
    keepLabel,
    keep,
    onsave,
    onclose,
  }: {
    messageId: string;
    count: number;
    /** Without one, nothing in this message can be saved. */
    keepLabel?: string;
    keep: (photo: MessagePhoto) => Keep;
    onsave: () => void;
    onclose: () => void;
  } = $props();
  let photos = $state<MessagePhoto[]>([]);
  let next = $state<number | null | undefined>(undefined);
  let viewing = $state<number | null>(null);
  let gone = $state<Record<string, true>>({});
  let error = $state('');
  let loading = false;

  async function loadMore() {
    if (loading || next === null) return;
    loading = true;
    error = '';
    try {
      const page = await api.messagePhotos(messageId, next);
      photos.push(...page.photos);
      next = page.next;
    } catch (cause) {
      error = errorText(cause);
    } finally {
      loading = false;
    }
  }
</script>

<Modal title="{count} items" wide {onclose}>
  <div class="photo-grid">
    {#each photos as photo, index (photo.id)}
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
    total={count}
    {keep}
    onnearend={loadMore}
    onclose={() => (viewing = null)}
  />
{/if}

<style>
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
