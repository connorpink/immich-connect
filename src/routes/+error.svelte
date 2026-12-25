<script lang="ts">
  import { page } from '$app/state';
</script>

<main>
  <h1>{page.status}</h1>
  <p>{page.error?.message}</p>
  <a class="button" href="/">Back to chats</a>
</main>

<style>
  main {
    min-height: var(--app-height);
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 12px;
  }
</style>
