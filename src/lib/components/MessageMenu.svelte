<!--
@component
What can be done with one message, with the reactions on top.
-->
<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { REACTIONS, type Message } from '../contracts.ts';
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';

  let {
    message,
    me,
    onreact,
    onmore,
    ...menu
  }: {
    message: Message;
    me: string;
    onreact: (emoji: string | null) => void;
    /** To choose from all emojis. */
    onmore: () => void;
  } & Pick<ComponentProps<typeof Menu>, 'near' | 'actions' | 'onclose'> = $props();

  const usual: [emoji: string, label: string][] = Object.entries(REACTIONS);
  const mine = $derived(message.reactions.find(({ userId }) => userId === me)?.emoji);
  /** Any other reaction of mine takes the last place, so that it can be taken back here. */
  const emojis: typeof usual = $derived(
    !mine || mine in REACTIONS ? usual : [...usual.slice(0, -1), [mine, `Your reaction ${mine}`]],
  );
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
      <button class="more" aria-label="More emojis" onclick={() => choose(onmore)}>
        <Icon name="plus" />
      </button>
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
    grid-template-columns: repeat(8, 1fr);
  }
  .emojis button {
    height: 44px;
    border-radius: 12px;
    font-size: 1.5rem;
    line-height: 1;
  }
  .emojis .more {
    display: grid;
    place-items: center;
    color: var(--muted);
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
