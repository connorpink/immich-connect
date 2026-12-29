<!--
@component
One photo or video on the full screen. Fingers swipe to the next, pinch or double tap to zoom, and
pull down to close. A mouse uses the buttons, the wheel and a double click. Zooming is done here and
not by the browser, which would enlarge the buttons too and stay zoomed afterwards.
-->
<script lang="ts">
  import { api } from '../api.ts';
  import type { MessagePhoto } from '../contracts.ts';
  import type { Keep } from '../keep.ts';
  import { FITTED, fit, maxScale, pinch, settle, toggleZoom, zoomAt } from '../zoom.ts';
  import type { Point, Size, View } from '../zoom.ts';
  import Icon from './Icon.svelte';
  import SaveDialog from './SaveDialog.svelte';

  let {
    photos,
    start,
    total = photos.length,
    counted = true,
    keep = () => null,
    onshow,
    onreply,
    onnearend,
    onclose,
  }: {
    photos: MessagePhoto[];
    start: number;
    /** More than `photos.length` while the rest is still being loaded. */
    total?: number;
    /** Off while `total` is only a guess. */
    counted?: boolean;
    keep?: (photo: MessagePhoto) => Keep;
    /** Offers to show the message with this photo. */
    onshow?: (photo: MessagePhoto) => void;
    /** Offers to answer this one photo. */
    onreply?: (photo: MessagePhoto) => void;
    onnearend?: () => void;
    onclose: () => void;
  } = $props();

  /** How far a swipe must go to count. */
  const SWIPE = 60;
  /** Before this, a finger has not decided on a direction. */
  const STILL = 8;
  /** Room for the controls of a video, which are dragged sideways too. */
  const CONTROLS = 90;
  const DOUBLE_TAP_MS = 300;
  /** How far a photo glides on after a quick drag. */
  const GLIDE_MS = 160;
  /** Previews are about this large, so zooming into smaller photos gains nothing. */
  const PREVIEW = 1440;
  /** A zoom has ended when nothing moved for this long, and no finger is down. */
  const REST_MS = 300;

  // svelte-ignore state_referenced_locally
  let index = $state(start);
  let saving = $state.raw<{ id: string; keep: Keep } | null>(null);
  let view = $state.raw<View>(FITTED);
  let drag = $state.raw<Point>({ x: 0, y: 0 });
  /** Off while something follows a finger. */
  let smooth = $state(false);
  let controls = $state(true);
  let screen = $state.raw<Size>({ width: 0, height: 0 });
  let sizes = $state<Record<string, Size>>({});
  let sharp = $state<Record<string, true>>({});

  /** Why a video does not play, by its ID. */
  let problems = $state<Record<string, string>>({});

  const photo = $derived(photos[index]!);
  const offered = $derived(keep(photo));
  const shown = $derived(
    [index - 1, index, index + 1].flatMap((at) => (photos[at] ? [{ at, photo: photos[at] }] : [])),
  );
  const fitted = $derived(fit(sizes[photo.id] ?? { width: 0, height: 0 }, screen));
  const max = $derived(maxScale(Math.max(photo.width ?? 0, photo.height ?? 0), fitted));

  function measure(id: string, image: HTMLImageElement) {
    sizes[id] ??= { width: image.naturalWidth, height: image.naturalHeight };
  }

  function show(next: View, animate: boolean) {
    smooth = animate;
    view = next;
    if (next.scale > 1.2) sharpenAtRest();
  }

  const settled = (next: View) => settle(next, fitted, screen, max);

  function move(by: number) {
    if (!photos[index + by]) return;
    smooth = true;
    view = FITTED;
    drag = { x: 0, y: 0 };
    index += by;
  }

  /**
   * Photos whose full version was asked for, so that zooming again before it arrived does not ask
   * again. One that fails is not tried again until the viewer is opened anew. Nothing on the screen
   * reads this.
   */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const requested = new Set<string>();

  let restTimer: ReturnType<typeof setTimeout> | undefined;
  /** Unpacking a large photo holds up the screen, so it must not happen while fingers move. */
  function sharpenAtRest() {
    clearTimeout(restTimer);
    restTimer = setTimeout(() => {
      if (fingers.size) sharpenAtRest();
      else if (view.scale > 1.2) sharpen(photo);
    }, REST_MS);
  }

  /** Replaces the preview once the full version has arrived, without a gap. */
  function sharpen({ id, kind, width, height }: MessagePhoto) {
    if (requested.has(id) || kind !== 'image') return;
    if (width && height && Math.max(width, height) <= PREVIEW) return;
    requested.add(id);
    const full = new Image();
    full.src = `/api/v1/media/${id}/full`;
    full.decode().then(
      () => (sharp[id] = true),
      () => {},
    );
  }

  /** Such as a video of which only the original exists, when the sender did not allow saving. */
  async function explain(id: string) {
    problems[id] = (await api.videoProblem(id)) ?? 'This device cannot play this video';
  }

  // Everything below follows the fingers. `mode` is what the current touch turned out to be.
  type Mode = 'undecided' | 'pan' | 'pinch' | 'across' | 'down' | 'ignored';
  // Nothing on the screen reads it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const fingers = new Map<number, Point>();
  let mode: Mode = 'undecided';
  let from: Point = { x: 0, y: 0 };
  let base: View = FITTED;
  let spread = { view: FITTED, middle: from, distance: 1 };
  let trail: (Point & { time: number })[] = [];
  let began = 0;
  let lastTap: (Point & { time: number }) | null = null;
  let tapTimer: ReturnType<typeof setTimeout> | undefined;

  /** From the middle of the screen, as in zoom.ts. */
  const position = (event: MouseEvent): Point => ({
    x: event.clientX - screen.width / 2,
    y: event.clientY - screen.height / 2,
  });
  const between = ([a, b]: Point[]) => ({
    middle: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 },
    distance: Math.hypot(a!.x - b!.x, a!.y - b!.y),
  });

  function pointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const point = position(event);
    fingers.set(event.pointerId, point);
    if (fingers.size === 1) {
      const video = event.target instanceof HTMLVideoElement ? event.target : null;
      const onControls = video && event.clientY > video.getBoundingClientRect().bottom - CONTROLS;
      mode = onControls ? 'ignored' : 'undecided';
      [from, base, began, trail] = [point, view, event.timeStamp, []];
    } else if (fingers.size === 2 && photo.kind === 'image') {
      mode = 'pinch';
      drag = { x: 0, y: 0 };
      spread = { view, ...between([...fingers.values()]) };
    } else mode = 'ignored';
  }

  function pointerMove(event: PointerEvent) {
    if (!fingers.has(event.pointerId)) return;
    const point = position(event);
    fingers.set(event.pointerId, point);
    if (mode === 'pinch') {
      const { middle, distance } = between([...fingers.values()]);
      controls = false;
      return show(pinch(spread, middle, distance, max), false);
    }
    const by = { x: point.x - from.x, y: point.y - from.y };
    if (mode === 'undecided') {
      if (Math.hypot(by.x, by.y) < STILL) return;
      // A mouse has buttons for the rest.
      if (view.scale > 1) mode = 'pan';
      else if (event.pointerType === 'mouse') mode = 'ignored';
      else mode = Math.abs(by.x) > Math.abs(by.y) ? 'across' : 'down';
    }
    if (mode === 'pan') {
      trail = [...trail.slice(-4), { ...point, time: event.timeStamp }];
      show(settled({ ...base, x: base.x + by.x, y: base.y + by.y }), false);
    }
    smooth = false;
    // Past the first and the last one it moves only a little.
    if (mode === 'across') drag = { x: photos[index - Math.sign(by.x)] ? by.x : by.x / 4, y: 0 };
    if (mode === 'down') drag = { x: 0, y: Math.max(0, by.y) };
  }

  function pointerUp(event: PointerEvent) {
    if (!fingers.delete(event.pointerId)) return;
    const point = position(event);
    const by = { x: point.x - from.x, y: point.y - from.y };
    if (mode === 'pinch') {
      show(settled(view), true);
      controls = view.scale <= 1;
      // The other finger may go on to move the photo, but not to turn the page.
      [from, base, trail] = [[...fingers.values()][0] ?? point, view, []];
      mode = view.scale > 1 ? 'pan' : 'ignored';
      return;
    }
    if (fingers.size) return;
    if (mode === 'undecided' && event.timeStamp - began < DOUBLE_TAP_MS) return tap(event, point);
    if (mode === 'pan') {
      const first = trail[0];
      const time = first ? event.timeStamp - first.time : 0;
      if (first && time > 0 && time < 100) {
        const glide = GLIDE_MS / time;
        show(
          settled({
            ...view,
            x: view.x + (point.x - first.x) * glide,
            y: view.y + (point.y - first.y) * glide,
          }),
          true,
        );
      }
    }
    smooth = true;
    drag = { x: 0, y: 0 };
    if (mode === 'across' && Math.abs(by.x) >= SWIPE) move(by.x < 0 ? 1 : -1);
    if (mode === 'down' && by.y >= SWIPE * 1.5) dialog.close();
  }

  function cancel(event: PointerEvent) {
    if (!fingers.delete(event.pointerId)) return;
    mode = 'ignored';
    drag = { x: 0, y: 0 };
    show(settled(view), true);
  }

  function tap(event: PointerEvent, point: Point) {
    clearTimeout(tapTimer);
    // Players handle taps themselves.
    if (event.target instanceof HTMLVideoElement) return;
    const again =
      lastTap &&
      event.timeStamp - lastTap.time < DOUBLE_TAP_MS &&
      Math.hypot(point.x - lastTap.x, point.y - lastTap.y) < 40;
    lastTap = again ? null : { ...point, time: event.timeStamp };
    if (again && photo.kind === 'image') {
      show(settled(toggleZoom(view, point)), true);
      controls = event.pointerType === 'mouse' || view.scale <= 1;
      return;
    }
    const outside = Math.abs(point.x) > fitted.width / 2 || Math.abs(point.y) > fitted.height / 2;
    if (event.pointerType !== 'mouse')
      tapTimer = setTimeout(() => (controls = !controls), DOUBLE_TAP_MS);
    else if (outside && view.scale <= 1) dialog.close();
  }

  function wheel(event: WheelEvent) {
    event.preventDefault();
    if (photo.kind !== 'image') return;
    // Trackpads report a pinch as a wheel with Ctrl, in smaller steps.
    const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002));
    const scale = Math.min(max, Math.max(1, view.scale * factor));
    show(settled(zoomAt(view, position(event), scale)), false);
  }

  function key(event: KeyboardEvent) {
    controls = true;
    // A focused video uses the arrow keys itself.
    if (event.target instanceof HTMLVideoElement) return;
    const zoom = (factor: number) =>
      show(settled(zoomAt(view, { x: 0, y: 0 }, view.scale * factor)), true);
    if (event.key === 'ArrowLeft') move(-1);
    if (event.key === 'ArrowRight') move(1);
    if (photo.kind !== 'image') return;
    if (event.key === '+' || event.key === '=') zoom(1.5);
    if (event.key === '-') zoom(1 / 1.5);
    if (event.key === '0') show(FITTED, true);
  }

  /** Safari would otherwise still zoom the whole page. */
  function keepPageStill(node: HTMLElement) {
    const stop = (event: Event) => event.preventDefault();
    const stopTwoFingers = (event: TouchEvent) => {
      if (event.touches.length > 1 && event.cancelable) event.preventDefault();
    };
    node.addEventListener('gesturestart', stop);
    node.addEventListener('touchmove', stopTwoFingers, { passive: false });
    return () => {
      node.removeEventListener('gesturestart', stop);
      node.removeEventListener('touchmove', stopTwoFingers);
    };
  }

  $effect(() => {
    if (index >= photos.length - 3 && photos.length < total) onnearend?.();
  });

  let dialog: HTMLDialogElement;
  $effect(() => {
    dialog.showModal();
    return () => {
      clearTimeout(tapTimer);
      clearTimeout(restTimer);
    };
  });
