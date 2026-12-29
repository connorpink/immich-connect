<!--
@component
Starts a chat with one person, or a group with several.
-->
<script lang="ts">
  import { getContext } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { api, errorText } from '../api.ts';
  import type { Chat } from '../chat.svelte.ts';
  import { MAX_TITLE_LENGTH } from '../contracts.ts';
  import Modal from './Modal.svelte';
  import PeopleChooser from './PeopleChooser.svelte';

  let { onclose }: { onclose: () => void } = $props();
  const chat = getContext<Chat>('chat');
  let group = $state(false);
  let title = $state('');
  let chosen = $state.raw<string[]>([]);
  let error = $state('');
  let busy = $state(false);

  async function open(create: () => Promise<string>) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const id = await create();
      await chat.refresh();
      onclose();
      await goto(resolve('/(app)/c/[id]', { id }));
    } catch (cause) {
      error = errorText(cause);
      busy = false;
    }
  }
</script>

<Modal title={group ? 'New group' : 'New chat'} {onclose}>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if group}
    <label>
      Group name (optional)
      <input maxlength={MAX_TITLE_LENGTH} bind:value={title} />
    </label>
    <PeopleChooser bind:chosen />
  {:else}
    <button class="button quiet" onclick={() => (group = true)}>New group</button>
    <PeopleChooser chosen={[]} onpick={(person) => open(() => api.startConversation(person.id))} />
  {/if}
  {#snippet footer()}
    {#if group}
      <button
        class="button"
        disabled={busy || chosen.length === 0}
        onclick={() => open(() => api.createGroup(title, chosen))}
      >
        Create group{chosen.length ? ` with ${chosen.length}` : ''}
      </button>
    {/if}
  {/snippet}
</Modal>

<style>
  label {
    display: grid;
    gap: 4px;
    margin-bottom: 12px;
    font-size: 0.9rem;
  }
  .quiet {
    margin-bottom: 8px;
  }
</style>
