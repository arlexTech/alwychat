<script lang="ts">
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
    /** A blurred background behind the picture: drawn from a tiny copy, and never asks the engine
     * for a bigger picture (the blur hides any detail). */
    backdrop?: boolean;
    /** The picture's size changed. */
    onsize?: (w: number, h: number) => void;
  } = $props();

  /** Backdrops are drawn this wide, then blurred and stretched by CSS. */
  const BACKDROP_WIDTH = 96;

  let canvas = $state<HTMLCanvasElement>();
  $effect(() => {
    const el = canvas;
    if (!el) return;
    const ctx = el.getContext("2d");
    let sourceW = 0;
    let sourceH = 0;
    const viewer: Viewer = {
      box: null,
      draw: (bitmap) => {
        if (bitmap.width !== sourceW || bitmap.height !== sourceH) {
          sourceW = bitmap.width;
          sourceH = bitmap.height;
          onsize?.(bitmap.width, bitmap.height);
        }
        const w = backdrop ? BACKDROP_WIDTH : bitmap.width;
        const h = backdrop ? Math.max(1, Math.round((BACKDROP_WIDTH * bitmap.height) / bitmap.width)) : bitmap.height;
        if (el.width !== w || el.height !== h) {
          el.width = w;
          el.height = h;
        }
        ctx?.drawImage(bitmap, 0, 0, w, h);
      },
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
