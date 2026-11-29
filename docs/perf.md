# Performance

Numbers measured on real devices, to compare later changes against. Priorities (Alex): what a
user can feel first (smoothness, response, battery, phone warmth), then CPU, RAM, storage.

Thresholds used: a tap answered under 100 ms feels instant, 100–300 ms is noticeable, over 1 s
breaks the flow; any dropped frame while scrolling or animating is visible; idle battery drain
over ~1 %/h or a warm phone is felt.

## Tools

- Phone: OnePlus Ace 2 Pro (PJA110, Snapdragon 8 Gen 2, Android 16, 1240×2772, 120 Hz), test
  release build (`scripts/release-local.sh --test`, no LTO), app id `be.alwyapps.chat`.
  ColorOS blocks `screenrecord` for adb, and test builds have no WebView debugging, so:
  - cold start: logcat time stamps (`Start proc` → `session restored` → `perf: chat list shown`,
    the page's own mark through the `perf_mark` command);
  - CPU: `/proc/<pid>/stat` utime+stime over 10 s for the app, its WebView renderer and
    surfaceflinger (`~/alwychat-debug/perf/cpu.sh`);
  - frames: `dumpsys gfxinfo be.alwyapps.chat` (reset, act, read);
  - RAM: `dumpsys meminfo`; storage: `dumpsys diskstats`.
- Web: headless Chromium, 4× CPU slowdown, 9 Mbit/s down / 1.5 up / 60 ms ("Fast 4G"),
  the hosted web version signed in as a test account.

## 2026-11-25 baseline (version 0.2.50)

### Phone

| What | Measured |
|---|---|
| Cold start, first frame (`am start -W` TotalTime) | 137–202 ms |
| Cold start, session restored | +544–570 ms after the process starts |
| Cold start, chat list rows on screen | **+632–653 ms** after the process starts (3 runs) |
| Scrolling the chat list (8 flings) | 308 frames, 4 janky (1.3 %), p50 8 ms, p99 18 ms |
| Scrolling a chat with the animated Night theme (12 flings) | 1370 frames, 1 janky, p50 14 ms |
| CPU idle on the chat list | app 5 %, renderer ~1 % |
| CPU idle in a chat with an animated theme (Night), scene moving | app 99 %, surfaceflinger 33 %, renderer 26 % = **~1.6 cores**, ~90 frames/s |
| Same, animation stepped at 24 fps (tried, dropped) | app 64 %, renderer 45 %, surfaceflinger 17 % = ~1.3 cores |
| Same, static parts as pictures and only moving parts live (tried, dropped) | ~1.8 cores: no gain |
| Same, scene paused | **app 5 %, 0 frames** |
| RAM (app process, after start) | PSS 230 MB (Native 51, Java 23, Code 62, Graphics 61), RSS 447 MB |
| RAM (WebView renderer) | RSS 248 MB |
| Threads (app process) | 104 |
| Storage | APK 30.7 MB; installed app 105.5 MB, data 156.4 MB, cache 35.5 MB |

Why the theme costs so much whatever is redrawn: while anything animates, the Android WebView
composes the whole screen on every display frame in the app's process. Fewer animated seconds is
the only lever. Since then:

- phones pause the scene after **20 s** without a touch (`lib/away.ts`; computers 2 min);
- Settings → Appearance → "Still chat backgrounds" stops them for good on this device.

### Web (hosted web version, throttled)

| What | Measured |
|---|---|
| Repeat visit (service worker), first text | 184–211 ms |
| Repeat visit, chat rows on screen | 739–902 ms |
| No HTTP cache, chat rows on screen | 789 ms |

### Desktop (CachyOS, RTX 3070, 2026-11-28)

Measured on the real signed-in app (PSS of the app + its WebKit web and network processes,
`/proc/<pid>/smaps_rollup`; CPU from `/proc/<pid>/stat`). Scenarios: a fresh start; a 3-minute
video call from a test account (Chromium with a fake 720p camera) in the "test" DM, then hanging up; and
opening 20 chats one after another, scrolling each, twice.

| What | Before | After |
|---|---|---|
| Idle after start | 487 MB, ~0 % | 453 MB, ~0 % |
| Video call, 3 min | 811 MB, 0.67 core | 651–664 MB, 0.62 core |
| After the call | 772 MB | 486–512 MB |
| After browsing 20 chats | 764 MB | 558 MB |
| After 28 h of use (one 4 h video call) | 2.1 GB (network process alone 664 MB) | to check |

What did it:
- glibc limited to two memory pools and freed memory handed back after calls and every 2 min
  (`before_threads`, `give_back_memory`): the Rust side no longer keeps what a call used.
- WebKit memory limits (page 512 MB via `vendor/wry`, network 160 MB): WebKit's default limit is
  3 GB and it only cleans up past a third of it. Cache model DocumentBrowser instead of WebBrowser.
- Call pictures made only at the size shown and not at all when not on screen (`native_call_views`),
  blurred backdrops drawn from a 96 px copy, last frames released at the end of a call.
- Web Audio contexts (call sounds, ringtone) suspended when quiet: each kept an audio thread busy.

Tried and dropped: jemalloc (+150 MB idle), cache model DocumentViewer (35 MB less but no memory
cache: avatars fetched again on every redraw). The floor is mostly code mapped from disk
(libwebkit2gtk, JavaScriptCore, LLVM, NVIDIA libraries, the app itself): the live JavaScript heap
is 8–21 MB and the Rust heap ~55 MB after start.

## Still to measure

- Idle battery drain with the app in the background (1–2 h, `dumpsys batterystats --reset`).
- Background survival (camera + browser, then back: instant resume or cold start?).
- Opening a chat, sending a photo album, the media viewer, keyboard open/close (frames).
