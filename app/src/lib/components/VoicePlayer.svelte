<script module lang="ts">
  /** Only one voice message plays at a time. */
  let playing: HTMLAudioElement | null = null;
</script>

<script lang="ts">
  import { tr } from "$lib/i18n/index.svelte";
  import { eventMediaUrl, playableUrl } from "$lib/media";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Pause from "@lucide/svelte/icons/pause";
  import Play from "@lucide/svelte/icons/play";
  import RotateCw from "@lucide/svelte/icons/rotate-cw";
  import { tick } from "svelte";

  let {
    media,
    durationMs,
    waveform,
    own,
    name = null,
  }: {
    media: string;
    durationMs: number | null;
    waveform: number[];
    own: boolean;
    /** Shown above the player: an audio file's name (voice messages have none). */
    name?: string | null;
  } = $props();

  const BARS = 28;
  const SPEEDS = [1, 1.5, 2];

  let audio: HTMLAudioElement;
  let wave: HTMLDivElement;
  let paused = $state(true);
  let current = $state(0);
  let duration = $state(0);
  let speed = $state(1);
  let failed = $state(false);
  /** Asked to play, not playing yet (downloading, buffering). */
  let busy = $state(false);
  // Nothing is downloaded until the first tap, the same way on every system: a chat full of
  // voice messages used to fetch them all as soon as they were on screen.
  let src = $state<string | undefined>();
  /** Where to start (share of the length, 0–1), chosen on the waveform before the sound was
   * loaded: a message without its duration only learns it from the file. */
  let startAt = $state<number | null>(null);
  /** A finger or the mouse is dragging along the waveform. */
  let scrubbing = false;

  // The duration sent with the message first: recorded files can carry a wrong one (WebKitGTK).
  const total = $derived(durationMs ? durationMs / 1000 : duration);
  const progress = $derived(startAt ?? (total ? Math.min(1, current / total) : 0));

  /** The sender's waveform squeezed to BARS bars (0–1); a gentle placeholder if there's none. */
  const bars = $derived.by(() => {
    if (!waveform.length) return Array.from({ length: BARS }, (_, i) => 0.25 + 0.2 * Math.abs(Math.sin(i * 0.7)));
    const out = Array.from({ length: BARS }, (_, i) => {
      const from = Math.floor((i * waveform.length) / BARS);
      const to = Math.max(from + 1, Math.floor(((i + 1) * waveform.length) / BARS));
      const slice = waveform.slice(from, to);
      return slice.reduce((a, b) => a + b, 0) / slice.length;
    });
    const max = Math.max(...out, 1);
    return out.map((v) => Math.max(0.08, v / max));
  });

  async function load() {
    if (src) return true;
    try {
      src = await playableUrl(eventMediaUrl(media));
      // The <audio> element has its address from here on.
      await tick();
      return true;
    } catch {
      return false;
    }
  }

  function fail() {
    failed = true;
    busy = false;
    // The next tap starts over.
    src = undefined;
  }

  async function toggle(event: MouseEvent) {
    event.stopPropagation();
    if (busy) return;
    if (!audio.paused) return audio.pause();
    failed = false;
    busy = true;
    if (!(await load())) return fail();
    if (playing && playing !== audio) playing.pause();
    playing = audio;
    audio.playbackRate = speed;
    audio.play().catch((e) => {
      // Paused by another message starting meanwhile: not a failure.
      if (e?.name === "AbortError") busy = false;
      else fail();
    });
  }

  function cycleSpeed(event: MouseEvent) {
    event.stopPropagation();
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    audio.playbackRate = speed;
  }

  /** The sound's length in seconds once loaded, even when the file doesn't state it (a
   * streamed WebM/Ogg says Infinity): then as far as it can be sought. 0 = unknown yet. */
  function length() {
    if (total && Number.isFinite(total)) return total;
    const s = audio?.seekable;
    return s && s.length ? s.end(s.length - 1) : 0;
  }

  function seekAt(event: PointerEvent) {
    const rect = wave.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const len = length();
    if (src && audio.readyState > 0 && len) {
      startAt = null;
      current = ratio * len;
      audio.currentTime = current;
    } else startAt = ratio;
  }

  // Tap or drag along the waveform to jump (before the first play too: it then starts there).
  // The waveform keeps the whole gesture, so the message's swipe to reply, its time peek and
  // its long-press menu don't take it.
  function scrubStart(event: PointerEvent) {
    event.stopPropagation();
    if (event.button > 0) return;
    scrubbing = true;
    wave.setPointerCapture(event.pointerId);
    seekAt(event);
  }
  function scrubMove(event: PointerEvent) {
    event.stopPropagation();
    if (scrubbing) seekAt(event);
  }
  function scrubEnd(event: PointerEvent) {
    event.stopPropagation();
    scrubbing = false;
  }

  function loadedMetadata() {
    if (Number.isFinite(audio.duration)) duration = audio.duration;
    if (startAt !== null) {
      const len = length();
      if (len) {
        current = startAt * len;
        audio.currentTime = current;
      }
      startAt = null;
    }
  }

  const clock = (s: number) => {
    const sec = Math.max(0, Math.round(s));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  };
