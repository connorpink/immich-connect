<!--
@component
All emojis, to react with one. The list is only loaded when this opens.
-->
<script lang="ts">
  import { isEmoji } from '../contracts.ts';
  import Modal from './Modal.svelte';

  let { onpick, onclose }: { onpick: (emoji: string) => void; onclose: () => void } = $props();

  type Group = { name: string; emojis: string[][] };
  let groups = $state.raw<Group[]>([]);
  let error = $state('');
  let query = $state('');

  const wanted = $derived(query.trim().toLowerCase());
  /** Emojis with a word that starts like each one typed. An emoji can also be typed or pasted. */
  const shown = $derived.by(() => {
    if (!wanted) return groups;
    if (isEmoji(wanted)) return [{ name: 'Your emoji', emojis: [[wanted, wanted]] }];
    const typed = wanted.split(/\s+/);
    const fits = ([, label, words]: string[]) => {
      const known = `${label} ${words}`.toLowerCase().split(/[\s:]+/);
      return typed.every((start) => known.some((word) => word.startsWith(start)));
    };
    return groups
      .map(({ name, emojis }) => ({ name, emojis: emojis.filter(fits) }))
      .filter(({ emojis }) => emojis.length);
  });

  $effect(() => {
    import('../emojis.json').then(
      (list) => (groups = list.default),
      () => (error = 'The emojis could not be loaded. Check your connection and try again.'),
    );
  });
</script>

<Modal title="Choose a reaction" {onclose}>
  <input
    type="search"
    aria-label="Search emojis"
    placeholder="Search emojis"
    autocomplete="off"
    maxlength="50"
    bind:value={query}
  />
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#each shown as { name, emojis } (name)}
    <section>
      <h3 class="muted">{name}</h3>
      <div class="emojis">
        {#each emojis as [emoji, label] (emoji)}
          <button aria-label={label} title={label} onclick={() => onpick(emoji!)}>{emoji}</button>
        {/each}
      </div>
    </section>
  {/each}
  <p class="muted none" role="status">
    {wanted && groups.length && !shown.length ? `Nothing found for “${query.trim()}”` : ''}
  </p>
</Modal>

<style>
  input {
    width: 100%;
  }
  /* Only what is on the screen is drawn, because there are almost 2000. */
  section {
    content-visibility: auto;
    contain-intrinsic-height: auto 900px;
  }
  h3 {
    margin: 14px 4px 4px;
    font-size: 0.85rem;
  }
  .emojis {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
  }
  button {
    height: 48px;
    border-radius: 12px;
    font-size: 1.75rem;
    line-height: 1;
  }
  button:hover {
    background: var(--accent-soft);
  }
  .none {
    text-align: center;
  }
</style>
