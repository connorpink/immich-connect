<script lang="ts">
  import { page } from '$app/state';
  import Thread from './Thread.svelte';
</script>

<!-- A fresh thread per chat, so drafts and scroll positions never mix. -->
{#key page.params.id}
  {#if page.params.id}<Thread id={page.params.id} />{/if}
{/key}
