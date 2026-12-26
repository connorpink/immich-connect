<!--
@component
What can be done with one message, with the reactions on top.
-->
<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { REACTIONS, type Message, type ReactionEmoji } from '../contracts.ts';
  import Menu from './Menu.svelte';

  let {
    message,
    me,
    onreact,
    ...menu
  }: {
    message: Message;
    me: string;
    onreact: (emoji: ReactionEmoji | null) => void;
  } & Pick<ComponentProps<typeof Menu>, 'near' | 'actions' | 'onclose'> = $props();

  const emojis = Object.entries(REACTIONS) as [ReactionEmoji, string][];
  const mine = $derived(message.reactions.find(({ userId }) => userId === me)?.emoji);
</script>

<Menu label="Message options" {...menu}>
  {#snippet children(choose)}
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
  {/snippet}
</Menu>

<style>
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
  .emojis button:hover {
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
  @media (max-width: 720px) {
    .emojis button {
      height: 52px;
      font-size: 1.75rem;
    }
  }
</style>
