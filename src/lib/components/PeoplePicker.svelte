<script lang="ts">
  import { getContext } from 'svelte';
  import { goto } from '$app/navigation';
  import { api, errorText } from '../api.ts';
  import type { Chat } from '../chat.svelte.ts';
  import type { Person } from '../contracts.ts';
  import Avatar from './Avatar.svelte';
  import Modal from './Modal.svelte';

  let { onclose }: { onclose: () => void } = $props();
  const chat = getContext<Chat>('chat');
  let people = $state<Person[] | null>(null);
  let error = $state('');
  let busy = $state(false);

  api.people().then(
    (result) => (people = result),
    (cause) => (error = errorText(cause)),
  );

  async function open(person: Person) {
    busy = true;
    try {
      const id = await api.startConversation(person.id);
      await chat.refresh();
      onclose();
      await goto(`/c/${id}`);
    } catch (cause) {
      error = errorText(cause);
      busy = false;
    }
  }
</script>

<Modal title="New chat" {onclose}>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if people === null && !error}
    <p class="muted">Loading people…</p>
  {:else if people?.length === 0}
    <p class="muted">No one to show. Your Immich server may keep its user list private.</p>
  {/if}
  {#each people ?? [] as person (person.id)}
    <button class="person" disabled={busy} onclick={() => open(person)}>
      <Avatar immichUserId={person.id} name={person.name} />
      {person.name}
    </button>
  {/each}
</Modal>

<style>
  .person {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 10px;
    border-radius: 12px;
    text-align: start;
  }
  .person:hover {
    background: var(--accent-soft);
  }
</style>
