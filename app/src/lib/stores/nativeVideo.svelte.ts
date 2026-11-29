// Pictures of native calls (Linux desktop): the Rust engine sends each camera / screen as JPEG
// frames under a key; `NativeVideo.svelte` draws the latest one of its key on a canvas.
//
// Each canvas says where it is on screen (`Viewer.box`); the engine is told, per key, the largest
// box showing it (`nativeCallViews`), so it makes pictures no larger than shown and none at all
// for pictures nobody can see (window hidden, tile off screen). Blurred backdrops don't count:
// they draw the same frames shrunk.

import { nativeCallViews } from "$lib/backend";

type Draw = (frame: ImageBitmap) => void;

export type Viewer = {
  draw: Draw;
  /** Screen pixels of the box the picture is shown in, null while not on screen. */
  box: { width: number; height: number; cover: boolean } | null;
};

/** Sizes are rounded up to this many pixels so resizing a window doesn't re-ask on every pixel. */
const STEP = 64;

class NativeVideoFrames {
  #latest = new Map<string, ImageBitmap>();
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
    createImageBitmap(new Blob([jpeg as BlobPart], { type: "image/jpeg" }))
      .then((bitmap) => {
        const viewers = this.#viewers.get(key);
        if (generation !== this.#generation || !viewers?.size) {
          // The call ended or nobody shows it any more: don't keep the picture.
          bitmap.close();
          return;
        }
        this.#latest.get(key)?.close();
        this.#latest.set(key, bitmap);
        for (const v of viewers) v.draw(bitmap);
      })
      .catch(() => {})
      .finally(() => this.#busy.delete(key));
  }

  /** Draw `key`'s frames with `viewer.draw` (the latest one right away) until the returned stop. */
  watch(key: string, viewer: Viewer): () => void {
    const viewers = this.#viewers.get(key) ?? new Set();
    this.#viewers.set(key, viewers);
    viewers.add(viewer);
    const latest = this.#latest.get(key);
    if (latest) viewer.draw(latest);
    this.changed();
    return () => {
      viewers.delete(viewer);
      if (!viewers.size) {
        this.#viewers.delete(key);
        this.#latest.get(key)?.close();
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
    for (const bitmap of this.#latest.values()) bitmap.close();
    this.#latest.clear();
  }
}

export const nativeVideo = new NativeVideoFrames();
