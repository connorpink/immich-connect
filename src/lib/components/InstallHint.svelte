<!--
@component
Offers to put Connect on the home screen. Shows nothing where that is not possible, or once it was
dismissed.
-->
<script lang="ts">
  import { install } from '../install.svelte.ts';
  import Hint from './Hint.svelte';
</script>

{#if install.way}
  <Hint label="Install Connect" ondismiss={() => install.dismiss()}>
    {#if install.way === 'button'}
      <span>Use Connect like an app</span>
      <button class="button" onclick={() => install.start()}>Install</button>
    {:else}
      <span> To install Connect and get notifications, tap Share, then “Add to Home Screen”. </span>
    {/if}
  </Hint>
{/if}
