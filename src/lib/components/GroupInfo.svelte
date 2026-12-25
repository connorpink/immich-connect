<!--
@component
Members and name of a group, with adding, removing and leaving.
-->
<script lang="ts">
  import { getContext } from 'svelte';
  import { api, errorText } from '../api.ts';
  import type { Chat } from '../chat.svelte.ts';
  import { MAX_TITLE_LENGTH, type Conversation } from '../contracts.ts';
  import Avatar from './Avatar.svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import PeopleChooser from './PeopleChooser.svelte';

  let { conversation, onclose }: { conversation: Conversation; onclose: () => void } = $props();
  const chat = getContext<Chat>('chat');
  // svelte-ignore state_referenced_locally
  let title = $state(conversation.title ?? '');
  let adding = $state(false);
  let chosen = $state.raw<string[]>([]);
  let error = $state('');
  let busy = $state(false);

  const runs = $derived(conversation.ownerId === chat.me.id);

  async function change(action: () => Promise<unknown>) {
    busy = true;
    error = '';
    try {
      await action();
      await chat.refresh();
      return true;
    } catch (cause) {
      error = errorText(cause);
      return false;
    } finally {
      busy = false;
    }
  }

  async function leave() {
    if (!confirm('Leave this group? You will no longer see its messages. Yours stay in it.'))
      return;
    await change(() => api.removeMember(conversation.id, chat.me.id));
  }

  async function remove(id: string, name: string) {
    if (confirm(`Remove ${name} from this group?`))
      await change(() => api.removeMember(conversation.id, id));
  }

  async function add() {
    if (!(await change(() => api.addMembers(conversation.id, chosen)))) return;
    adding = false;
    chosen = [];
  }
</script>

<Modal title={adding ? 'Add people' : 'Group'} {onclose}>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if adding}
    <p class="muted">They will see only what is sent from now on.</p>
    <PeopleChooser
      bind:chosen
      exclude={conversation.members.map((member) => member.immichUserId)}
    />
  {:else}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        void change(() => api.renameGroup(conversation.id, title));
      }}
    >
      <label>
        Group name
        <input maxlength={MAX_TITLE_LENGTH} bind:value={title} />
      </label>
      <button class="button quiet" disabled={busy || title.trim() === (conversation.title ?? '')}>
        Rename
      </button>
    </form>
    <h3>{conversation.members.length} people</h3>
    <ul>
      {#each conversation.members as member (member.id)}
        <li>
          <Avatar immichUserId={member.immichUserId} name={member.name} size={36} />
          <span>{member.id === chat.me.id ? 'You' : member.name}</span>
          {#if member.id === conversation.ownerId}<small class="muted">runs this group</small>{/if}
          {#if runs && member.id !== chat.me.id}
            <button
              class="icon-button"
              aria-label="Remove {member.name}"
              disabled={busy}
              onclick={() => remove(member.id, member.name)}
            >
              <Icon name="close" size={18} />
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#snippet footer()}
    <div class="actions">
      {#if adding}
        <button class="button quiet" onclick={() => (adding = false)}>Back</button>
        <button class="button" disabled={busy || chosen.length === 0} onclick={add}>Add</button>
      {:else}
        <button class="button quiet" disabled={busy} onclick={leave}>Leave group</button>
        <button class="button" onclick={() => (adding = true)}>Add people</button>
      {/if}
    </div>
  {/snippet}
</Modal>

<style>
  form {
    display: flex;
    align-items: end;
    gap: 8px;
  }
  label {
    flex: 1;
    display: grid;
    gap: 4px;
    font-size: 0.9rem;
  }
  input {
    min-width: 0;
    width: 100%;
  }
  h3 {
    margin: 18px 0 6px;
    font-size: 1rem;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 52px;
  }
  li span {
    flex: 1;
  }
  .actions {
    display: flex;
    justify-content: space-between;
  }
</style>
