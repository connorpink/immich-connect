<!--
@component
Offers to put Connect on the home screen. Shows nothing where that is not possible, or once it was
dismissed.
-->
<script lang="ts">
  import { install } from '../install.svelte.ts';
  import Icon from './Icon.svelte';
</script>

{#if install.way}
  <section aria-label="Install Connect">
    {#if install.way === 'button'}
      <span>Use Connect like an app</span>
      <button class="button quiet" onclick={() => install.start()}>Install</button>
    {:else}
      <span>To install Connect, tap Share, then “Add to Home Screen”.</span>
    {/if}
    <button class="icon-button" aria-label="Do not show again" onclick={() => install.dismiss()}>
      <Icon name="close" size={18} />
    </button>
  </section>
{/if}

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
  span {
    flex: 1;
  }
  .button {
    background: var(--raised);
  }
</style>
