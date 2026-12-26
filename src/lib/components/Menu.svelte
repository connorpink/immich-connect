<!--
@component
A menu that opens next to a button or message, or at the bottom of a phone's screen.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon, { type IconName } from './Icon.svelte';

  let {
    label,
    near,
    actions,
    onclose,
    children,
  }: {
    label: string;
    /** The button or message it was opened from. */
    near: DOMRect;
    actions: { label: string; icon: IconName; danger?: boolean; run: () => void }[];
    onclose: () => void;
    /** Shown above the actions. Gets a function that closes the menu and then does something. */
    children?: Snippet<[choose: (run: () => void) => void]>;
  } = $props();

  let dialog: HTMLDialogElement;
  let place = $state({ left: 0, top: 0 });
  /** The finger that opened this by holding is still down. Lifting it must not press anything. */
  let pressed = false;

  $effect(() => {
    dialog.showModal();
    // Otherwise the first button gets it, and looks chosen.
    dialog.focus();
    const { offsetWidth: width, offsetHeight: height } = dialog;
    const inside = (wanted: number, size: number, room: number) =>
      Math.max(8, Math.min(wanted, room - size - 8));
    place = {
      left: inside(near.left + near.width / 2 - width / 2, width, innerWidth),
      top: inside(near.bottom + 4, height, innerHeight),
    };
  });

  /** Closes first, because closing gives the focus back to where it was. */
  function choose(run: () => void) {
    dialog.close();
    run();
  }
</script>

<dialog
  bind:this={dialog}
  tabindex="-1"
  aria-label={label}
  style:left="{place.left}px"
  style:top="{place.top}px"
  {onclose}
  onpointerdown={() => (pressed = true)}
  onclickcapture={(event) => {
    // Without a pointer it was a key or a screen reader.
    if (event.detail === 0 || pressed) return;
    event.stopPropagation();
  }}
  onclick={(event) => event.target === dialog && dialog.close()}
>
  <div class="frame">
    {@render children?.(choose)}
    {#each actions as { label, icon, danger, run } (label)}
      <button class={['action', { danger }]} onclick={() => choose(run)}>
        <Icon name={icon} />
        {label}
      </button>
    {/each}
  </div>
</dialog>

<style>
  dialog {
    position: fixed;
    width: 330px;
    max-width: none;
    max-height: calc(100dvh - 16px);
    margin: 0;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--raised);
    box-shadow: 0 8px 30px rgb(0 0 0 / 0.2);
    overscroll-behavior: contain;
    -webkit-user-select: none;
    user-select: none;
  }
  dialog:focus {
    outline: 0;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.25);
  }
  .frame {
    padding: 6px;
  }
  .action {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 48px;
    padding: 0 12px;
    border-radius: 10px;
  }
  .action:hover {
    background: var(--accent-soft);
  }
  .danger {
    color: var(--danger);
  }
  @media (max-width: 720px) {
    dialog {
      /* Beats the place worked out for wide screens. */
      inset: auto 0 0 !important;
      width: 100vw;
      border-width: 1px 0 0;
      border-radius: 18px 18px 0 0;
    }
    .frame {
      padding: 10px 10px max(10px, env(safe-area-inset-bottom, 0px));
    }
  }
</style>
