<script lang="ts">
  import type { MessagePhoto } from '../contracts.ts';
  import Icon from './Icon.svelte';

  let { photos, start, onclose }: { photos: MessagePhoto[]; start: number; onclose: () => void } =
    $props();
  // svelte-ignore state_referenced_locally
  let index = $state(start);
  const photo = $derived(photos[index]!);
  const move = (by: number) => {
    if (photos[index + by]) index += by;
  };
  let dialog: HTMLDialogElement;
  $effect(() => dialog.showModal());
</script>

<dialog
  bind:this={dialog}
  {onclose}
  aria-label={photo.kind === 'video' ? 'Video' : 'Photo'}
  onclick={(event) => event.target === dialog && dialog.close()}
  onkeydown={(event) => {
    // A focused video uses the arrow keys itself.
    if (event.target instanceof HTMLVideoElement) return;
    if (event.key === 'ArrowLeft') move(-1);
    if (event.key === 'ArrowRight') move(1);
  }}
>
  <button class="icon-button close" aria-label="Close" onclick={() => dialog.close()}>
    <Icon name="close" />
  </button>
  {#if photos[index - 1]}
    <button class="icon-button previous" aria-label="Previous" onclick={() => move(-1)}>
      <Icon name="back" />
    </button>
  {/if}
  {#if photos[index + 1]}
    <button class="icon-button next" aria-label="Next" onclick={() => move(1)}>
      <Icon name="forward" />
    </button>
  {/if}
  {#if photo.kind === 'video'}
    <!-- Opened by pressing play, so starting right away is expected. -->
    <!-- svelte-ignore a11y_media_has_caption, a11y_autoplay -->
    <video src="/api/v1/media/{photo.id}/video" controls autoplay playsinline></video>
  {:else}
    <img src="/api/v1/media/{photo.id}/preview" alt="" />
  {/if}
</dialog>

<style>
  dialog {
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    padding: 0;
    border: 0;
    background: rgb(0 0 0 / 0.92);
  }
  dialog[open] {
    display: grid;
    place-items: center;
  }
  img,
  video {
    max-width: 100vw;
    max-height: 100dvh;
    object-fit: contain;
  }
  button {
    position: absolute;
    z-index: 1;
    color: #fff;
    background: rgb(0 0 0 / 0.5);
  }
  .close {
    top: 12px;
    right: 12px;
  }
  .previous {
    left: 12px;
  }
  .next {
    right: 12px;
  }
</style>
