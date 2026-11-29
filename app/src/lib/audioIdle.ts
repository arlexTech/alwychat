// A running AudioContext keeps an audio thread busy even when silent (seen in calls: one thread
// per context, ~1 % of a core each, for the whole session). Contexts that only play now and
// then are suspended a little after their last sound; playing again resumes them.

const timers = new WeakMap<AudioContext, ReturnType<typeof setTimeout>>();

/** Suspend `ctx` once `seconds` have passed without another call for it. */
export function suspendWhenQuiet(ctx: AudioContext, seconds = 3) {
  clearTimeout(timers.get(ctx));
  timers.set(
    ctx,
    setTimeout(() => {
      if (ctx.state === "running") void ctx.suspend().catch(() => {});
    }, seconds * 1000),
  );
}
