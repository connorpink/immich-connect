<!--
@component
A list of people. Picks one with `onpick`, or collects several in `chosen`.
-->
<script lang="ts">
  import { api, errorText } from '../api.ts';
  import type { Person } from '../contracts.ts';
  import Avatar from './Avatar.svelte';
  import Icon from './Icon.svelte';

  let {
    chosen = $bindable(),
    exclude = [],
    onpick,
  }: {
    chosen: string[];
    /** Immich IDs of people not to offer. */
    exclude?: string[];
    /** When given, choosing one person is enough. */
    onpick?: (person: Person) => void;
  } = $props();

  let people = $state.raw<Person[] | null>(null);
  let find = $state('');
  let error = $state('');

  const offered = $derived(
    people?.filter(
      ({ id, name }) =>
        !exclude.includes(id) && name.toLowerCase().includes(find.trim().toLowerCase()),
    ) ?? [],
  );

  api.people().then(
    (result) => (people = result),
    (cause) => (error = errorText(cause)),
  );

  const toggle = (id: string) =>
    (chosen = chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);
</script>

{#if error}<p class="error" role="alert">{error}</p>{/if}
{#if people === null && !error}
  <p class="muted">Loading people…</p>
{:else if people?.length === 0}
  <p class="muted">No one to show. Your Immich server may keep its user list private.</p>
{:else if people && people.length > 8}
  <input type="search" placeholder="Find someone" bind:value={find} />
{/if}
{#if people?.length && offered.length === 0}
  <p class="muted">{find ? 'No one by that name.' : 'Everyone is already here.'}</p>
{/if}
{#each offered as person (person.id)}
  <button
    class="person"
    aria-pressed={onpick ? undefined : chosen.includes(person.id)}
    onclick={() => (onpick ? onpick(person) : toggle(person.id))}
  >
    <Avatar immichUserId={person.id} name={person.name} />
    <span>{person.name}</span>
    {#if chosen.includes(person.id)}<Icon name="check" />{/if}
  </button>
{/each}

<style>
  input {
    width: 100%;
    margin-bottom: 8px;
  }
  .person {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 10px;
    border-radius: 12px;
    text-align: start;
  }
  .person span {
    flex: 1;
  }
  .person:hover,
  .person[aria-pressed='true'] {
    background: var(--accent-soft);
  }
</style>
