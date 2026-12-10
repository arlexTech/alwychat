<script lang="ts">
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import { tr } from "$lib/i18n/index.svelte";
  import { DEFAULT_REACTIONS, reactionChoices } from "$lib/stores/reactions.svelte";
  import EmojiPicker from "./EmojiPicker.svelte";
  import Page from "./Page.svelte";

  /** The reactions offered first under a message: for everywhere, or for one chat (`roomId`). */
  let { roomId = null, onClose }: { roomId?: string | null; onClose: () => void } = $props();

  const own = $derived(roomId ? reactionChoices.chatChoice(roomId) : reactionChoices.own);
  const list = $derived(roomId ? reactionChoices.for(roomId) : reactionChoices.general);
  /** The place being changed. */
  let slot = $state(0);
  let error = $state("");

  function save(next: string[] | null) {
    error = "";
    const done = roomId ? reactionChoices.setChat(roomId, next) : reactionChoices.setGeneral(next);
    done.catch((e) => (error = String(e)));
  }

  /** Put `emoji` in the chosen place; one already in the list swaps places with it. */
  function pick(emoji: string) {
    const next = [...list];
    const at = next.indexOf(emoji);
    if (at === slot) return;
    if (at >= 0) next[at] = next[slot];
    next[slot] = emoji;
    save(next);
    slot = (slot + 1) % next.length;
  }
</script>

<Page title={tr("Reactions")} {onClose}>
  <p class="m-hint">
    {#if !roomId}
      {tr("The reactions offered first under a message. Tap one, then choose what replaces it.")}
    {:else if own}
      {tr("This chat has its own reactions. Tap one, then choose what replaces it.")}
    {:else}
      {tr("This chat uses your general reactions. Change one to give this chat its own.")}
    {/if}
  </p>
  <div class="slots" role="radiogroup" aria-label={tr("Reactions")}>
    {#each list as emoji, i (i)}
      <button role="radio" aria-checked={slot === i} class:on={slot === i} onclick={() => (slot = i)}>{emoji}</button>
    {/each}
  </div>
  <button class="reset" disabled={!own} onclick={() => save(null)}>
    <RotateCcw size={16} />{roomId ? tr("Use my general reactions") : tr("Reset to default")}
  </button>
  {#if !roomId && !own}<p class="m-hint">{DEFAULT_REACTIONS.join(" ")} · {tr("the default")}</p>{/if}
  {#if error}<p class="m-error">{error}</p>{/if}
  <div class="picker"><EmojiPicker onPick={pick} /></div>
</Page>

<style>
  .slots {
    display: flex;
    justify-content: center;
    gap: 8px;
    margin: 14px 0 10px;
  }
  .slots button {
    flex: 0 1 52px;
    aspect-ratio: 1;
    min-width: 0;
    padding: 0;
    border: 2px solid transparent;
    border-radius: 50%;
    background: var(--surface);
    font-size: 1.6rem;
    cursor: pointer;
    transition: transform 0.12s;
  }
  .slots button.on {
    border-color: var(--accent-a);
    transform: scale(1.08);
  }
  .reset {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 auto 12px;
    padding: 8px 14px;
    border: 0;
    border-radius: 999px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .reset:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .picker {
    display: flex;
    justify-content: center;
  }
</style>
