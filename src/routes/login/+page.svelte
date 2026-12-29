<!--
@component
Login with an Immich password or through its OIDC provider, whichever is turned on.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { asset, resolve } from '$app/paths';
  import { api, errorText } from '#lib/api.ts';
  import { forgetDrafts } from '#lib/drafts.svelte.ts';

  let { data } = $props();
  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  onMount(forgetDrafts);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = '';
    try {
      await api.login(email, password);
      await goto(resolve('/(app)'));
    } catch (cause) {
      error = errorText(cause);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Log in · Immich Connect</title></svelte:head>

<main>
  <div class="card">
    <img src={asset('icons/petals/icon.svg')} alt="" width="56" height="56" />
    <h1>Immich Connect</h1>
    <p class="muted">Use your Immich account.</p>

    {#if data.ssoFailed && !error}
      <p class="error" role="alert">
        Signing in did not work. Your account may not have access to Immich.
      </p>
    {/if}
    {#if !data.available}
      <p class="error" role="alert">Immich cannot be reached right now. Try again shortly.</p>
    {/if}

    {#if data.sso}
      <a class="button" href={resolve('/auth/oidc/start')} data-sveltekit-reload>{data.sso}</a>
    {/if}
    {#if data.sso && data.password}<div class="or muted">or</div>{/if}
    {#if data.password}
      <form onsubmit={submit}>
        <label>
          Email <input type="email" autocomplete="username" required bind:value={email} />
        </label>
        <label>
          Password
          <input type="password" autocomplete="current-password" required bind:value={password} />
        </label>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <button class={['button', { quiet: data.sso }]} disabled={busy}>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
      </form>
    {/if}
  </div>
</main>

<style>
  main {
    min-height: var(--app-height);
    display: grid;
    place-items: center;
    padding: 16px;
    background: var(--panel);
  }
  .card {
    width: min(380px, 100%);
    display: grid;
    gap: 14px;
    padding: 32px 28px;
    border: 1px solid var(--line);
    border-radius: 18px;
    background: var(--raised);
  }
  img {
    justify-self: center;
  }
  h1 {
    font-size: 1.4rem;
    text-align: center;
  }
  h1 + p,
  .or {
    text-align: center;
  }
  form {
    display: grid;
    gap: 14px;
  }
  label {
    display: grid;
    gap: 4px;
    font-size: 0.9rem;
  }
</style>
