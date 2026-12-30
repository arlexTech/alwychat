<script lang="ts">
  import { BACKDROP_MS, drawBackdrop } from "$lib/backdrop";
  import { nativeVideo, type Viewer } from "$lib/stores/nativeVideo.svelte";

  /** A camera or screen of a native call (Linux desktop), drawn from its JPEG frames. */
  let {
    frames,
    mirror = false,
    contain = false,
    backdrop = false,
    onsize,
  }: {
    frames: string;
    mirror?: boolean;
    contain?: boolean;
    /** The soft background behind the picture (lib/backdrop.ts): never asks the engine for a
     * bigger picture. */
    backdrop?: boolean;
    /** The picture's size changed. */
    onsize?: (w: number, h: number) => void;
  } = $props();

  let canvas = $state<HTMLCanvasElement>();
  $effect(() => {
    const el = canvas;
    if (!el) return;
    // Shows the picture it's given as it is (see nativeVideo.svelte.ts); a backdrop is drawn.
    const screen = backdrop ? null : el.getContext("bitmaprenderer");
    let sourceW = 0;
    let sourceH = 0;
    let drawn = 0;
    const viewer: Viewer = {
      box: null,
      draw: (bitmap) => {
        if (bitmap.width !== sourceW || bitmap.height !== sourceH) {
          sourceW = bitmap.width;
          sourceH = bitmap.height;
          onsize?.(bitmap.width, bitmap.height);
        }
        if (!backdrop) return;
        const now = performance.now();
        if (now - drawn < BACKDROP_MS - 10) return;
        drawn = now;
        drawBackdrop(el, bitmap, bitmap.width, bitmap.height);
      },
      take: screen
        ? (bitmap) => {
            if (el.width !== bitmap.width || el.height !== bitmap.height) {
              el.width = bitmap.width;
              el.height = bitmap.height;
            }
            screen.transferFromImageBitmap(bitmap);
          }
        : undefined,
    };
    let visible = false;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      viewer.box = backdrop || !visible ? null : { width: r.width * dpr, height: r.height * dpr, cover: !contain };
      nativeVideo.changed();
    };
    const sized = new ResizeObserver(measure);
    sized.observe(el);
    const seen = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      measure();
    });
    seen.observe(el);
    const stop = nativeVideo.watch(frames, viewer);
    return () => {
      sized.disconnect();
      seen.disconnect();
      stop();
    };
  });
</script>

<canvas bind:this={canvas} class:mirror class:contain></canvas>

<style>
  canvas {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  canvas.contain {
    object-fit: contain;
  }
  .mirror {
    transform: scaleX(-1);
  }
</style>
