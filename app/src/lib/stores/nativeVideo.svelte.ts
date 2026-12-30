// Pictures of native calls (Linux desktop): the Rust engine sends each camera / screen as JPEG
// frames under a key; `NativeVideo.svelte` draws the latest one of its key on a canvas.
//
// Each canvas says where it is on screen (`Viewer.box`); the engine is told, per key, the largest
// box showing it (`nativeCallViews`), so it makes pictures no larger than shown and none at all
// for pictures nobody can see (window hidden, tile off screen). Blurred backdrops don't count:
// they draw the same frames shrunk.
//
// The pictures are handed over to the canvases, not drawn on them: a drawn one is first copied to
// the graphics card, and in some runs (it seems when a game started using the card) the copies
// piled up: up to 765 MB of its memory for two 1080p pictures, instead of 155.

import { nativeCallViews } from "$lib/backend";

export type Viewer = {
  /** Look at a frame (its size, a shrunk copy); it stays the store's. */
  draw?: (frame: ImageBitmap) => void;
  /** Be given a frame to keep: closing it is up to the viewer. */
  take?: (frame: ImageBitmap) => void;
  /** Screen pixels of the box the picture is shown in, null while not on screen. */
  box: { width: number; height: number; cover: boolean } | null;
};

/** Sizes are rounded up to this many pixels so resizing a window doesn't re-ask on every pixel. */
const STEP = 64;

class NativeVideoFrames {
  /** The last frame of each key, as it came: a screen share that stands still sends no other one
   * for a viewer that opens later. */
  #latest = new Map<string, Blob>();
  #viewers = new Map<string, Set<Viewer>>();
  /** Keys being decoded: a frame arriving meanwhile replaces nothing (frames are dropped). */
  #busy = new Set<string>();
  /** Bumped by clear(): frames still being decoded from before are thrown away. */
  #generation = 0;
  #sent = "";
  #shrinkTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => this.changed());
  }

  push(key: string, jpeg: Uint8Array) {
    if (this.#busy.has(key)) return;
    this.#busy.add(key);
    const generation = this.#generation;
    const frame = new Blob([jpeg as BlobPart], { type: "image/jpeg" });
    createImageBitmap(frame)
      .then((bitmap) => {
        const viewers = this.#viewers.get(key);
        if (generation !== this.#generation || !viewers?.size) {
          // The call ended or nobody shows it any more: don't keep the picture.
          bitmap.close();
          return;
        }
        this.#latest.set(key, frame);
        return this.#show(bitmap, [...viewers], () => generation === this.#generation);
      })
      .catch(() => {})
      .finally(() => this.#busy.delete(key));
  }

  /** Give `bitmap` to these viewers: itself to one of them, copies to the others that keep it. */
  async #show(bitmap: ImageBitmap, viewers: Viewer[], wanted: () => boolean) {
    for (const v of viewers) v.draw?.(bitmap);
    const takers = viewers.filter((v) => v.take);
    try {
      for (const v of takers.slice(1)) {
        const copy = await createImageBitmap(bitmap);
        if (wanted()) v.take!(copy);
        else copy.close();
      }
    } finally {
      if (takers.length && wanted()) takers[0].take!(bitmap);
      else bitmap.close();
    }
  }

  /** Show `key`'s frames in `viewer` (the latest one right away) until the returned stop. */
  watch(key: string, viewer: Viewer): () => void {
    const viewers = this.#viewers.get(key) ?? new Set();
    this.#viewers.set(key, viewers);
    viewers.add(viewer);
    const latest = this.#latest.get(key);
    if (latest) {
      // (Unless a newer one came while this one was decoded.)
      const wanted = () => viewers.has(viewer) && this.#latest.get(key) === latest;
      createImageBitmap(latest)
        .then((bitmap) => (wanted() ? this.#show(bitmap, [viewer], wanted) : bitmap.close()))
        .catch(() => {});
    }
    this.changed();
    return () => {
      viewers.delete(viewer);
      if (!viewers.size) {
        this.#viewers.delete(key);
        this.#latest.delete(key);
      }
      this.changed();
    };
  }

  /** A viewer's box changed: tell the engine. Larger pictures are asked for at once, smaller
   * ones after a moment (a window being resized would otherwise ask on every step). */
  changed() {
    const views: Record<string, [number, number, number]> = {};
    if (typeof document === "undefined" || document.visibilityState !== "hidden") {
      for (const [key, viewers] of this.#viewers) {
        for (const { box } of viewers) {
          if (!box || box.width < 1 || box.height < 1) continue;
          const w = Math.ceil(box.width / STEP) * STEP;
          const h = Math.ceil(box.height / STEP) * STEP;
          const v = views[key];
          views[key] = v ? [Math.max(v[0], w), Math.max(v[1], h), v[2] || +box.cover] : [w, h, +box.cover];
        }
      }
    }
    const text = JSON.stringify(views);
    clearTimeout(this.#shrinkTimer);
    if (text === this.#sent) return;
    const before = this.#sent ? (JSON.parse(this.#sent) as typeof views) : {};
    const grows = Object.entries(views).some(([k, [w, h, c]]) => {
      const b = before[k];
      return !b || w > b[0] || h > b[1] || c > b[2];
    });
    const send = () => {
      this.#sent = text;
      void nativeCallViews(views).catch(() => {});
    };
    if (grows) send();
    else this.#shrinkTimer = setTimeout(send, 400);
  }

  clear() {
    this.#generation++;
    this.#latest.clear();
  }
}

export const nativeVideo = new NativeVideoFrames();