</script>

<dialog
  bind:this={dialog}
  bind:clientWidth={null, (width) => (screen = { ...screen, width: width ?? 0 })}
  bind:clientHeight={null, (height) => (screen = { ...screen, height: height ?? 0 })}
  {onclose}
  aria-label={photo.kind === 'video' ? 'Video' : 'Photo'}
  style:--shade={Math.max(0.3, 1 - drag.y / 500)}
  onkeydown={key}
  {@attach keepPageStill}
>
  <!-- The keys above do the same as the gestures here. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class={['stage', { smooth }]}
    onpointerdown={pointerDown}
    onpointermove={pointerMove}
    onpointerup={pointerUp}
    onpointercancel={cancel}
    onpointerleave={(event) => event.pointerType === 'mouse' && cancel(event)}
    onwheel={wheel}
  >
    {#each shown as { at, photo: item } (item.id)}
      {const current = $derived(at === index)}
      <div
        class={['slide', { current }]}
        inert={!current}
        style:translate="calc({(at - index) * 100}% + {(at - index) * 16 + drag.x}px) {drag.y}px"
      >
        {#if item.kind === 'video' && current && problems[item.id]}
          <p class="problem" role="alert">{problems[item.id]}</p>
        {:else if item.kind === 'video' && current}
          <!-- Opened by pressing play, so starting right away is expected. -->
          <!-- svelte-ignore a11y_media_has_caption, a11y_autoplay -->
          <video
            src="/api/v1/media/{item.id}/video"
            poster="/api/v1/media/{item.id}/preview"
            controls
            autoplay
            playsinline
            onerror={() => explain(item.id)}
          ></video>
        {:else}
          <img
            src="/api/v1/media/{item.id}/{sharp[item.id] ? 'full' : 'preview'}"
            alt=""
            draggable="false"
            style:transform={current
              ? `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
              : undefined}
            onload={(event) => measure(item.id, event.currentTarget as HTMLImageElement)}
          />
        {/if}
      </div>
    {/each}
  </div>

  <div class={['controls', { hidden: !controls }]}>
    {#if total > 1}<p class="count">{index + 1}{counted ? ` / ${total}` : ''}</p>{/if}
    <div class="tools">
      <button class="icon-button" aria-label="Close" onclick={() => dialog.close()}>
        <Icon name="close" />
      </button>
      {#if offered}
        <button
          class="icon-button"
          aria-label={offered === 'own' ? 'Add to album' : 'Save'}
          onclick={() => (saving = { id: photo.id, keep: offered })}
        >
          <Icon name={offered === 'own' ? 'album' : 'save'} />
        </button>
      {/if}
      {#if onshow}
        <button class="icon-button" aria-label="Show in chat" onclick={() => onshow(photo)}>
          <Icon name="chat" />
        </button>
      {/if}
      {#if onreply}
        <button class="icon-button" aria-label="Reply" onclick={() => onreply(photo)}>
          <Icon name="reply" />
        </button>
      {/if}
    </div>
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
  </div>
</dialog>
{#if saving}
  <SaveDialog
    load={async () => [{ id: saving!.id, own: saving!.keep === 'own' }]}
    copies={saving.keep === 'own' ? 0 : 1}
    own={saving.keep === 'own' ? 1 : 0}
    onclose={() => (saving = null)}
  />
{/if}

<style>
  .problem {
    position: absolute;
    inset: 0;
    margin: auto;
    height: fit-content;
    max-width: 36ch;
    padding: 24px;
    text-align: center;
    color: #fff;
  }
  dialog {
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    padding: 0;
    border: 0;
    overflow: hidden;
    background: rgb(0 0 0 / var(--shade));
    overscroll-behavior: contain;
  }
  .stage {
    position: absolute;
    inset: 0;
    /* All gestures are handled above. */
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
  }
  .slide {
    position: absolute;
    inset: 0;
  }
  img,
  video {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    touch-action: none;
  }
  .smooth .slide {
    transition: translate 0.25s ease-out;
  }
  .smooth .current img {
    transition: transform 0.25s ease-out;
  }
  .controls {
    transition: opacity 0.15s;
  }
  .hidden {
    opacity: 0;
    pointer-events: none;
  }
  button,
  .count {
    position: absolute;
    color: #fff;
    background: rgb(0 0 0 / 0.5);
  }
  .count {
    top: calc(18px + env(safe-area-inset-top, 0px));
    left: 16px;
    padding: 4px 12px;
    border-radius: 16px;
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
  }
  /* Close comes first for the keyboard, and sits in the corner. */
  .tools {
    position: absolute;
    top: calc(12px + env(safe-area-inset-top, 0px));
    right: 12px;
    display: flex;
    flex-direction: row-reverse;
    gap: 12px;
  }
  .tools button {
    position: static;
  }
  .previous,
  .next {
    top: calc(50% - 22px);
  }
  .previous {
    left: 12px;
  }
  .next {
    right: 12px;
  }
</style>
