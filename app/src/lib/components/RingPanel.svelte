<script lang="ts">
  // Ring someone into the call we're in (voice channel, group call), from the call view: only
  // their devices ring. Lists the chat's members who aren't in the call.
  import { tr, trn } from "$lib/i18n/index.svelte";
  import { onBack } from "$lib/back.svelte";
  import { fly } from "svelte/transition";
  import X from "@lucide/svelte/icons/x";
  import PhoneCall from "@lucide/svelte/icons/phone-call";
  import { call, type Invite } from "$lib/stores/call.svelte";
  import Avatar from "./Avatar.svelte";
  import { touchKeyboard } from "$lib/backend";

  let { onClose }: { onClose: () => void } = $props();
  $effect(() => onBack(onClose));

  let filter = $state("");
  let field = $state<HTMLInputElement>();
  // Computers: type right away. Touch: the keyboard would cover the list.
  $effect(() => {
    const el = field;
    if (!el || touchKeyboard) return;
    // After the frame: focused while the panel is still being put in place, it was lost.
    const id = requestAnimationFrame(() => el.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  });
  /** Lower case without accents: "éloïse" finds "Eloise". */
  const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const inCall = $derived(new Set(call.tiles.map((t) => t.userId)));
  const ringable = $derived(
    call.people.filter((m) => !m.is_me && !inCall.has(m.user_id)).sort((a, b) => a.name.localeCompare(b.name)),
  );
  // Every word typed must appear in the name or the user ID ("ma du" finds "Marie Dupont"). The
  // server part only counts once a ":" is typed: everyone here usually shares it.
  const words = $derived(fold(filter).split(/\s+/).filter(Boolean));
  const people = $derived(
    words.length
      ? ringable.filter((m) => {
          const id = filter.includes(":") ? m.user_id : m.user_id.split(":")[0];
          const text = fold(`${m.name} ${id}`);
          return words.every((w) => text.includes(w));
        })
      : ringable,
  );

  function statusOf(invite: Invite | undefined) {
    if (!invite) return null;
    switch (invite.status) {
      case "calling":
        return tr("Calling…");
      case "ringing":
        return invite.devices.length > 1 ? trn(invite.devices.length, "Ringing on {n} device", "Ringing on {n} devices") : tr("Ringing…");
      case "declined":
        return tr("Declined");
      case "no_answer":
        return tr("No answer");
      case "failed":
        return tr("Couldn't ring");
    }
  }
  const busy = (invite: Invite | undefined) => invite?.status === "calling" || invite?.status === "ringing";
</script>

<div class="panel" transition:fly={{ y: -8, duration: 150 }}>
  <header>
    <strong>{tr("Ring someone")}</strong>
    <button class="icon" onclick={onClose} aria-label={tr("Close")}><X size={20} /></button>
  </header>
  {#if ringable.length}
    <div class="search">
    <input
      class="filter"
      type="search"
      placeholder={tr("Search people")}
      aria-label={tr("Search people")}
      autocomplete="off"
      bind:this={field}
      bind:value={filter}
      onkeydown={(e) => {
        // Enter rings the only match.
        if (e.key === "Enter" && people.length === 1 && !busy(call.invites[people[0].user_id])) call.ringPerson(people[0].user_id);
      }}
    />
    </div>
  {/if}
  {#each people as person (person.user_id)}
    {@const invite = call.invites[person.user_id]}
    {@const status = statusOf(invite)}
    <div class="person">
      <Avatar name={person.name} mxc={person.avatar} size={40} />
      <span class="text">
        <strong>{person.name}</strong>
        <small class:ringing={invite?.status === "ringing"}>{status ?? person.user_id}</small>
      </span>
      <button class="ring" class:busy={busy(invite)} disabled={busy(invite)} onclick={() => call.ringPerson(person.user_id)}>
        <PhoneCall size={16} />{invite && !busy(invite) ? tr("Ring again") : tr("Ring")}
      </button>
    </div>
  {:else}
    <p class="note">
      {#if words.length && ringable.length}
        {tr("Nobody here matches “{text}”.", { text: filter.trim() })}
      {:else if call.people.length}
        {tr("Everyone in this chat is already in the call.")}
      {:else}
        {tr("Loading…")}
      {/if}
    </p>
  {/each}
  <p class="hint">{tr("Only people in this chat can be rung. Apps other than AlwyChat don't say when they ring, so they stay at “Calling…”.")}</p>
</div>

<style>
  .panel {
    /* Drops down from the call header (CallView's .head), like the other panels. */
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    width: min(420px, 100%);
    box-sizing: border-box;
    max-height: min(70vh, 560px);
    overflow-y: auto;
    z-index: 5;
    padding: 12px;
    border-radius: 18px;
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 10px 40px rgb(0 0 0 / 0.45);
  }
  header {
    position: relative;
    z-index: 2;
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  /* Close: a plain round icon, like the soundboard's (it had the browser's grey box). */
  .icon {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border: none;
    border-radius: 50%;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .icon:hover,
  .icon:focus-visible {
    background: var(--surface-2);
  }
  /* Stays at the top while the list scrolls under it. */
  .search {
    position: sticky;
    top: -12px;
    z-index: 1;
    margin: -12px 0 0;
    padding: 12px 0 8px;
    background: var(--surface);
  }
  .filter {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }
  .person {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 2px;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .text strong,
  .text small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .text small {
    color: var(--muted);
  }
  .text small.ringing {
    color: #31d158;
  }
  .ring {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border: none;
    border-radius: 999px;
    background: #31d158;
    color: white;
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
    flex-shrink: 0;
  }
  .ring.busy {
    background: var(--surface-hover);
    color: var(--muted);
    cursor: default;
  }
  .note {
    margin: 8px 2px;
    color: var(--muted);
  }
  .hint {
    margin: 12px 2px 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
</style>
