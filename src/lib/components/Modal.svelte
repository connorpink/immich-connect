<!--
@component
The window used by every dialog except Lightbox. Built on `<dialog>`, which handles focus and the Escape key.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  let {
    title,
    wide = false,
    onclose,
    children,
    footer,
  }: {
    title: string;
    wide?: boolean;
    onclose: () => void;
    children: Snippet;
    footer?: Snippet;
  } = $props();
  let dialog: HTMLDialogElement;
  $effect(() => dialog.showModal());
</script>

<dialog
  bind:this={dialog}
  class={{ wide }}
  {onclose}
  aria-label={title}
  onclick={(event) => event.target === dialog && dialog.close()}
>
  <div class="frame">
    <header>
      <h2>{title}</h2>
      <button class="icon-button" aria-label="Close" onclick={() => dialog.close()}>
        <Icon name="close" />
      </button>
    </header>
    <div class="content">{@render children()}</div>
    {#if footer}<footer>{@render footer()}</footer>{/if}
  </div>
</dialog>

<style>
  dialog {
    width: min(640px, 100vw);
    max-width: none;
    height: min(720px, 100dvh);
    max-height: none;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 18px;
    background: var(--raised);
  }
  .wide {
    width: min(960px, 94vw);
    height: min(860px, 92dvh);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.5);
  }
  .frame {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 10px 10px 20px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    font-size: 1.05rem;
  }
  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 12px;
  }
  footer:not(:has(*)) {
    display: none;
  }
  footer {
    padding: 12px 20px;
    border-top: 1px solid var(--line);
  }
  @media (max-width: 640px) {
    dialog,
    .wide {
      width: 100vw;
      height: var(--visible-height, 100dvh);
      margin: 0;
      padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
      border: 0;
      border-radius: 0;
    }
    footer {
      padding-bottom: max(12px, var(--safe-bottom));
    }
  }
</style>
