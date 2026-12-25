import type { Attachment } from 'svelte/attachments';

/** Runs `load` when the element comes near the visible area. Used to fetch the next page. */
export const whenVisible =
  (load: () => void): Attachment =>
  (node) => {
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && load(), {
      rootMargin: '600px',
    });
    observer.observe(node);
    return () => observer.disconnect();
  };
