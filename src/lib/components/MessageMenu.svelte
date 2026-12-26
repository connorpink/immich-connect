<!--
@component
What can be done with one message. Opens next to it, or at the bottom of a phone's screen.
-->
<script lang="ts">
  import { REACTIONS, type Message, type ReactionEmoji } from '../contracts.ts';
  import Icon, { type IconName } from './Icon.svelte';

  let {
    message,
    me,
    near,
    actions,
    onreact,
    onclose,
  }: {
    message: Message;
    me: string;
    /** The button or message it was opened from. */
    near: DOMRect;
    actions: { label: string; icon: IconName; danger?: boolean; run: () => void }[];
    onreact: (emoji: ReactionEmoji | null) => void;
    onclose: () => void;
  } = $props();

  const emojis = Object.entries(REACTIONS) as [ReactionEmoji, string][];
  const mine = $derived(message.reactions.find(({ userId }) => userId === me)?.emoji);
  let dialog: HTMLDialogElement;
  let place = $state({ left: 0, top: 0 });
  /** The finger that opened this by holding is still down. Lifting it must not press anything. */
  let pressed = false;

  $effect(() => {
    dialog.showModal();
    // Otherwise the first reaction gets it, and looks chosen.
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
  aria-label="Message options"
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
    <div class="emojis" role="group" aria-label="React">
      {#each emojis as [emoji, label] (emoji)}
        <button
          aria-label={label}
          aria-pressed={mine === emoji}
          onclick={() => choose(() => onreact(mine === emoji ? null : emoji))}
        >
          {emoji}
        </button>
      {/each}
    </div>
    {#if message.reactions.length}
      <ul aria-label="Reactions">
        {#each message.reactions as { userId, name, emoji } (userId)}
          <li>{emoji} {userId === me ? 'You' : name}</li>
        {/each}
      </ul>
    {/if}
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
  .emojis {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
  }
  .emojis button {
    height: 44px;
    border-radius: 12px;
    font-size: 1.5rem;
    line-height: 1;
  }
  .emojis button[aria-pressed='true'],
  button:hover {
    background: var(--accent-soft);
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    max-height: 120px;
    margin: 0;
    padding: 6px 10px;
    overflow-y: auto;
    list-style: none;
    font-size: 0.9rem;
    color: var(--muted);
  }
  li {
    overflow-wrap: anywhere;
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
    .emojis button {
      height: 52px;
      font-size: 1.75rem;
    }
  }
</style>
