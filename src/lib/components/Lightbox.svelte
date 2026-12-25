<!--
@component
One photo or video on the full screen, with keys, buttons and swipes to move to the next.
-->
<script lang="ts">
  import type { MessagePhoto } from '../contracts.ts';
  import Icon from './Icon.svelte';
  import SaveDialog from './SaveDialog.svelte';

  let {
    photos,
    start,
    canSave = () => false,
    onclose,
  }: {
    photos: MessagePhoto[];
    start: number;
    canSave?: (photo: MessagePhoto) => boolean;
    onclose: () => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  let index = $state(start);
  let saving = $state<string | null>(null);
  const photo = $derived(photos[index]!);
  const move = (by: number) => {
    if (photos[index + by]) index += by;
  };

  /** How far a swipe must go to count. */
  const SWIPE = 60;
  /** Room for the controls of a video, which are dragged sideways too. */
  const CONTROLS = 90;
  let touch: { x: number; y: number } | null = null;
  let drag = $state(0);

  function touchStart(event: TouchEvent) {
    const { clientX: x, clientY: y } = event.touches[0]!;
    const onControls =
      event.target instanceof HTMLVideoElement &&
      y > event.target.getBoundingClientRect().bottom - CONTROLS;
    // Two fingers zoom, and one finger moves around in a zoomed photo.
    const zooming = event.touches.length > 1 || (window.visualViewport?.scale ?? 1) > 1.01;
    touch = zooming || onControls ? null : { x, y };
    drag = 0;
  }

  function touchMove(event: TouchEvent) {
    if (!touch) return;
    const { clientX, clientY } = event.touches[0]!;
    const [x, y] = [clientX - touch.x, clientY - touch.y];
    drag = Math.abs(x) > Math.abs(y) ? x : 0;
  }

  function touchEnd(event: TouchEvent) {
    if (!touch) return;
    const { clientX, clientY } = event.changedTouches[0]!;
    const [x, y] = [clientX - touch.x, clientY - touch.y];
    touch = null;
    drag = 0;
    if (Math.abs(x) > Math.abs(y)) {
      if (Math.abs(x) >= SWIPE) move(x < 0 ? 1 : -1);
    } else if (y >= SWIPE * 1.5) dialog.close();
  }

  // Loads the neighbors early, so swiping does not show an empty screen.
  $effect(() => {
    for (const near of [photos[index + 1], photos[index - 1]])
      if (near?.kind === 'image') new Image().src = `/api/v1/media/${near.id}/preview`;
  });

  let dialog: HTMLDialogElement;
  $effect(() => dialog.showModal());
</script>

<dialog
  bind:this={dialog}
  {onclose}
  aria-label={photo.kind === 'video' ? 'Video' : 'Photo'}
  onclick={(event) => event.target === dialog && dialog.close()}
  ontouchstart={touchStart}
  ontouchmove={touchMove}
  ontouchend={touchEnd}
  ontouchcancel={() => {
    touch = null;
    drag = 0;
  }}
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
  {#if canSave(photo)}
    <button class="icon-button save" aria-label="Save" onclick={() => (saving = photo.id)}>
      <Icon name="save" />
    </button>
  {/if}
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
    <video
      src="/api/v1/media/{photo.id}/video"
      style:translate="{drag}px"
      controls
      autoplay
      playsinline
    ></video>
  {:else}
    <img src="/api/v1/media/{photo.id}/preview" alt="" style:translate="{drag}px" />
  {/if}
</dialog>
{#if saving}
  <SaveDialog load={async () => [saving!]} count={1} onclose={() => (saving = null)} />
{/if}

<style>
  dialog {
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    padding: 0;
    border: 0;
    background: rgb(0 0 0 / 0.92);
    overscroll-behavior: contain;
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
    top: calc(12px + env(safe-area-inset-top, 0px));
    right: 12px;
  }
  .save {
    top: calc(12px + env(safe-area-inset-top, 0px));
    right: 68px;
  }
  .previous {
    left: 12px;
  }
  .next {
    right: 12px;
  }
</style>
