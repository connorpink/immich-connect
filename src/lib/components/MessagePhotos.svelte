<!--
@component
The first photos of a message inside the chat. The last tile shows how many more there are.
-->
<script lang="ts">
  import type { MessagePhoto } from '../contracts.ts';
  import { duration } from '../format.ts';
  import Icon from './Icon.svelte';

  let {
    photos,
    count,
    onopen,
  }: { photos: MessagePhoto[]; count: number; onopen: (index: number) => void } = $props();
  let gone = $state<Record<string, true>>({});

  const single = $derived(photos.length === 1);
  /** Reserves the right space before the picture arrives, so the chat does not jump. */
  const ratio = (photo: MessagePhoto) =>
    single && photo.width && photo.height
      ? Math.min(2, Math.max(0.6, photo.width / photo.height))
      : 1;
</script>

<div class={['photos', { single }]}>
  {#each photos as photo, index (photo.id)}
    {const more = $derived(index === photos.length - 1 ? count - photos.length : 0)}
    {#if gone[photo.id] && !more}
      <div class="gone" style:aspect-ratio={ratio(photo)}>No longer shared</div>
    {:else}
      <button
        style:aspect-ratio={ratio(photo)}
        aria-label={more
          ? `Show all ${count}`
          : photo.kind === 'video'
            ? 'Play video'
            : 'Open photo'}
        onclick={() => onopen(index)}
      >
        <img
          src="/api/v1/media/{photo.id}/{single ? 'preview' : 'thumbnail'}"
          alt=""
          onerror={() => (gone[photo.id] = true)}
        />
        {#if more}
          <span class="more">+{more}</span>
        {:else if photo.kind === 'video'}
          <span class="play"><Icon name="play" /></span>
          <span class="length">{duration(photo.durationMs)}</span>
        {/if}
      </button>
    {/if}
  {/each}
</div>

<style>
  .photos {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 3px;
    width: min(320px, 68vw);
    border-radius: 16px;
    overflow: hidden;
  }
  .single {
    grid-template-columns: 1fr;
  }
  button,
  .gone {
    position: relative;
    overflow: hidden;
    background: var(--panel);
  }
  .gone {
    display: grid;
    place-items: center;
    padding: 12px;
    text-align: center;
    font-size: 0.9rem;
    color: var(--muted);
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .play {
    position: absolute;
    inset: 0;
    margin: auto;
    width: 52px;
    height: 52px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: #fff;
    background: rgb(0 0 0 / 0.55);
  }
  .more {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 1.6rem;
    font-weight: 600;
    color: #fff;
    background: rgb(0 0 0 / 0.55);
  }
</style>
