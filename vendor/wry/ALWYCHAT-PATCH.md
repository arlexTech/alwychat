# wry 0.57.1, patched for AlwyChat

A copy of the `wry` crate (Tauri's web view library, Apache-2.0/MIT) used through
`[patch.crates-io]` in the workspace `Cargo.toml`. Changed file: `src/webkitgtk/web_context.rs`
(marked "AlwyChat patch"):

- The WebKitGTK context gets a memory limit for its web process when `ALWY_WEBKIT_WEB_MB` is
  set (the desktop app sets it in `run()` before its first window). WebKit's memory pressure
  settings can only be given when the context is created, and wry creates it. Past the limit
  WebKit drops caches and unused pictures instead of keeping them for good; there is no kill
  threshold, so the page is never stopped.

When updating Tauri: copy the new `wry` here and re-apply the change (or drop this folder if wry
gains a way to pass memory pressure settings).
- `src/lib.rs`: `#![allow(warnings)]` (a path dependency's warnings aren't silenced by Cargo).
