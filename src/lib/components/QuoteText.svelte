<!--
@component
The message that a reply is about, in short: who wrote it, the start of it and its first photo.
-->
<script lang="ts">
  import type { Quote } from '../contracts.ts';

  let { quote, me }: { quote: Quote; me: string } = $props();
  let gone = $state(false);
  const text = $derived(
    quote.unsent
      ? 'Message unsent'
      : (quote.photoIndex === null && quote.body) ||
          (quote.photo?.kind === 'video' ? 'Video' : 'Photo'),
  );
</script>

<span class="quote">
  <span class="text">
    <strong>{quote.senderId === me ? 'You' : quote.senderName}</strong>
    <span class="body">{text}</span>
  </span>
  {#if quote.photo && !gone}
    <img src="/api/v1/media/{quote.photo.id}/thumbnail" alt="" onerror={() => (gone = true)} />
  {/if}
</span>

<style>
  .quote {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 5px 10px;
    border-inline-start: 3px solid var(--accent);
    border-radius: 8px;
    background: var(--accent-soft);
    text-align: start;
    font-size: 0.85rem;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: grid;
  }
  strong,
  .body {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  img {
    flex: none;
    width: 36px;
    height: 36px;
    object-fit: cover;
    border-radius: 6px;
  }
</style>
