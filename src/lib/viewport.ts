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