</script>

{#if name}<span class="name" title={name}>{name}</span>{/if}
<div class="voice" class:own>
  <button
    class="play"
    onclick={toggle}
    aria-label={failed ? tr("Couldn't load · Tap to retry") : busy ? tr("Loading…") : paused ? (name ? tr("Play") : tr("Play voice message")) : tr("Pause")}
    title={failed ? tr("Couldn't load · Tap to retry") : undefined}
  >
    {#if busy}<span class="spin"><LoaderCircle size={18} /></span>
    {:else if failed}<RotateCw size={16} />
    {:else if paused}<Play size={16} fill="currentColor" />
    {:else}<Pause size={16} fill="currentColor" />{/if}
  </button>
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div
    class="wave"
    bind:this={wave}
    onpointerdown={scrubStart}
    onpointermove={scrubMove}
    onpointerup={scrubEnd}
    onpointercancel={scrubEnd}
    onclick={(e) => e.stopPropagation()}
    style:--progress={progress}
  >
    {#each bars as b, i (i)}
      <span class:done={i / BARS < progress} style:height="{Math.round(b * 100)}%"></span>
    {/each}
  </div>
  <span class="time">{clock(paused && current === 0 ? total : current)}</span>
  <button class="speed" onclick={cycleSpeed} aria-label={tr("Playback speed")}>{speed}×</button>
  <audio
    bind:this={audio}
    {src}
    preload="auto"
    onplaying={() => ((paused = false), (busy = false))}
    onpause={() => ((paused = true), (busy = false))}
    onended={() => ((paused = true), (current = 0))}
    ontimeupdate={() => (current = audio.currentTime)}
    onloadedmetadata={loadedMetadata}
    ondurationchange={() => Number.isFinite(audio.duration) && (duration = audio.duration)}
    onerror={() => src && fail()}
  ></audio>
</div>

<style>
  .voice {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 240px;
    max-width: 100%;
    padding: 2px 0;
  }
  .name {
    display: block;
    max-width: 240px;
    margin-bottom: 2px;
    overflow: hidden;
    font-size: 0.8rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.9;
  }
  .spin {
    display: grid;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .play {
    display: grid;
    place-items: center;
    padding: 0;
    flex: none;
    width: 36px;
    height: 36px;
    border: none;
    border-radius: 50%;
    background: var(--accent);
    color: white;
    font-size: 0.85rem;
    cursor: pointer;
    transition: transform 0.15s var(--ease);
  }
  .own .play {
    background: rgb(255 255 255 / 0.95);
    color: var(--accent-a);
  }
  .play:active {
    transform: scale(0.9);
  }
  .wave {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 2px;
    height: 30px;
    overflow: hidden;
    cursor: pointer;
    touch-action: none;
  }
  .wave span {
    flex: 1 1 0;
    min-width: 1px;
    max-width: 4px;
    border-radius: 2px;
    background: color-mix(in srgb, currentColor 35%, transparent);
    transition: background 0.1s linear;
  }
  .wave span.done {
    background: currentColor;
  }
  .time {
    flex: none;
    min-width: 2.2em;
    text-align: right;
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    opacity: 0.85;
  }
  .speed {
    flex: none;
    padding: 2px 7px;
    border: none;
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 15%, transparent);
    color: inherit;
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }
</style>
