import type { Attachment } from 'svelte/attachments';

const HOLD_MS = 450;
/** A finger that moves less than this is still. */
const STILL = 10;
/** How far to the right a message must be pulled to answer it. */
export const REPLY_AT = 56;

/**
 * For fingers only: holding a message opens its options, and pulling it to the right answers it.
 * A mouse uses the button next to the message, which exists for everyone.
 */
export function messageGestures(handlers: {
  onhold: () => void;
  onreply: () => void;
}): Attachment<HTMLElement> {
  return (node) => {
    let start: { id: number; x: number; y: number } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pulled = 0;
    let used = false;

    const reset = () => {
      clearTimeout(timer);
      start = null;
      pulled = 0;
      node.style.translate = '';
      node.removeAttribute('data-reply');
    };
    const down = (event: PointerEvent) => {
      reset();
      used = false;
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      start = { id: event.pointerId, x: event.clientX, y: event.clientY };
      timer = setTimeout(() => {
        used = true;
        reset();
        handlers.onhold();
      }, HOLD_MS);
    };
    const move = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const [x, y] = [event.clientX - start.x, event.clientY - start.y];
      if (!pulled && Math.hypot(x, y) < STILL) return;
      clearTimeout(timer);
      if (!pulled && (x < 0 || Math.abs(y) > x)) return reset();
      used = true;
      pulled = Math.max(1, Math.min(x, REPLY_AT * 1.3));
      node.style.translate = `${pulled}px`;
      node.toggleAttribute('data-reply', pulled >= REPLY_AT);
    };
    const up = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.id) return;
      const answer = pulled >= REPLY_AT;
      reset();
      if (answer) handlers.onreply();
    };
    /** Lifting the finger afterwards must not also open the photo below it. */
    const click = (event: MouseEvent) => {
      if (!used) return;
      used = false;
      event.preventDefault();
      event.stopPropagation();
    };
    /** Android's own menu for pictures and text. */
    const menu = (event: Event) => {
      if (start || used) event.preventDefault();
    };
    node.addEventListener('pointerdown', down);
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', up);
    node.addEventListener('pointercancel', reset);
    node.addEventListener('click', click, true);
    node.addEventListener('contextmenu', menu);
    return () => {
      reset();
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', reset);
      node.removeEventListener('click', click, true);
      node.removeEventListener('contextmenu', menu);
    };
  };
}
