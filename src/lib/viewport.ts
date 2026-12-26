/** Anything smaller is a browser bar sliding in, not a keyboard. */
const KEYBOARD_MIN = 120;

/**
 * Keeps the app above the on-screen keyboard. Android shrinks the page by itself (see the viewport
 * tag in app.html). iOS slides it up instead, which would push the top of the chat off the screen.
 * Returns a function that stops this.
 */
export function followKeyboard(): () => void {
  const view = window.visualViewport;
  if (!view) return () => {};
  const root = document.documentElement;
  const reset = () => {
    root.removeAttribute('data-keyboard');
    root.style.removeProperty('--visible-height');
  };
  const update = () => {
    // Zooming in shrinks the visible part too.
    if (view.scale > 1.01) return;
    if (root.clientHeight - view.height < KEYBOARD_MIN) return reset();
    root.setAttribute('data-keyboard', '');
    root.style.setProperty('--visible-height', `${view.height}px`);
    window.scrollTo(0, 0);
  };
  view.addEventListener('resize', update);
  return () => {
    view.removeEventListener('resize', update);
    reset();
  };
}

/** Whether this device is used by touch, so that typing brings up an on-screen keyboard. */
export const isTouch = () => matchMedia('(hover: none) and (pointer: coarse)').matches;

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
