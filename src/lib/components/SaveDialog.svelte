<!--
@component
Puts photos from a message into the user's own Immich, a few at a time: others' photos are copied,
their own only join an album. Closing it stops after the ones in progress.
-->
<script lang="ts">
  import { api, errorText } from '../api.ts';
  import type { Album } from '../contracts.ts';
  import Modal from './Modal.svelte';

  let {
    load,
    copies,
    own,
    ondone,
    onclose,
  }: {
    load: () => Promise<{ id: string; own: boolean }[]>;
    copies: number;
    /** How many already belong to this person. */
    own: number;
    /** When it has finished, but still shows the result. */
    ondone?: () => void;
    onclose: () => void;
  } = $props();

  const AT_ONCE = 3;
  const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;
  let albums = $state.raw<Album[] | null>(null);
  // Their own photos are in the library already, so without an album there would be nothing to do.
  // svelte-ignore state_referenced_locally
  let where = $state(copies ? '' : null) as string | null;
  /** The chosen album, for the result. */
  let albumName = $state('');
  const count = $derived(where ? copies + own : copies);
  let newName = $state('');
  let error = $state('');
  let saving = $state(false);
  let done = $state(0);
  let stopped = false;
  let result = $state.raw<{
    saved: number;
    already: number;
    trashed: number;
    added: number;
    failed: number;
  } | null>(null);

  api.libraryAlbums().then(
    (all) => (albums = all.filter((album) => album.own)),
    (cause) => (error = errorText(cause)),
  );

  async function save() {
    saving = true;
    error = '';
    done = 0;
    const totals = { saved: 0, already: 0, trashed: 0, added: 0, failed: 0 };
    try {
      const albumId = where === 'new' ? await api.createAlbum(newName) : where || undefined;
      if (where === 'new') {
        // Trying again must not create a second album.
        const { id, name } = { id: albumId!, name: newName };
        albums = [
          { id, name, count: 0, coverId: null, shared: false, own: true },
          ...(albums ?? []),
        ];
        where = id;
      }
      albumName = albums?.find(({ id }) => id === albumId)?.name ?? '';
      const waiting = (await load()).filter((photo) => albumId || !photo.own);
      const work = async () => {
        for (let next = waiting.shift(); next && !stopped; next = waiting.shift()) {
          try {
            totals[await api.savePhoto(next.id, albumId)]++;
          } catch (cause) {
            totals.failed++;
            error = errorText(cause);
          }
          done++;
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, work));
      result = totals;
      ondone?.();
    } catch (cause) {
      error = errorText(cause);
    } finally {
      saving = false;
    }
  }
</script>

<Modal
  title={copies ? 'Save to my Immich' : 'Add to an album'}
  onclose={() => {
    stopped = true;
    onclose();
  }}
>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if result}
    <div role="status">
      {#if result.saved}<p>Saved {items(result.saved)} to your library.</p>{/if}
      {#if result.already}<p>{items(result.already)} already in your library.</p>{/if}
      {#if result.added}<p>Added {items(result.added)} to “{albumName}”.</p>{/if}
      {#if result.trashed}
        <p>{items(result.trashed)} in your Immich trash. Restore them there to keep them.</p>
      {/if}
      {#if result.failed}<p>{items(result.failed)} could not be saved.</p>{/if}
    </div>
  {:else if saving}
    <p role="status">Saving {done} of {count}…</p>
    <progress value={done} max={count}></progress>
    <p class="muted">Keep this open until it is finished.</p>
  {:else}
    {#if copies}
      <p>
        {copies === 1
          ? 'Copies the original to your own library. It stays there even if the message is unsent.'
          : `Copies ${copies} originals to your own library. They stay there even if the message is unsent.`}
      </p>
    {/if}
    {#if own && copies}
      <p>{items(own)} of yours only {own === 1 ? 'joins' : 'join'} the album you choose.</p>
    {:else if own}
      <p>{own === 1 ? 'This photo is' : `These ${own} are`} already in your library.</p>
    {/if}
    <fieldset>
      <legend>{copies ? 'Also add to an album' : 'Album'}</legend>
      {#if copies}
        <label><input type="radio" name="album" value="" bind:group={where} /> No album</label>
      {/if}
      <label><input type="radio" name="album" value="new" bind:group={where} /> New album</label>
      {#if where === 'new'}
        <input
          aria-label="Album name"
          placeholder="Album name"
          maxlength="200"
          bind:value={newName}
        />
      {/if}
      {#each albums ?? [] as album (album.id)}
        <label>
          <input type="radio" name="album" value={album.id} bind:group={where} />
          {album.name}
          {#if album.shared}<small class="muted">shared with others</small>{/if}
        </label>
      {/each}
    </fieldset>
  {/if}
  {#snippet footer()}
    {#if result}
      <button class="button" onclick={onclose}>Done</button>
    {:else}
      <button
        class="button"
        disabled={saving || where === null || (where === 'new' && !newName.trim())}
        onclick={save}
      >
        {copies ? 'Save' : 'Add'}
      </button>
    {/if}
  {/snippet}
</Modal>

<style>
  fieldset {
    margin: 16px 0 0;
    padding: 0;
    border: 0;
    display: grid;
  }
  legend {
    padding: 0 0 6px;
    font-weight: 600;
  }
  label {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
  }
  input[type='radio'] {
    width: 18px;
    height: 18px;
    min-height: 0;
    accent-color: var(--mine);
  }
  progress {
    width: 100%;
    margin: 10px 0;
    accent-color: var(--mine);
  }
</style>
