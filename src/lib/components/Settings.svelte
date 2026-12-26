<!--
@component
Who is logged in, the settings of this device, and which Connect this is.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { api, errorText } from '../api.ts';
  import { notifications } from '../notifications.svelte.ts';
  import Avatar from './Avatar.svelte';
  import Devices from './Devices.svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';

  const SOURCE = 'https://github.com/connorpink/immich-connect';

  let {
    name,
    immichUserId,
    version,
    onlogout,
    onclose,
  }: {
    name: string;
    immichUserId: string;
    version: string;
    onlogout: () => void;
    onclose: () => void;
  } = $props();
  let email = $state('');
  let error = $state('');
  let copied = $state(false);
  let showDevices = $state(false);
  const address = $derived(page.url.origin);

  // Nothing depends on the email address, so without Immich it is only left out.
  onMount(() =>
    api.profile().then(
      (profile) => void (email = profile.email),
      () => {},
    ),
  );

  async function switchNotifications() {
    error = '';
    try {
      await (notifications.state === 'on' ? notifications.turnOff() : notifications.turnOn());
    } catch (cause) {
      error = errorText(cause);
    }
  }

  async function copyAddress() {
    error = '';
    try {
      await navigator.clipboard.writeText(address);
      copied = true;
    } catch {
      error = 'The address could not be copied';
    }
  }

  const notificationText = $derived(
    {
      on: 'On for this device',
      off: 'Off for this device',
      blocked: 'Blocked in this device’s own settings',
      unsupported:
        'Not available in this browser. On an iPhone, add Connect to the home screen first.',
    }[notifications.state],
  );
</script>

<Modal title="Settings" {onclose}>
  <div class="profile">
    <Avatar {immichUserId} {name} size={64} />
    <div class="text">
      <strong>{name}</strong>
      {#if email}<span class="muted">{email}</span>{/if}
      <small class="muted">Your name and picture come from Immich. Change them there.</small>
    </div>
  </div>
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <ul>
    <li>
      <Icon name={notifications.state === 'on' ? 'bell' : 'bell-off'} />
      <span class="text">
        <span>Notifications</span>
        <small class="muted">{notificationText}</small>
      </span>
      {#if notifications.state === 'on' || notifications.state === 'off'}
        <button
          class="switch"
          role="switch"
          aria-label="Notifications on this device"
          aria-checked={notifications.state === 'on'}
          disabled={notifications.busy}
          onclick={switchNotifications}
        ></button>
      {/if}
    </li>
    <li>
      <button class="row" onclick={() => (showDevices = true)}>
        <Icon name="devices" />
        <span class="text">Signed-in devices</span>
        <Icon name="forward" />
      </button>
    </li>
    <li>
      <button class="row danger" onclick={onlogout}>
        <Icon name="logout" />
        <span class="text">Log out</span>
      </button>
    </li>
  </ul>

  <h3>About</h3>
  <dl>
    <div>
      <dt>Version</dt>
      <dd>{version}</dd>
    </div>
    <div>
      <dt>Web address</dt>
      <dd>{address}</dd>
      <dd class="action">
        <button
          class="icon-button"
          aria-label={copied ? 'Address copied' : 'Copy address'}
          onclick={copyAddress}
        >
          <Icon name={copied ? 'check' : 'copy'} />
        </button>
      </dd>
    </div>
    <div>
      <dt>Source code</dt>
      <!-- Without a referrer, GitHub does not learn the address of this server. -->
      <dd>
        <a href={SOURCE} target="_blank" rel="noopener noreferrer">
          {SOURCE.replace('https://', '')}
        </a>
      </dd>
    </div>
  </dl>
</Modal>

{#if showDevices}<Devices onclose={() => (showDevices = false)} />{/if}

<style>
  .profile {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 8px 8px 16px;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: grid;
    overflow-wrap: anywhere;
  }
  .profile strong {
    font-size: 1.15rem;
  }
  .error {
    padding: 0 8px 12px;
  }
  ul,
  dl {
    margin: 0;
    padding: 0 14px;
    list-style: none;
    border-radius: 14px;
    background: var(--panel);
  }
  li + li,
  dl div + div {
    border-top: 1px solid var(--line);
  }
  li,
  .row,
  dl div {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 56px;
    text-align: start;
  }
  li:not(:has(.row)) {
    padding: 8px 0;
  }
  .danger {
    color: var(--danger);
  }
  .switch {
    position: relative;
    flex: none;
    width: 52px;
    height: 32px;
    border-radius: 16px;
    background: var(--muted);
    transition: background 0.15s;
  }
  .switch::after {
    content: '';
    position: absolute;
    top: 4px;
    left: 4px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: #fff;
    transition: translate 0.15s;
  }
  .switch[aria-checked='true'] {
    background: var(--mine);
  }
  .switch[aria-checked='true']::after {
    translate: 20px;
  }
  h3 {
    margin: 22px 8px 8px;
    font-size: 0.92rem;
    color: var(--muted);
  }
  dt {
    flex: none;
    width: 6.5rem;
  }
  dd {
    flex: 1;
    min-width: 0;
    margin: 0;
    color: var(--muted);
    overflow-wrap: anywhere;
    user-select: text;
  }
  .action {
    flex: none;
  }
  /* The label goes above, so that an address fits on one line. */
  @media (max-width: 480px) {
    dl div {
      flex-wrap: wrap;
      gap: 0 14px;
      padding: 8px 0;
    }
    dt {
      width: 100%;
    }
  }
  a {
    display: inline-block;
    padding: 6px 0;
    color: var(--accent);
    text-decoration: underline;
  }
</style>
