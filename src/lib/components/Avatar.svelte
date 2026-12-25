<!--
@component
Profile picture, or the first letter of the name on a color of its own.
-->
<script lang="ts">
  import Icon from './Icon.svelte';

  let {
    immichUserId = '',
    name,
    size = 44,
    group = false,
  }: { immichUserId?: string; name: string; size?: number; group?: boolean } = $props();
  let failed = $state(false);
  const hue = $derived(
    [...(immichUserId || name)].reduce((sum, c) => sum + c.charCodeAt(0) * 7, 0) % 360,
  );
</script>

<span class="avatar" style:--size="{size}px" style:--hue={hue} aria-hidden="true">
  {#if group}<Icon name="group" size={size * 0.55} />{:else}{name.slice(0, 1).toUpperCase()}{/if}
  {#if !failed && !group}
    <img src="/api/v1/people/{immichUserId}/avatar" alt="" onerror={() => (failed = true)} />
  {/if}
</span>

<style>
  .avatar {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    overflow: hidden;
    font-weight: 600;
    font-size: calc(var(--size) * 0.42);
    color: #fff;
    background: hsl(var(--hue) 45% 42%);
  }
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
