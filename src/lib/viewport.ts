/** Anything smaller is a browser bar sliding in, not a keyboard. */
const KEYBOARD_MIN = 120;

/** How long to keep looking after a sign that the keyboard moves. Phones animate it, then report. */
const SETTLE_MS = 1000;

/**
 * Keeps the app above the on-screen keyboard. Android shrinks the page by itself (see the viewport
 * tag in app.html). iOS slides it up instead, which would push the top of the chat off the screen.
 * Phones do not always say in time, or at all, that the visible part changed. So this also looks
 * for a moment after a text field gains or loses the focus, and on every letter typed.
 * Returns a function that stops this.
 */
export function followKeyboard(): () => void {
  const view = window.visualViewport;
  if (!view) return () => {};
  const root = document.documentElement;
  let frame = 0;
  let until = 0;
  let shown = 0;
  const reset = () => {
    shown = 0;
    root.removeAttribute('data-keyboard');
    root.style.removeProperty('--visible-height');
  };
  const update = () => {
    // Zooming in shrinks the visible part too, and iOS may zoom in on a text field.
    const visible = Math.round(view.height * view.scale);
    if (root.clientHeight - visible < KEYBOARD_MIN) {
      if (shown) reset();
      return;
    }
    if (visible !== shown) {
      shown = visible;
      root.setAttribute('data-keyboard', '');
      root.style.setProperty('--visible-height', `${visible}px`);
    }
    // iOS slides the page after it reported the new size, or again while typing.
    if (window.scrollY > 0 || view.offsetTop > 0) window.scrollTo(0, 0);
  };
  const watch = () => {
    update();
    frame = performance.now() < until ? requestAnimationFrame(watch) : 0;
  };
  const settle = () => {
    until = performance.now() + SETTLE_MS;
    if (!frame) watch();
  };
  const sources: [EventTarget, string[]][] = [
    [view, ['resize', 'scroll']],
    [window, ['pageshow']],
    [document, ['focusin', 'focusout', 'input', 'click', 'visibilitychange']],
  ];
  for (const [source, names] of sources)
    for (const name of names) source.addEventListener(name, settle);
  settle();
  return () => {
    for (const [source, names] of sources)
      for (const name of names) source.removeEventListener(name, settle);
    cancelAnimationFrame(frame);
    reset();
  };
}

/** Whether this device is used by touch, so that typing brings up an on-screen keyboard. */
export const isTouch = () => matchMedia('(hover: none) and (pointer: coarse)').matches;

const nextFrame = () => new Promise(requestAnimationFrame);

/**
 * Scrolls a list to its end, even while it still glides from a swipe. iOS would otherwise go on
 * with the glide and ignore the new position. Only a list that cannot scroll stops gliding, and iOS
 * notices that when it draws the next frame. Not done with a mouse, where the scrollbar would blink.
 */
export async function scrollToEndOf(node: HTMLElement): Promise<void> {
  node.scrollTop = node.scrollHeight;
  if (!isTouch()) return;
  node.style.overflowY = 'hidden';
  await nextFrame();
  await nextFrame();
  // The glide may have moved it once more before it stopped.
  node.scrollTop = node.scrollHeight;
  node.style.overflowY = '';
}

/** Whether a finger here can scroll something smaller than the page, such as the list of chats. */
function canScroll(target: Element): boolean {
  for (
    let node: Element | null = target;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(node);
    if (/auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight) return true;
    if (/auto|scroll/.test(overflowX) && node.scrollWidth > node.clientWidth) return true;
  }
  return false;
}

/**
 * Keeps the page itself still under fingers, as in an installed app: no zooming, and only lists
 * that are longer than their space scroll. `touch-action` in app.css asks for most of this, but
 * iOS still lets the whole page be dragged around, and may zoom it. Returns a function that stops
 * this.
 */
export function holdPageStill(): () => void {
  if (!isTouch()) return () => {};
  const stop = (event: Event) => event.preventDefault();
  const move = (event: TouchEvent) => {
    const { target } = event;
    if (!event.cancelable || !(target instanceof Element)) return;
    // Moving the cursor in a text, or the position in a video, is not scrolling.
    const inUse = target === document.activeElement && target.matches('input, textarea');
    if (event.touches.length === 1 && (inUse || target.matches('video') || canScroll(target)))
      return;
    event.preventDefault();
  };
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('gesturestart', stop);
  return () => {
    document.removeEventListener('touchmove', move);
    document.removeEventListener('gesturestart', stop);
  };
}
