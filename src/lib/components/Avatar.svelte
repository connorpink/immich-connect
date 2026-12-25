<script lang="ts">
  let {
    immichUserId,
    name,
    size = 44,
  }: { immichUserId: string; name: string; size?: number } = $props();
  let failed = $state(false);
  const hue = $derived([...immichUserId].reduce((sum, c) => sum + c.charCodeAt(0) * 7, 0) % 360);
</script>

<span class="avatar" style:--size="{size}px" style:--hue={hue} aria-hidden="true">
  {name.slice(0, 1).toUpperCase()}
  {#if !failed}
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
