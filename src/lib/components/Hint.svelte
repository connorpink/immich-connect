<!--
@component
A suggestion below the chat list that can be dismissed for good.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  let { label, ondismiss, children }: { label: string; ondismiss: () => void; children: Snippet } =
    $props();
</script>

<section aria-label={label}>
  {@render children()}
  <button class="icon-button" aria-label="Do not show again" onclick={ondismiss}>
    <Icon name="close" size={18} />
  </button>
</section>

<style>
  section {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 8px 12px;
    padding: 4px 4px 4px 14px;
    border-radius: 12px;
    font-size: 0.92rem;
    background: var(--accent-soft);
  }
  section > :global(span) {
    flex: 1;
  }
</style>
