<!--
@component
Where this person is logged in, with a way to log out a device they no longer have.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { api, errorText } from '../api.ts';
  import type { Device } from '../contracts.ts';
  import { dayLabel, timeOfDay } from '../format.ts';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  let { onclose }: { onclose: () => void } = $props();
  let devices = $state.raw<Device[]>([]);
  let error = $state('');
  let busy = $state(false);

  async function load() {
    try {
      devices = await api.devices();
    } catch (cause) {
      error = errorText(cause);
    }
  }
  onMount(load);

  async function signOut(device: Device) {
    if (!confirm(`Sign out ${device.name}?`)) return;
    busy = true;
    error = '';
    try {
      await api.signOutDevice(device.id);
    } catch (cause) {
      error = errorText(cause);
    }
    await load();
    busy = false;
  }

  const when = (iso: string) => `${dayLabel(iso)}, ${timeOfDay(iso)}`;
</script>

<Modal title="Signed-in devices" {onclose}>
  <p class="muted">
    Signing one out ends Connect on it, and its notifications. The Immich app on it stays signed in.
  </p>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <ul>
    {#each devices as device (device.id)}
      <li>
        <Icon name="devices" />
        <span class="text">
          <strong>{device.name}</strong>
          <small class="muted">
            {device.current ? 'This device' : `Last used ${when(device.lastSeenAt)}`} · Signed in
            {when(device.signedInAt)}{device.notifications ? ' · Notifications on' : ''}
          </small>
        </span>
        {#if !device.current}
          <button
            class="button quiet"
            aria-label="Sign out {device.name}"
            disabled={busy}
            onclick={() => signOut(device)}
          >
            Sign out
          </button>
        {/if}
      </li>
    {/each}
  </ul>
</Modal>

<style>
  ul {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 0;
  }
  li + li {
    border-top: 1px solid var(--line);
  }
  .text {
    flex: 1;
    min-width: 0;
    display: grid;
  }
  .button {
    flex: none;
  }
</style>
