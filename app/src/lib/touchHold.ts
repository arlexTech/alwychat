// A long-press opens a menu or a sheet while the finger is still on the screen. Without care,
// whatever appears under that finger takes it: Android's WebView marks it hovered (a menu item
// looks pre-selected) and lifting the finger can click it. So when a long-press opens something,
// the page ignores that finger until it lifts (`html[data-held]`, app.css) and the click its
// release produces is dropped.
//
// The finger is followed with touch events: they keep coming until it lifts, while pointer
// events may already have been cancelled by the long-press.

let touching = false;
let held = false;
let dropClickUntil = 0;
let safety: ReturnType<typeof setTimeout> | undefined;

/** The finger that just long-pressed opened something: ignore it until it lifts. */
export function holdUntilLift() {
  if (!touching || held) return;
  held = true;
  document.documentElement.dataset.held = "";
  // Never left on if the end of the touch got lost.
  clearTimeout(safety);
  safety = setTimeout(release, 15_000);
}

function release() {
  clearTimeout(safety);
  held = false;
  delete document.documentElement.dataset.held;
}

function touchEnd(e: TouchEvent) {
  if (e.touches.length) return;
  touching = false;
  if (!held) return;
  dropClickUntil = performance.now() + 400;
  // After this event and the click it may cause have gone through.
  requestAnimationFrame(release);
}

/** Once, from the root layout. */
export function watchTouchHold() {
  const opts = { capture: true, passive: true };
  window.addEventListener("touchstart", () => (touching = true), opts);
  window.addEventListener("touchend", touchEnd, opts);
  window.addEventListener("touchcancel", touchEnd, opts);
  // Android's long-press. Text fields keep the system's own selection menu.
  window.addEventListener(
    "contextmenu",
    (e) => {
      const t = e.target as Element | null;
      if (t?.closest?.("input, textarea, [contenteditable]:not([contenteditable=false])")) return;
      holdUntilLift();
    },
    { capture: true },
  );
  window.addEventListener(
    "click",
    (e) => {
      if (performance.now() > dropClickUntil) return;
      dropClickUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true },
  );
}
