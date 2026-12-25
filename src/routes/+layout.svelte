<script lang="ts">
  import { onMount } from 'svelte';
  import '../app.css';
  import { install } from '#lib/install.svelte.ts';
  let { children } = $props();
  onMount(() => install.listen());
</script>

{@render children()}
