<!--
@component
Suggests turning on notifications, until that is done or dismissed.
-->
<script lang="ts">
  import { notifications } from '../notifications.svelte.ts';
  import Hint from './Hint.svelte';

  let { onturnon }: { onturnon: () => void } = $props();
</script>

{#if notifications.suggest}
  <Hint label="Notifications" ondismiss={() => notifications.dismiss()}>
    <span>Get notified about new messages</span>
    <button class="button" disabled={notifications.busy} onclick={onturnon}>Turn on</button>
  </Hint>
{/if}
