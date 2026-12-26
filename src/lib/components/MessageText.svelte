<!--
@component
The text of a message, with web addresses that can be opened. They open outside of Connect, and the
other site does not learn where the click came from.
-->
<script lang="ts">
  import { splitLinks } from '../links.ts';

  let { text }: { text: string } = $props();
</script>

<!-- prettier-ignore -->
{#each splitLinks(text) as part, i (i)}{#if part.href}<a href={part.href} target="_blank" rel="external noopener noreferrer nofollow">{part.text}</a>{:else}{part.text}{/if}{/each}

<style>
  a {
    text-decoration: underline;
    text-underline-offset: 2px;
  }
</style>
