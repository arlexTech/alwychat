// The only module allowed to call Tauri's invoke(). Everything else imports from here.
import { Channel, getVersion, invoke, isTauri, isWeb, listen, onBackButtonPress, openUrl, holdUntilRestored, warmUpWeb, webHasFile, webHasSession } from "./platform";
import { cancelSignIn, lookUpServer, prepareSignIn, signIn, signInError } from "./webSignIn";
export { holdUntilRestored, warmUpWeb, webHasFile, webHasSession };
import { eventMediaUrl } from "$lib/media";
import type { VideoMeta } from "$lib/videoMeta";

/** False when the UI is opened in a plain browser without the WebAssembly core (e.g. `pnpm dev`). */
export const hasBackend = isTauri || isWeb;
/** The web version (core in the page as WebAssembly), not the app. */
export { isTauri, isWeb };

export const isAndroid = /Android/.test(navigator.userAgent);
/** iPhone / iPad (the app or the web version): `html.ios` styles (safe area, text size). */
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
if (isIOS) document.documentElement.classList.add("ios", "edges");

// iPhone keyboard in Safari (the web version): the page isn't made smaller, iOS slides the
// visible part up instead (the header went off the top, a gap stayed above the keyboard). While
// it's open, the body is fitted to exactly the visible part (app.css `html.edges body` reads
// these). The iPhone app gets the keyboard's height from Swift instead (below).
if (isIOS && !isTauri && window.visualViewport) {
  const view = window.visualViewport;
  const root = document.documentElement;
  const fit = () => {
    // The page's full height (the layout viewport): innerHeight shrinks with the keyboard on
    // iOS, so it can't tell the keyboard is there.
    const full = root.clientHeight;
    const open = full - view.height > 120;
    root.classList.toggle("keyboard", open);
    if (open) {
      root.style.setProperty("--edge-top", `calc(env(safe-area-inset-top) + ${view.offsetTop}px)`);
      root.style.setProperty("--edge-bottom", `${Math.max(0, full - view.offsetTop - view.height)}px`);
    } else {
      root.style.removeProperty("--edge-top");
      root.style.removeProperty("--edge-bottom");
    }
  };
  view.addEventListener("resize", fit);
  view.addEventListener("scroll", fit);
}
// iPhone app: WebKit's own keyboard handling is off (PhotosPlugin.swift KeyboardFit), the web
// view keeps its full size and reports how much of it the keyboard covers. The body then ends
// above the keyboard (app.css `html.edges body`), moving with the keyboard's slide; the chat's
// scenery keeps running on under it, so the background and the header stay still.
if (isIOS && isTauri) {
  const root = document.documentElement;
  let settle = 0;
  (globalThis as { __alwyKeyboard?: (px: number, seconds: number) => void }).__alwyKeyboard = (px, seconds) => {
    root.style.setProperty("--keyboard-time", `${Math.max(0, seconds)}s`);
    root.classList.add("keyboard-moving");
    clearTimeout(settle);
    settle = window.setTimeout(() => {
      root.classList.remove("keyboard-moving");
      // The window itself keeps its size: what measures the page (own bubbles' gradient
      // slices in ChatView) listens to resize.
      dispatchEvent(new Event("resize"));
    }, seconds * 1000 + 80);
    const open = px > 0;
    root.classList.toggle("keyboard", open);
    if (open) root.style.setProperty("--edge-bottom", `${px}px`);
    else root.style.removeProperty("--edge-bottom");
  };
}
/** Typing happens on an on-screen keyboard (phones, tablets, also the web version there): Enter
 *  adds a new line and the send button sends, like WhatsApp/Telegram/Signal/Element on mobile.
 *  Computers keep "Enter sends, Shift+Enter new line" (Discord, Slack, WhatsApp Web). */
export const touchKeyboard =
  isAndroid ||
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ||
  (matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches);
/** Android: this window shows one chat inside a notification bubble (src-tauri/src/bubbles.rs
 *  sets it), not the whole app. */
export const bubbleRoom: string | null = (globalThis as { __alwyBubble?: string }).__alwyBubble ?? null;
export const isBubble = bubbleRoom !== null;

/** Android app: MainActivity draws the page edge to edge, under the status and navigation bars,
 *  and reports their sizes (CSS px; `bottom` includes the keyboard while it's open): the page
 *  keeps clear of them itself (app.css `html.edges`), so a chat's scenery can run on under them. */
function applyEdges(top: number, bottom: number, left: number, right: number, keyboard: boolean) {
  const root = document.documentElement;
  root.style.setProperty("--edge-top", `${top}px`);
  root.style.setProperty("--edge-bottom", `${bottom}px`);
  root.style.setProperty("--edge-left", `${left}px`);
  root.style.setProperty("--edge-right", `${right}px`);
  root.classList.add("edges");
  root.classList.toggle("keyboard", keyboard);
}
if (isAndroid && isTauri && !isBubble) {
  (globalThis as { __alwyEdges?: typeof applyEdges }).__alwyEdges = applyEdges;
  // Sizes known before this page loaded (later changes arrive through __alwyEdges).
  void invoke<[number, number, number, number, boolean] | null>("system_edges")
    .then((e) => e && applyEdges(...e))
    .catch(() => {});
}
/** The on-screen keyboard is open (Android app; elsewhere: unknown, false). */
export const keyboardShown = () => document.documentElement.classList.contains("keyboard");
if (isBubble) document.documentElement.classList.add("bubble");
/** This window's name ("main", "bubble-…"). */
export const windowLabel: string =
  (globalThis as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata
    ?.currentWindow?.label ?? "main";
/** Computer apps draw their own window buttons (TitleBar.svelte, decorations are off). */
export const hasTitlebar = isTauri && !isAndroid && !/iPhone|iPad/.test(navigator.userAgent);
export const windowMinimize = () => invoke<void>("plugin:window|minimize", { label: "main" });
export const windowToggleMaximize = () => invoke<void>("plugin:window|toggle_maximize", { label: "main" });
export const windowClose = () => invoke<void>("plugin:window|close", { label: "main" });
export const windowIsMaximized = () => invoke<boolean>("plugin:window|is_maximized", { label: "main" });

/** Take over Android's back gesture until the returned function is called (then the default runs). */
export async function interceptBack(handler: () => void): Promise<() => Promise<void>> {
  const listener = await onBackButtonPress(handler);
  return () => listener.unregister();
}

// Copy uncaught interface errors to the Rust log (visible in the `tauri dev` terminal).
if (hasBackend) {
  const report = (message: string) => void invoke("log_ui_error", { message }).catch(() => {});
  window.addEventListener("error", (e) => report(`${e.message} at ${e.filename}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) => report(`unhandled rejection: ${e.reason}`));
}

export interface ServerInfo {
  homeserver: string;
  versions: string[];
  oauth_issuer: string | null;
  sliding_sync: boolean;
}

// Web: looked up by the page itself (a few small requests), not by the core still downloading.
export const discoverServer = (server: string) =>
  isWeb ? lookUpServer(server).then((s) => s.info) : invoke<ServerInfo>("discover_server", { server });
/** Web: get the sign-in ready in the background, so the button opens the server's page at once. */
export const prepareLogin = (server: string, invite?: string | null) => void (isWeb && prepareSignIn(server, invite ?? null));

export interface Account {
  user_id: string;
  device_id: string;
  display_name: string | null;
}

export const restoreSession = () => invoke<Account | null>("restore_session");
/** `invite`: create an account instead (a registration token, or "" for none). */
export const login = async (server: string, invite?: string): Promise<Account> => {
  if (!isWeb) return invoke<Account>("login", { server, invite: invite ?? null });
  let done;
  try {
    done = await signIn(server, invite ?? null);
  } catch (e) {
    throw signInError(e);
  }
  return invoke<Account>("login_with_tokens", { done });
};
/** The core's log lines since `since` (UTC "YYYY-MM-DD HH:MM:SS.mmm"; apps only). */
/** "Open the sign-in page again" (apps). */
export const openLoginPage = (url: string) => invoke<void>("open_login_page", { url });
export const cancelLogin = () => (isWeb ? Promise.resolve(cancelSignIn()) : invoke<void>("cancel_login"));
export const logout = () => invoke<void>("logout");
/** Stop using a session the server ended, keeping local data (unlike logout). */
export const endSession = () => invoke<void>("end_session");
/** The server ended our session (signed out elsewhere, revoked…). Returns an unsubscribe function. */
export const onSessionEnded = (handler: () => void) => listen("session-ended", handler);
/** Apps: the server's sign-in page the browser was asked to show (to open it again or copy it). */
export const onLoginPage = (handler: (url: string) => void) => listen<string>("login-page", (e) => handler(e.payload));

/** An incoming ring, or the answer to ours. */
export type CallSignal =
  | {
      kind: "ring";
      room_id: string;
      notification_id: string;
      caller_name: string;
      caller_avatar: string | null;
      video: boolean;
      /** ms since epoch. */
      expires_at: number;
    }
  | { kind: "declined"; room_id: string; user_id: string }
  /** Our ring rings on one of their devices (AlwyChat answers this; other apps don't). */
  | { kind: "ringing"; room_id: string; user_id: string; device_id: string }
  /** Someone in a call raised or lowered their hand (Element Call compatible). */
  | { kind: "hand"; room_id: string; user_id: string; device_id: string | null; raised: boolean }
  /** Someone in a call reacted with an emoji (shown a few seconds). */
  | { kind: "reaction"; room_id: string; user_id: string; device_id: string | null; emoji: string };

export const onCallSignal = (handler: (signal: CallSignal) => void) =>
  listen<CallSignal>("call-signal", (e) => handler(e.payload));
/** Android: the ongoing call notification (keeps the call going in the background). */
export type CallNotificationTexts = { title: string; text: string; hangUp: string; channel: string; mute: string; unmute: string };
/** `muted` null: no mute button (push to talk). */
export const callNotification = (
  active: boolean,
  texts: CallNotificationTexts | null = null,
  roomId: string | null = null,
  muted: boolean | null = null,
  camera = false,
) => invoke<void>("call_notification", { active, texts, roomId, muted, camera });
/** Desktop: AlwyChat opens (in the tray) when the computer starts. */
export const autostartGet = () => invoke<boolean>("autostart_get");
export const autostartSet = (on: boolean) => invoke<void>("autostart_set", { on });
/** The call's big picture in the system's full screen (Android: turns with the phone). */
export const fullScreen = (on: boolean) => invoke<void>("full_screen", { on });
/** Android app: the photo/video viewer is open, so a phone may turn sideways meanwhile. */
export const viewerRotation = (on: boolean) =>
  isAndroid && isTauri ? invoke<void>("viewer_rotation", { on }).catch(() => {}) : Promise.resolve();
/** Android: the call's picture-in-picture window wide (screen share) or tall. */
export const pipShape = (wide: boolean) => invoke<void>("pip_shape", { wide });
/** Android: going home during a call opens picture-in-picture. */
export const pipAllowed = (on: boolean) => invoke<void>("pip_allowed", { on });
/** Android: the call's camera opened natively while the app is hidden (false = not possible). */
export const backgroundCamera = (on: boolean, front: boolean) => invoke<boolean>("background_camera", { on, front });
/** Where an Android call's audio can go. */
export type AudioRoute = { id: number; kind: "earpiece" | "speaker" | "bluetooth" | "wired" | "usb"; name: string };
export type AudioRoutes = { devices: AudioRoute[]; current?: number };
/** Android: call audio on the speaker, earpiece, best headset, one device (`device` = its id),
 * or normal again (null). Answers the routes after the change. */
export const callAudio = (route: "speaker" | "earpiece" | "headset" | "device" | "release" | null, device?: number) =>
  invoke<AudioRoutes>("call_audio", { route, device: device ?? null });
export const audioRoutes = () => invoke<AudioRoutes>("audio_routes");
/** Android: asks "Nearby devices" (Bluetooth headset names) if needed; whether it's granted. */
export const bluetoothNames = () => invoke<boolean>("bluetooth_names");
/** Android, app on screen: the phone's ringtone + vibration for an incoming call. */
export const ringInApp = (on: boolean) => invoke<void>("ring_in_app", { on });
/** A button of the call notification was tapped. */
/** An incoming call notification (or its Answer button) was tapped. */
export type CallLink = {
  room_id: string;
  notification_id: string;
  video: boolean;
  expires_at: number;
  caller_name: string;
  answer: boolean;
};
export const onCallLink = (handler: (link: CallLink) => void) => listen<CallLink>("call-link", (e) => handler(e.payload));
/** The incoming call notification that launched the app, if any. */
export const launchCall = () => invoke<CallLink | null>("launch_call");
export type CallAction = "hang_up" | "toggle_mic" | "pip_on" | "pip_off" | "stop_location" | "audio_routes" | "app_hidden" | "app_shown";
export const onCallAction = (handler: (action: CallAction) => void) =>
  listen<CallAction>("call-action", (e) => handler(e.payload));
export const declineCall = (roomId: string, notificationId: string) =>
  invoke<void>("decline_call", { roomId, notificationId });
/** An incoming ring while the app isn't in front: a notification (computers), the full-screen
 * call notification (Android without push). Nothing in a browser. */
export const callAlert = (ring: Extract<CallSignal, { kind: "ring" }>, title: string, body: string) =>
  invoke<void>("call_alert", {
    roomId: ring.room_id,
    notificationId: ring.notification_id,
    callerName: ring.caller_name,
    video: ring.video,
    expiresAt: ring.expires_at,
    title,
    body,
  });
/** Android: the ongoing live-location notification (keeps following the position in the
 * background); `active` false removes it. Nothing elsewhere. */
export const locationNotification = (
  active: boolean,
  texts: { title: string; text: string; stop: string; channel: string } | null = null,
  roomId: string | null = null,
  endsAt: number | null = null,
) => invoke<void>("location_notification", { active, texts, roomId, endsAt });
/** Ring one person into the call we're in. */
export const ringUser = (userId: string) => invoke<void>("ring_user", { userId });

/** Unsent composer text, synced between our devices. */
export type Draft = { text: string; reply_to?: string | null; updated: number };
export const getDrafts = () => invoke<Record<string, Draft>>("drafts");
export const setDraft = (roomId: string, draft: Draft | null) => invoke<void>("set_draft", { roomId, draft });
/** A draft changed through sync (another device, or the echo of ours). */
export const onDraft = (handler: (change: { room_id: string; draft: Draft | null }) => void) =>
  listen<{ room_id: string; draft: Draft | null }>("draft", (e) => handler(e.payload));

/** A notification was tapped: open this chat. */
export const onOpenRoom = (handler: (roomId: string) => void) =>
  listen<string>("open-room", (e) => handler(e.payload));
/** A timing note in the app's log ("perf: <name> at <ms> ms after the page started"). */
export const perfMark = (name: string, ms: number) => invoke<void>("perf_mark", { name, ms }).catch(() => {});
/** Computers: start AlwyChat again / close it for good (the window's ✕ only hides it). */
export const restartApp = () => invoke<void>("restart_app");
export const quitApp = () => invoke<void>("quit_app");
/** The chat whose notification launched the app, if any (asked once at start). */
export const launchRoom = () => invoke<string | null>("launch_room");
/** Push on/off for this device (Android); resolves to whether push is in use. */
export const setupPush = (enabled: boolean) => invoke<boolean>("setup_push", { enabled });
export const clearNotifications = (roomId: string) => invoke<void>("clear_notifications", { roomId });

// ── Chat bubbles (Android 11+, Bubbles.kt) ──
export interface BubbleStatus {
  supported: boolean;
  /** The phone threw our last bubble away (ColorOS lets only a fixed list of apps bubble). */
  blocked: boolean;
  /** Our switch (Settings → Notifications). */
  on: boolean;
  /** What Android allows for the app. */
  system: "all" | "selected" | "none";
  /** "All chats can bubble"; off: only `rooms` (picked one by one). */
  all: boolean;
  rooms: string[];
}
const bubble = <T>(action: string, args: object = {}) => invoke<T>("bubble", { action, args });
export const bubbleStatus = () => bubble<BubbleStatus>("bubbleStatus");
/** Turning bubbles on first checks that the phone lets AlwyChat bubble (`blocked` → stays off). */
export const setBubbles = (change: { on?: boolean; all?: boolean }) => bubble<BubbleStatus>("setBubbles", change);
/** Chat settings → "Bubble this chat" (when not all chats bubble). */
export const setChatBubble = (roomId: string, on: boolean) => bubble<void>("setChatBubble", { roomId, on });
export const openBubbleSettings = () => bubble<void>("openBubbleSettings");
/** Float a chat open as a bubble; `opened` false: Android doesn't allow bubbles (its settings opened). */
export const openBubble = (chat: { roomId: string; name: string; avatar: string | null; group: boolean; text: string; sender: string }) =>
  bubble<{ opened: boolean; blocked?: boolean }>("openBubble", chat);
/** From a bubble: fold it, then open `url`, or open the chat in the app (`roomId`). */
export const leaveBubble = (to: { url?: string; roomId?: string }) => bubble<void>("leaveBubble", to);
/** Another window (the app or a bubble) opened or closed a chat: the core's single open chat
 *  is theirs now (payload: that window's label). */
export const onChatTaken = (handler: (label: string) => void) => listen<string>("chat-taken", (e) => handler(e.payload));
/** Android: notification texts in the app's language (keys in PushService.kt / NotificationAnswer.kt). */
export const notificationLabels = (labels: Record<string, string>) => invoke<void>("notification_labels", { labels });

export interface LatestMessage {
  sender_name: string | null;
  is_own: boolean;
  text: string;
  timestamp: number | null;
  is_sending: boolean;
}

export interface RoomSummary {
  id: string;
  name: string;
  avatar: string | null;
  is_dm: boolean;
  dm_user: string | null;
  /** The chat has its own name (shown instead of the person's / nicknames in a 1:1). */
  has_name: boolean;
  /** People in the room's call right now. */
  in_call: CallMember[];
  /** A voice channel (Element Call video room): opening it joins the call. */
  is_voice: boolean;
  /** Only for invites (joined spaces aren't in the chat list). */
  is_space: boolean;
  is_invite: boolean;
  is_favourite: boolean;
  /** Low-priority tag: shown under "Archived". */
  is_archived: boolean;
  is_muted: boolean;
  /** Notifies only for mentions/keywords: plain messages don't make it unread in badges. */
  mentions_only?: boolean;
  is_encrypted: boolean;
  unread_messages: number;
  unread_mentions: number;
  marked_unread: boolean;
  latest: LatestMessage | null;
  /** Upgraded: the new version of this chat, where the conversation continues. */
  successor: string | null;
  /** The older version of this chat (earlier history). */
  predecessor: string | null;
}

/** Mirror of eyeball-im's VectorDiff, as sent by alwy-core. */
export type ListDiff<T> =
  | { op: "append"; values: T[] }
  | { op: "clear" }
  | { op: "push_front"; value: T }
  | { op: "push_back"; value: T }
  | { op: "pop_front" }
  | { op: "pop_back" }
  | { op: "insert"; index: number; value: T }
  | { op: "set"; index: number; value: T }
  | { op: "remove"; index: number }
  | { op: "truncate"; length: number }
  | { op: "reset"; values: T[] };

export function subscribeChatList(onDiffs: (diffs: ListDiff<RoomSummary>[]) => void) {
  const channel = new Channel<ListDiff<RoomSummary>[]>();
  channel.onmessage = onDiffs;
  return invoke<void>("subscribe_chat_list", { onDiffs: channel });
}

// ── Open chat ────────────────────────────────────────────────────────────────

export interface ReplyPreview {
  event_id: string;
  /** null while the replied-to message is loading. */
  sender_name: string | null;
  text: string | null;
}

export interface Reaction {
  key: string;
  count: number;
  mine: boolean;
  /** Who reacted with it (user IDs), first first. */
  senders: string[];
}

export type MessageContent =
  /** `html` is sanitised by the core (Matrix allowlist): safe for {@html}. */
  | { kind: "text"; body: string; html: string | null; link: string | null; effect: Effect | null }
  | { kind: "emote"; body: string; html: string | null; effect: Effect | null }
  | { kind: "notice"; body: string; html: string | null; link: string | null }
  /** `media` is a key for eventMediaUrl() in $lib/media. */
  | {
      kind: "image";
      media: string;
      width: number | null;
      height: number | null;
      blurhash: string | null;
      caption: string | null;
      /** Album (com.alwy.chat.gallery) this photo was sent in. */
      gallery: GalleryRef | null;
      /** Shown once (com.alwy.chat.view_once). */
      view_once: boolean;
    }
  | {
      kind: "video";
      media: string;
      width: number | null;
      height: number | null;
      blurhash: string | null;
      duration_ms: number | null;
      has_thumbnail: boolean;
      caption: string | null;
      /** Shown once (com.alwy.chat.view_once). */
      view_once: boolean;
    }
  | { kind: "file"; media: string; filename: string; size: number | null; caption: string | null }
  | { kind: "sticker"; media: string; body: string; width: number | null; height: number | null }
  | {
      kind: "audio";
      media: string;
      duration_ms: number | null;
      /** Loudness bars, 0–1024. */
      waveform: number[];
      is_voice: boolean;
      filename: string;
      size: number | null;
    }
  | { kind: "media"; label: string }
  | { kind: "location"; geo_uri: string; description: string }
  | {
      kind: "live_location";
      geo_uri: string | null;
      description: string | null;
      is_live: boolean;
      updated: number | null;
      ends_at: number;
    }
  | {
      kind: "poll";
      question: string;
      answers: PollAnswer[];
      /** People who voted. */
      voters: number;
      max_selections: number;
      /** Results visible while the poll runs. */
      disclosed: boolean;
      ended: boolean;
      /** We started it (only the creator can end it). */
      is_mine: boolean;
    }
  | { kind: "redacted" }
  /** `reason`: see the core's `MessageContent::UnableToDecrypt`. */
  | { kind: "unable_to_decrypt"; reason: "before_joined" | "withheld" | "unverified_sender" | "before_device" | "unknown" }
  | { kind: "unsupported" };

/** Someone whose read receipt is on a message. */
export interface Reader {
  user_id: string;
  name: string;
  avatar: string | null;
  /** When they read it (ms), if known. */
  ts: number | null;
}

export interface MessageEntry {
  /** Event ID ($…) or local transaction ID: pass it back for actions. */
  item_id: string;
  sender: string;
  sender_name: string;
  sender_avatar: string | null;
  is_own: boolean;
  timestamp: number;
  content: MessageContent;
  is_edited: boolean;
  only_emojis: boolean;
  can_reply: boolean;
  can_edit: boolean;
  can_delete: boolean;
  reply_to: ReplyPreview | null;
  reactions: Reaction[];
  send_state: "sending" | "failed" | null;
  /** Still our local copy; once sent it carries the event ID the server's copy will have. */
  local?: boolean;
  /** While a photo/video/file goes up: 0–1. */
  upload_progress: number | null;
  /** Not sent: these people (verified before) reset their encryption since. */
  identity_changed: string[];
  /** Others whose latest read receipt is this message. */
  seen_by: Reader[];
  /** Mentions us (or @room). */
  mentions_me: boolean;
  /** Replies in the thread started on this message. */
  thread: ThreadInfo | null;
}

/** Element-compatible message effects. */
export type Effect = "confetti" | "fireworks" | "hearts" | "snowfall" | "rainfall" | "space_invaders";
export type AppTheme = "system" | "light" | "dark" | "amoled";

export type TimelineEntry = { key: string } & (
  | ({ type: "message" } & MessageEntry)
  | { type: "notice"; text: string; action?: "theme" }
  | { type: "date_divider"; timestamp: number }
  | { type: "read_marker" }
  | { type: "timeline_start" }
  | { type: "hidden" }
);

/** Join (or start) the room's call: returns where to connect with livekit-client. */
/** `encrypted`: encrypt our media end to end (encrypted room). */
export const joinCall = (roomId: string, video: boolean) =>
  invoke<{ url: string; jwt: string; encrypted: boolean; rang: boolean }>("join_call", { roomId, video });

/** A space's banner (mxc), AlwyChat's own (other apps don't show it). */
export const spaceBanner = (roomId: string) => invoke<string | null>("space_banner", { roomId });
/** Set a space's banner (base64 JPEG) or remove it (null). */
export const setSpaceBanner = (roomId: string, image: string | null) => invoke<void>("set_space_banner", { roomId, image });

/** View-once messages we opened (any of our devices). */
export const viewedOnce = () => invoke<string[]>("viewed_once");
/** Open a view-once message: remembered, and its sender is told (their app deletes it). */
export const openViewOnce = (roomId: string, eventId: string) => invoke<void>("open_view_once", { roomId, eventId });


/** A chat's own soundboard sound (built-in ones live in the UI). */
export interface Sound {
  id: string;
  name: string;
  emoji: string | null;
  /** `mxc://` of the WAV. */
  url: string;
  mime: string;
  duration_ms: number;
  by: string | null;
}
export const roomSounds = (roomId: string) => invoke<Sound[]>("room_sounds", { roomId });
/** When the call in a chat began (oldest join among the people in it now), ms since epoch. */
export const callStartedAt = (roomId: string) => invoke<number | null>("call_started_at", { roomId });
export const hiddenBuiltinSounds = (roomId: string) => invoke<string[]>("hidden_builtin_sounds", { roomId });
export const setHiddenBuiltinSounds = (roomId: string, hidden: string[]) => invoke<void>("set_hidden_builtin_sounds", { roomId, hidden });
export const setRoomSounds = (roomId: string, items: Sound[]) => invoke<void>("set_room_sounds", { roomId, items });
export const canEditSounds = (roomId: string) => invoke<boolean>("can_edit_sounds", { roomId });
export const uploadSound = (data: string, mime: string) => invoke<string>("upload_sound", { data, mime });
/** Linux desktop calls: play 48 kHz mono 16-bit samples (base64) on the soundboard track. */
export const nativeCallPlaySound = (pcm: string) => invoke<void>("native_call_play_sound", { pcm });

/** A call media key (Element Call's per-participant end-to-end encryption). */
export interface CallKey {
  room_id: string;
  /** LiveKit participant identities it applies to. */
  identities: string[];
  /** Key slot, 0–255. */
  index: number;
  /** Raw key, base64. */
  key: string;
  /** Ours, to encrypt with. */
  own: boolean;
}
export const callKeys = (roomId: string) => invoke<CallKey[]>("call_keys", { roomId });
export const onCallKey = (handler: (key: CallKey) => void) => listen<CallKey>("call-key", (e) => handler(e.payload));
export const leaveCall = () => invoke<void>("leave_call");
export const raiseHand = (raised: boolean) => invoke<void>("raise_hand", { raised });
export const callReact = (emoji: string, name: string) => invoke<void>("call_react", { emoji, name });
/** False once the caller left (or we joined on another device), by the server; null: unknown. */
export const ringActive = (roomId: string) => invoke<boolean | null>("ring_active", { roomId });

// ── Native calls (Linux desktop: WebKitGTK has no WebRTC, LiveKit runs in Rust) ──────────────
export interface NativeCallMember {
  identity: string;
  is_local: boolean;
  speaking: boolean;
  mic_on: boolean;
  /** Frame keys (see `nativeCallJoin`'s `onFrame`) of their camera / shared screen. */
  camera: string | null;
  screen: string | null;
  /** They share their screen, watched or not (older engines: absent). */
  sharing?: boolean;
  /** Their connection is lost (back soon, or gone after a timeout). */
  lost: boolean;
}
export type NativeCallEvent =
  | { kind: "members"; members: NativeCallMember[] }
  | { kind: "reconnecting" }
  | { kind: "connected" }
  | { kind: "screen_ended" }
  | { kind: "ended"; reason: string };

/** Whether this build runs calls natively (false in browsers and on Android). */
export const nativeCalls = () => (isTauri ? invoke<boolean>("native_calls").catch(() => false) : Promise.resolve(false));
/** Devices (empty: the system's default) and audio processing for a native call. */
export interface NativeAudioSetup {
  input: string | null;
  output: string | null;
  camera: string | null;
  noise_suppression: boolean;
  echo_cancellation: boolean;
  auto_gain: boolean;
}
export interface NativeDevice {
  id: string;
  name: string;
}
export const nativeDevices = () =>
  invoke<{ inputs: NativeDevice[]; outputs: NativeDevice[]; cameras: NativeDevice[] }>("native_devices");
export const nativeCallSetSetup = (setup: NativeAudioSetup) => invoke<void>("native_call_set_setup", { setup });
export function nativeCallJoin(
  roomId: string,
  url: string,
  token: string,
  /** Encrypt our media (the keys come from the core directly). */
  encrypted: boolean,
  micOn: boolean,
  setup: NativeAudioSetup,
  onEvent: (event: NativeCallEvent) => void,
  /** A video frame: which picture (`camera` / `screen` keys above) and its JPEG. */
  onFrame: (key: string, jpeg: Uint8Array) => void,
) {
  const channel = new Channel<NativeCallEvent>();
  channel.onmessage = onEvent;
  return invoke<void>("native_call_join", { roomId, url, token, encrypted, micOn, setup, onEvent: channel, onFrame: frameChannel(onFrame) });
}

// ── Windows screen sharing (app-side capture that follows an app; see win_share.rs) ──

export const isWindows = isTauri && /Windows/.test(navigator.userAgent);
export interface WinSource {
  /** "screen:<device>" or "window:<handle>". */
  id: string;
  kind: "screen" | "window";
  title: string;
  /** The program ("League of Legends"), for windows. */
  app: string;
  width: number;
  height: number;
}
export type WinSound = "all" | "none" | "app";
export interface WinFrameNote {
  generation: number;
  slot: number;
  width: number;
  height: number;
  stride: number;
  seq: number;
}
export type WinShareEvent =
  | { kind: "source"; title: string; app: string }
  | { kind: "waiting" }
  | { kind: "buffer"; generation: number; slot: number }
  | { kind: "ended"; reason: string };
export const winScreenSources = () => invoke<WinSource[]>("win_screen_sources");
export function winScreenStart(
  source: string,
  q: { fps: number; width: number; height: number },
  sound: WinSound,
  onFrame: (note: WinFrameNote) => void,
  onAudio: (pcm: ArrayBuffer) => void,
  onEvent: (e: WinShareEvent) => void,
) {
  const frames = new Channel<WinFrameNote>();
  frames.onmessage = onFrame;
  const audio = new Channel<ArrayBuffer>();
  audio.onmessage = onAudio;
  const events = new Channel<WinShareEvent>();
  events.onmessage = onEvent;
  return invoke<void>("win_screen_start", {
    source,
    fps: q.fps,
    maxWidth: q.width,
    maxHeight: q.height,
    sound,
    onFrame: frames,
    onAudio: audio,
    onEvent: events,
  });
}
export const winScreenStop = () => invoke<void>("win_screen_stop");
export const winScreenQuality = (q: { fps: number; width: number; height: number }) =>
  invoke<void>("win_screen_quality", { fps: q.fps, maxWidth: q.width, maxHeight: q.height });
export const winScreenSound = (sound: WinSound) => invoke<void>("win_screen_sound", { sound });

/** Video frames from the native engine: raw bytes [key length][key][JPEG]. */
function frameChannel(onFrame: (key: string, jpeg: Uint8Array) => void) {
  const frames = new Channel<ArrayBuffer>();
  frames.onmessage = (data) => {
    const bytes = new Uint8Array(data);
    const keyLength = bytes[0];
    onFrame(new TextDecoder().decode(bytes.subarray(1, 1 + keyLength)), bytes.subarray(1 + keyLength));
  };
  return frames;
}

/** Settings' camera preview through the native capture; frames under "local:preview". */
export const nativeCameraPreview = (on: boolean, camera: string | null, onFrame: (key: string, jpeg: Uint8Array) => void) =>
  invoke<void>("native_camera_preview", { on, camera, onFrame: frameChannel(onFrame) });
export const nativeCallSetCamera = (on: boolean) => invoke<void>("native_call_set_camera", { on });
export const nativeCallSetScreen = (on: boolean, q?: { fps: number; maxBitrate: number; width: number; height: number }, codec?: string) =>
  invoke<void>("native_call_set_screen", {
    on,
    fps: q?.fps ?? null,
    maxBitrate: q?.maxBitrate ?? null,
    maxWidth: q?.width ?? null,
    maxHeight: q?.height ?? null,
    codec: codec ?? null,
  });
/** Linux calls: what our screen share sends right now. */
export const nativeCallScreenStats = () =>
  invoke<{ encoder: string; fps: number; width: number; height: number; limit: string; mbps: number } | null>("native_call_screen_stats");
/** Linux calls: change the screen share's quality while sharing. */
export const nativeCallScreenQuality = (q: { fps: number; maxBitrate: number; width: number; height: number }) =>
  invoke<void>("native_call_screen_quality", { fps: q.fps, maxBitrate: q.maxBitrate, maxWidth: q.width, maxHeight: q.height });
/** Linux calls: draw our own screen share's preview or not. */
/** Linux calls: which sound goes with our shared screen (every app, none, or one app). */
export type SoundChoice = { kind: "all" } | { kind: "none" } | { kind: "app"; app: string };
export interface NativeScreenSound {
  choice: SoundChoice;
  /** Apps playing sound now (never AlwyChat itself). */
  apps: { id: string; name: string }[];
}
export const nativeCallScreenSound = () => invoke<NativeScreenSound | null>("native_call_screen_sound");
export const nativeCallSetScreenSound = (choice: SoundChoice) => invoke<void>("native_call_set_screen_sound", { choice });
/** Linux calls: watch someone's shared screen or not, hear its sound or not. */
export const nativeCallWatchScreen = (identity: string, watch: boolean, sound: boolean, volume: number) =>
  invoke<void>("native_call_watch_screen", { identity, watch, sound, volume });
export const nativeCallScreenPreview = (on: boolean) => invoke<void>("native_call_screen_preview", { on });
/** Where each native call picture is shown: key → [width, height, cover 0/1] in screen pixels. */
export const nativeCallViews = (views: Record<string, [number, number, number]>) =>
  invoke<void>("native_call_views", { views });
export const nativeCallLeave = () => invoke<void>("native_call_leave");
export const nativeCallSetMic = (on: boolean) => invoke<void>("native_call_set_mic", { on });
export const nativeCallSetDeafened = (deafened: boolean) => invoke<void>("native_call_set_deafened", { deafened });
export const nativeCallSetMutedForMe = (userId: string, muted: boolean) =>
  invoke<void>("native_call_set_muted_for_me", { userId, muted });
export const nativeCallSetSoundboardOff = (off: boolean) => invoke<void>("native_call_set_soundboard_off", { off });
/** How loud one person / others' soundboard sounds are for us (gain, 1 = as sent). */
export const nativeCallSetVolume = (userId: string, volume: number) => invoke<void>("native_call_set_volume", { userId, volume });
export const nativeCallSetSoundboardVolume = (volume: number) => invoke<void>("native_call_set_soundboard_volume", { volume });

export interface Presence {
  user_id: string;
  online: boolean;
  last_active_ago_ms: number | null;
}

/** Online / last active of these people (unknown ones are left out). */
export const getPresence = (userIds: string[]) => invoke<Presence[]>("presence", { userIds });
/** Tell the server whether we're using the app (ignored when "Show when I'm active" is off). */
export const reportActivity = (active: boolean) => invoke<void>("report_activity", { active });

export interface LinkPreview {
  url: string;
  site_name: string | null;
  title: string | null;
  description: string | null;
  /** mxc:// image. */
  image: string | null;
  image_width: number | null;
  image_height: number | null;
}

export const linkPreview = (url: string) => invoke<LinkPreview | null>("link_preview", { url });

/** What can keep notifications from arriving (always all true on desktop). */
export interface SystemStatus {
  notifications: boolean;
  batteryUnrestricted: boolean;
  backgroundData: boolean;
  /** Android 14+: incoming calls may cover the locked screen. */
  fullScreenCalls: boolean;
}

/** Read the status, or with `fix`, ask Android / open its settings page for that item. */
export const systemStatus = (fix?: "notifications" | "battery" | "backgroundData" | "fullScreenCalls" | "appSettings") =>
  invoke<SystemStatus>("system_status", { fix: fix ?? null });

/** The system's clock: `h24` when the system says (Android), else the locale of its time
 * format (Linux LC_TIME). Not in browsers. */
export const systemClock = () => invoke<{ h24: boolean | null; locale: string | null }>("system_clock");

/** A newer AlwyChat on this build's update channel (none for local builds and browsers). */
export interface UpdateInfo {
  version: string;
  notes: string | null;
}
export type UpdateProgress =
  | { kind: "downloading"; done: number; total: number | null }
  | { kind: "installing" }
  | { kind: "needs_permission" };
/** False for store builds (Google Play updates them) and local builds. */
export const updatesItself = () => (isTauri ? invoke<boolean>("updates_itself") : Promise.resolve(false));
export const updateCheck = () => (isTauri ? invoke<UpdateInfo | null>("update_check") : Promise.resolve(null));
export function updateInstall(onProgress: (progress: UpdateProgress) => void) {
  const channel = new Channel<UpdateProgress>();
  channel.onmessage = onProgress;
  return invoke<void>("update_install", { onProgress: channel });
}

/** Shared look of a chat (room state `com.alwy.chat.room.*`). */
export interface ChatStyle {
  quick_reaction: string | null;
  /** Theme preset id from `$lib/themes`. */
  theme: string | null;
  /** User ID → nickname given in this chat. */
  nicknames: Record<string, string>;
  /** `mxc://` background image (over the theme's scenery). */
  wallpaper: string | null;
  /** Disappearing messages: messages sent since `since` (ms) vanish `timer_ms` after. */
  disappearing: { timer_ms: number; since: number } | null;
  /** Shared dates: countdowns and "days together". */
  countdowns: Countdown[];
  can_edit: boolean;
}
/** A date shown in the chat. `date` is a local calendar day (YYYY-MM-DD). */
export type Countdown = { id: string; title: string; date: string; kind: "until" | "since"; emoji: string | null; yearly: boolean };
export const setCountdowns = (roomId: string, items: Countdown[]) => invoke<void>("set_countdowns", { roomId, items });
export const setDisappearing = (roomId: string, timerMs: number | null) =>
  invoke<void>("set_disappearing", { roomId, timerMs });
/** Whether the server deletes this chat's disappearing messages on time (else the sender's app). */
export const disappearingByServer = (roomId: string) => invoke<boolean>("disappearing_by_server", { roomId });

// ── Extended profile: status, time zone ─────────────────────────────────────

/** MSC4426 status: emoji and/or short text. */
export interface Status {
  text: string;
  emoji: string;
}
export interface ProfileExtras {
  user_id: string;
  status: Status | null;
  /** IANA name, e.g. "Europe/Brussels". */
  time_zone: string | null;
}
export const profileExtras = (userIds: string[]) => invoke<ProfileExtras[]>("profile_extras", { userIds });
/** null clears it. */
export const setStatus = (status: Status | null) => invoke<void>("set_status", { status });
/** null stops sharing it. */
export const setTimeZone = (timeZone: string | null) => invoke<void>("set_time_zone", { timeZone });

// ── App lock ────────────────────────────────────────────────────────────────

export interface AppLockState {
  enabled: boolean;
  biometry: "fingerprint" | "face" | null;
}
export type UnlockResult = { result: "ok" } | { result: "wrong" } | { result: "wait"; seconds: number };
export const appLockState = () => invoke<AppLockState>("app_lock_state");
/** Turn on / change (4–12 digits), or off with null. */
export const setAppLock = (pin: string | null) => invoke<void>("set_app_lock", { pin });
export const unlockApp = (pin: string) => invoke<UnlockResult>("unlock_app", { pin });
/** The system fingerprint / face prompt; true once recognised. */
export const unlockBiometric = () => invoke<boolean>("unlock_biometric");
export const setSecureScreen = (secure: boolean) => invoke<void>("set_secure_screen", { secure });
/** Android: back to the app we came from (a cancelled share). */
export const leaveApp = () => invoke<void>("leave_app");

export interface ThreadInfo {
  replies: number;
  latest_sender: string | null;
  latest_avatar: string | null;
  latest_text: string | null;
}

export function openChat(
  roomId: string,
  onDiffs: (diffs: ListDiff<TimelineEntry>[]) => void,
  onTyping: (names: string[]) => void,
  onStyle: (style: ChatStyle) => void,
  onPins: (pins: Pins) => void,
  /** Open on this message (a search result) instead of the latest ones. */
  focus: string | null = null,
) {
  const diffs = new Channel<ListDiff<TimelineEntry>[]>();
  diffs.onmessage = onDiffs;
  const typing = new Channel<string[]>();
  typing.onmessage = onTyping;
  const style = new Channel<ChatStyle>();
  style.onmessage = onStyle;
  const pins = new Channel<Pins>();
  pins.onmessage = onPins;
  return invoke<void>("open_chat", { roomId, onDiffs: diffs, onTyping: typing, onStyle: style, onPins: pins, focus });
}
/**
 * Open the thread started on `root` in the open chat. Until closed, passing `root` where a
 * command takes a room ID (send, react, edit, delete, load older, mark read…) acts on the thread.
 */
export function openThread(roomId: string, root: string, onDiffs: (diffs: ListDiff<TimelineEntry>[]) => void) {
  const diffs = new Channel<ListDiff<TimelineEntry>[]>();
  diffs.onmessage = onDiffs;
  return invoke<void>("open_thread", { roomId, root, onDiffs: diffs });
}
export const closeThread = () => invoke<void>("close_thread");
/** Newer messages of a chat opened on a search result; resolves to true at the newest. */
export const loadNewer = (roomId: string) => invoke<boolean>("load_newer", { roomId });

// ── Spaces ──────────────────────────────────────────────────────────────────

export interface SpaceInfo {
  id: string;
  name: string;
  avatar: string | null;
  /** Joined chats inside it, at any depth. */
  rooms: string[];
  /** People who joined it (absent in lists saved by older versions). */
  members?: number;
  /** Anyone can find and join it. */
  public?: boolean;
}
export interface CallMember {
  user_id: string;
  name: string;
  avatar: string | null;
}

export interface SpaceChild {
  id: string;
  name: string;
  avatar: string | null;
  topic: string | null;
  members: number;
  is_space: boolean;
  is_voice: boolean;
  joined: boolean;
  suggested: boolean;
  via: string[];
}
/** Which space chats also appear in "Chats" (synced between devices). */
export interface ChatListPrefs {
  show_space_chats: boolean;
  spaces: Record<string, boolean>;
  rooms: Record<string, boolean>;
  /** Custom chat-list folders, in display order. */
  folders: Folder[];
  /** The Spaces tab's order: space IDs and group IDs (unlisted spaces come after). */
  space_order: string[];
  /** Groups of spaces (Discord's server folders), each with its spaces in order. */
  space_groups: SpaceGroup[];
  /** The reactions offered first under a message (empty = the app's own list). */
  reactions?: string[];
  /** The same for single chats (wins over `reactions`). */
  room_reactions?: Record<string, string[]>;
}

/** A named group of top-level spaces in the Spaces tab. */
export interface SpaceGroup {
  id: string;
  name: string;
  spaces: string[];
}

/** A chat-list folder: chats picked by type and/or by hand. */
export interface Folder {
  id: string;
  name: string;
  /** Every 1:1 chat. */
  people: boolean;
  /** Every group (space chats only when they show in "Chats"). */
  groups: boolean;
  /** Always in. */
  rooms: string[];
  /** Never in. */
  exclude: string[];
  unread_only: boolean;
  hide_muted: boolean;
}

export function subscribeSpaces(onSpaces: (spaces: SpaceInfo[]) => void) {
  const channel = new Channel<SpaceInfo[]>();
  channel.onmessage = onSpaces;
  return invoke<void>("subscribe_spaces", { onSpaces: channel });
}
export function openSpace(spaceId: string, onChildren: (children: SpaceChild[]) => void) {
  const channel = new Channel<SpaceChild[]>();
  channel.onmessage = onChildren;
  return invoke<void>("open_space", { spaceId, onChildren: channel });
}
export const closeSpace = () => invoke<void>("close_space");
/** A chat the list doesn't show (an upgraded chat's older version): a snapshot. */
export const roomSummary = (roomId: string) => invoke<RoomSummary>("room_summary", { roomId });
export const joinRoom = (roomId: string, via: string[]) => invoke<void>("join_room", { roomId, via });
export const canAddToSpace = (spaceId: string) => invoke<boolean>("can_add_to_space", { spaceId });
/** Put a space's children in this order (saved in the space, other apps follow it). */
export const reorderSpace = (spaceId: string, ids: string[]) => invoke<void>("reorder_space", { spaceId, ids });
export const createVoiceChannel = (spaceId: string, name: string) =>
  invoke<string>("create_voice_channel", { spaceId, name });
export const getChatListPrefs = () => invoke<ChatListPrefs>("chat_list_prefs");
export const setChatListPrefs = (prefs: ChatListPrefs) => invoke<void>("set_chat_list_prefs", { prefs });

// ── Search & shared media ───────────────────────────────────────────────────

/** Photos+videos, files (incl. audio/voice) or messages with links. */
export type KindFilter = "media" | "files" | "links";

export interface SearchHit {
  room_id: string;
  room_name: string;
  room_avatar: string | null;
  event_id: string;
  sender: string;
  sender_name: string;
  is_own: boolean;
  timestamp: number;
  kind: string;
  /** The matching part; matches are between \u0002 and \u0003. */
  snippet: string;
  media: string | null;
}

export interface SharedItem {
  event_id: string;
  sender_name: string;
  timestamp: number;
  kind: string;
  media: string | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  filename: string | null;
  size: number | null;
  text: string | null;
  url: string | null;
}

export interface SearchStatus {
  messages: number;
  chats_done: number;
  chats: number;
  indexing: boolean;
  chat_done: boolean | null;
}

export const searchMessages = (
  query: string,
  opts: { roomId?: string | null; sender?: string | null; kind?: KindFilter | null; before?: number | null } = {},
) =>
  invoke<SearchHit[]>("search_messages", {
    query,
    roomId: opts.roomId ?? null,
    sender: opts.sender ?? null,
    kind: opts.kind ?? null,
    before: opts.before ?? null,
  });
export const sharedMedia = (roomId: string, kind: KindFilter, before: number | null = null, filter: string | null = null) =>
  invoke<SharedItem[]>("shared_media", { roomId, kind, before, filter });
export const searchStatus = (roomId: string | null = null) => invoke<SearchStatus>("search_status", { roomId });
export const startSearchBackfill = () => invoke<void>("start_search_backfill");

export interface PinnedMessage {
  event_id: string;
  sender_name: string;
  preview: string;
}

/** The chat's pinned messages, most recently pinned first. */
export interface Pins {
  messages: PinnedMessage[];
  can_pin: boolean;
}

export interface PollAnswer {
  id: string;
  text: string;
  votes: number;
  mine: boolean;
  /** Who chose it, once results are visible (open poll, or ended). */
  voters: Reader[];
}

export const createPoll = (roomId: string, question: string, answers: string[], disclosed: boolean, multiple: boolean) =>
  invoke<void>("create_poll", { roomId, question, answers, disclosed, multiple });
export const votePoll = (roomId: string, pollId: string, answers: string[]) =>
  invoke<void>("vote_poll", { roomId, pollId, answers });
export const endPoll = (roomId: string, pollId: string) => invoke<void>("end_poll", { roomId, pollId });

/** Copies of messages (event IDs) from `roomId`, sent to `targetRoomId`. Resolves to how many. */
export const forwardMessages = (roomId: string, eventIds: string[], targetRoomId: string) =>
  invoke<number>("forward_messages", { roomId, eventIds, targetRoomId });

export const pinMessage = (roomId: string, eventId: string, pin: boolean) =>
  invoke<void>("pin_message", { roomId, eventId, pin });

export const setQuickReaction = (roomId: string, emoji: string | null) =>
  invoke<void>("set_quick_reaction", { roomId, emoji });
export const setTheme = (roomId: string, preset: string | null, wallpaper: string | null = null) =>
  invoke<void>("set_theme", { roomId, preset, wallpaper });
/** A chat background image (base64 JPEG) → its `mxc://` URI, for `setTheme`. */
export const uploadWallpaper = (image: string) => invoke<string>("upload_wallpaper", { image });
export const setNickname = (roomId: string, userId: string, nickname: string | null) =>
  invoke<void>("set_nickname", { roomId, userId, nickname });

export const setTyping = (roomId: string, typing: boolean) =>
  invoke<void>("set_typing", { roomId, typing });
export const editMessage = (roomId: string, itemId: string, body: string, mentions: MentionInput[]) =>
  invoke<void>("edit_message", { roomId, itemId, body, mentions });
export const deleteMessage = (roomId: string, itemId: string) =>
  invoke<void>("delete_message", { roomId, itemId });

export interface Revision {
  text: string;
  timestamp: number | null;
}
export const editHistory = (roomId: string, eventId: string) =>
  invoke<Revision[]>("edit_history", { roomId, eventId });

export interface GalleryRef {
  id: string;
  index: number;
  count: number;
}

export interface SendMeta {
  caption?: string | null;
  gallery?: GalleryRef | null;
  viewOnce?: boolean;
  /** For videos: read by `probeVideo` before sending. */
  video?: VideoMeta | null;
}

const base64Of = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Send a photo/video/file to the open chat (bytes as a raw IPC body, metadata in headers). */
export async function sendFile(
  roomId: string,
  file: File,
  meta: SendMeta = {},
) {
  // A video's preview frame travels after the file's own bytes.
  const preview = meta.video?.thumbnail ?? null;
  const bytes = new Uint8Array(await new Blob(preview ? [file, preview] : [file]).arrayBuffer());
  const info = {
    filename: file.name || "file",
    mime: file.type || null,
    caption: meta.caption ?? null,
    gallery: meta.gallery ?? null,
    view_once: !!meta.viewOnce,
    video: meta.video
      ? { width: meta.video.width, height: meta.video.height, duration_ms: meta.video.duration_ms, thumbnail_len: preview?.size ?? 0 }
      : null,
  };
  if (isWeb) return invoke<void>("send_file", { roomId, file: info, bytes });
  return invoke<void>("send_file", bytes, {
    headers: { "x-room": encodeURIComponent(roomId), "x-file": encodeURIComponent(JSON.stringify(info)) },
  });
}

/** A file chosen in Android's system picker, copied into the app's cache until it's sent. */
export interface Picked {
  path: string;
  name: string;
  mime: string;
  size: number;
}

/** Send a recorded voice message (base64: the Android webview can't pass raw bytes). */
export async function sendVoice(
  roomId: string,
  recording: { blob: Blob; mime: string; durationMs: number; waveform: number[] },
) {
  const audio = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(recording.blob);
  });
  return invoke<void>("send_voice", {
    roomId,
    audio,
    mime: recording.mime,
    durationMs: recording.durationMs,
    waveform: recording.waveform,
  });
}

/** Android: open the photo picker ("media") or the document picker ("files"). */
/** "photo": a single photo (avatars, banners, emoji); "media": photos and videos, several. */
export const pickFiles = (kind: "media" | "photo" | "files") => invoke<Picked[]>("pick_files", { kind });
/** Android: the phone's camera app; empty when cancelled. */
export const capture = (kind: "photo" | "video") => invoke<Picked[]>("capture", { kind });

/** Android: send a picked file (the webview can't hand raw bytes to Rust there). */
export async function sendPicked(roomId: string, picked: Picked, meta: SendMeta = {}) {
  const file = {
    filename: picked.name,
    mime: picked.mime,
    caption: meta.caption ?? null,
    gallery: meta.gallery ?? null,
    view_once: !!meta.viewOnce,
    video: meta.video
      ? {
          width: meta.video.width,
          height: meta.video.height,
          duration_ms: meta.video.duration_ms,
          thumbnail: meta.video.thumbnail ? await base64Of(meta.video.thumbnail) : null,
        }
      : null,
  };
  return invoke<void>("send_picked", { roomId, path: picked.path, file });
}

/** Android: a photo edited before sending (JPEG, base64), saved as a file waiting to be sent. */
const saveBlobPart = (name: string, mime: string, data: string, appendTo: string | null) =>
  invoke<Picked>("save_blob", { name, mime, data, appendTo });

/** A file made in the app (edited photo, camera shot) as a waiting picked file (Android). */
export async function saveBlob(name: string, blob: Blob): Promise<Picked> {
  const PART = 2 * 1024 * 1024;
  let picked: Picked | null = null;
  for (let at = 0; at < blob.size || !picked; at += PART) {
    const bytes = new Uint8Array(await blob.slice(at, at + PART).arrayBuffer());
    let binary = "";
    for (let k = 0; k < bytes.length; k += 0x8000) binary += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    picked = await saveBlobPart(name, blob.type || "application/octet-stream", btoa(binary), picked?.path ?? null);
  }
  return picked;
}
export const discardPicked = (picked: Picked) =>
  invoke<void>("discard_picked", { path: picked.path }).catch(() => {});

/** The chat's own HD choice; null = follow the app default. */
export const chatMediaHd = (roomId: string) => invoke<boolean | null>("chat_media_hd", { roomId });
export const setChatMediaHd = (roomId: string, hd: boolean | null) =>
  invoke<void>("set_chat_media_hd", { roomId, hd });

/** Saves to ~/Pictures/AlwyChat (photos/videos) or Downloads; resolves to the file path. */
/** Open a file message in another app, save it where the user picks (Android), or to Downloads. */
export const fileAction = (media: string, action: "open" | "save_as" | "downloads") =>
  isWeb ? download(media) : invoke<string | null>("file_action", { media, action });
export const saveMedia = (media: string, toGallery: boolean) =>
  isWeb ? download(media) : invoke<string>("save_media", { media, toGallery });

/** Web version: the browser downloads the (decrypted) file; resolves to where it goes. */
async function download(media: string): Promise<string> {
  const name = await invoke<string>("media_filename", { media }).catch(() => "file");
  const response = await fetch(eventMediaUrl(media));
  if (!response.ok) throw new Error(`download failed (${response.status})`);
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: name || "file" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return `Downloads/${name}`;
}

// ── Chat list actions ────────────────────────────────────────────────────────

export const setPinned = (roomId: string, pinned: boolean) =>
  invoke<void>("set_pinned", { roomId, pinned });
export const setArchived = (roomId: string, archived: boolean) =>
  invoke<void>("set_archived", { roomId, archived });
/** Timed mutes (room → end, ms) and muted spaces (see core mutes.rs). */
export interface Mutes {
  rooms: Record<string, number>;
  spaces: Record<string, { until: number | null; rooms: string[] }>;
}
export const getMutes = () => invoke<Mutes>("mutes");
export const applyMutes = () => invoke<Mutes>("apply_mutes");
/** `until`: ms since 1970, or null = until turned back on. */
export const muteRoom = (roomId: string, until: number | null) => invoke<void>("mute_room", { roomId, until });
export const unmuteRoom = (roomId: string) => invoke<void>("unmute_room", { roomId });
export const muteSpace = (spaceId: string, until: number | null) => invoke<void>("mute_space", { spaceId, until });
export const unmuteSpace = (spaceId: string) => invoke<void>("unmute_space", { spaceId });
export const setMarkedUnread = (roomId: string, unread: boolean) =>
  invoke<void>("set_marked_unread", { roomId, unread });

// ── Settings ─────────────────────────────────────────────────────────────────

/** Where messages go: automatic (left on wide screens, bubbles elsewhere), bubbles, left. */
export type MessageLayout = "auto" | "bubbles" | "left";

export interface Settings {
  send_read_receipts: boolean;
  send_typing: boolean;
  share_presence: boolean;
  notifications: boolean;
  /** Photos in original quality by default (chats can override). */
  hd_media: boolean;
  /** Play message effects (confetti, snow…). */
  chat_effects: boolean;
  app_theme: AppTheme;
  /** App lock: ask again after this long in the background (0 = every time). */
  app_lock_after_s: number;
  app_lock_biometric: boolean;
  /** Android: blank in the app switcher, no screenshots. */
  hide_in_switcher: boolean;
  /** Enter sends (Shift+Enter: new line); off: Ctrl+Enter sends. */
  enter_sends: boolean;
  /** Text size in percent. */
  text_scale: number;
  message_layout: MessageLayout;
  /** Chats whose new photos/videos from others are saved to the gallery (this device). */
  auto_save_rooms: string[];
  /** Leave deleted messages out of chats (chats can override it on this device). */
  hide_deleted: boolean;
  scroll_hides_keyboard: boolean;
  /** Chat themes' backgrounds stand still (this device). */
  still_backgrounds: boolean;
}
/** Android: dark system bar icons on a light theme, and the colour behind the bars. */
export const setSystemBars = (light: boolean, background: string) =>
  invoke<void>("set_system_bars", { light, background });
export const getSettings = () => invoke<Settings>("get_settings");
export const setSettings = (settings: Settings) => invoke<void>("set_settings", { settings });

export const closeChat = () => invoke<void>("close_chat");
/** The latest messages of a chat that isn't open (the core keeps it ready to open). */
export const peekChat = (roomId: string) => invoke<TimelineEntry[]>("peek_chat", { roomId });
/** Resolves to true once the start of the room is reached. */
export const loadOlder = (roomId: string) => invoke<boolean>("load_older", { roomId });
/** A mention picked in the composer; `text` is what the draft shows (e.g. "@Léa"). */
export interface MentionInput {
  user_id: string;
  text: string;
}

export interface Member {
  user_id: string;
  name: string;
  avatar: string | null;
  is_me: boolean;
}

export const sendMessage = (
  roomId: string,
  body: string,
  replyTo: string | null,
  mentions: MentionInput[] = [],
  emotes: EmoteInput[] = [],
) => invoke<void>("send_message", { roomId, body, mentions, replyTo, emotes });

/** Custom emoji / sticker packs (MSC2545). */
export type Emote = {
  shortcode: string;
  url: string;
  body: string | null;
  emoticon: boolean;
  sticker: boolean;
  info: Record<string, unknown> | null;
};
export type EmotePack = { id: string; name: string; avatar: string | null; emotes: Emote[]; editable: boolean };
/** A custom emoji used in a message being sent (`:shortcode:` in the text). */
export type EmoteInput = { shortcode: string; url: string };
export const emotePacks = (roomId: string | null) => invoke<EmotePack[]>("emote_packs", { roomId });
export const sendSticker = (roomId: string, url: string, body: string, info: Record<string, unknown> | null) =>
  invoke<void>("send_sticker", { roomId, url, body, info });
export const addOwnEmote = (shortcode: string, url: string, info: Record<string, unknown> | null, emoticon: boolean, sticker: boolean) =>
  invoke<void>("add_own_emote", { shortcode, url, info, emoticon, sticker });
export const removeOwnEmote = (shortcode: string) => invoke<void>("remove_own_emote", { shortcode });
/** An emoji image (base64) → its mxc:// address. */
export const uploadEmote = (image: string, mime: string) => invoke<string>("upload_emote", { image, mime });
export const roomMembers = (roomId: string) => invoke<Member[]>("room_members", { roomId });
export const toggleReaction = (roomId: string, itemId: string, key: string) =>
  invoke<void>("toggle_reaction", { roomId, itemId, key });
export const markRead = (roomId: string) => invoke<void>("mark_read", { roomId });
/** A line in the app's log (target "ui"), for diagnosing. */
export const logUi = (message: string) => invoke<void>("log_ui_error", { message }).catch(() => {});
/** Open a link from a message in the system browser (never inside the app's webview). */
// In a bubble, the bubble folds first so the browser opens in front of it.
export const openExternal = (url: string) => (isBubble ? leaveBubble({ url }) : openUrl(url));

// ── Encryption ───────────────────────────────────────────────────────────────

export interface EncryptionStatus {
  device_verified: boolean;
  recovery: "unknown" | "enabled" | "incomplete" | "disabled";
  can_verify_with_device: boolean;
}

export interface VerificationEmoji {
  symbol: string;
  description: string;
}

export type VerificationUpdate =
  | { state: "requested" }
  | { state: "incoming"; from: string }
  | { state: "ready" }
  /** QR codes possible: `qr` (SVG) to be scanned by the other device, and/or scan theirs. */
  | { state: "choose"; qr: string | null; can_scan: boolean }
  /** The other device scanned our code: confirm it says so. */
  | { state: "qr_scanned" }
  | { state: "emojis"; emojis: VerificationEmoji[] }
  | { state: "confirmed" }
  | { state: "done" }
  | { state: "cancelled"; reason: string };

export function subscribeEncryption(
  onStatus: (status: EncryptionStatus) => void,
  onVerification: (update: VerificationUpdate) => void,
) {
  const status = new Channel<EncryptionStatus>();
  status.onmessage = onStatus;
  const verification = new Channel<VerificationUpdate>();
  verification.onmessage = onVerification;
  return invoke<void>("subscribe_encryption", { onStatus: status, onVerification: verification });
}

export const recover = (key: string) => invoke<void>("recover", { key });
export const verifyThisDevice = () => invoke<void>("verify_this_device");
export const acceptVerification = () => invoke<void>("accept_verification");
export const confirmEmojis = (matching: boolean) => invoke<void>("confirm_emojis", { matching });
export const cancelVerification = () => invoke<void>("cancel_verification");
/** This device can scan QR codes (a camera). */
export const setCanScanQr = (can: boolean) => invoke<void>("set_can_scan_qr", { can });
export const startEmojiVerification = () => invoke<void>("start_emoji_verification");
/** A greyscale camera frame (base64, one byte per pixel): true once the code is read. */
export const scanVerificationFrame = (width: number, height: number, luma: string) =>
  invoke<boolean>("scan_verification_frame", { width, height, luma });
export const confirmQrScanned = (ok: boolean) => invoke<void>("confirm_qr_scanned", { ok });

// ---- Managing chats, spaces and the account ----

export interface UserResult {
  user_id: string;
  name: string;
  avatar: string | null;
}

export interface InviteInfo {
  inviter_id: string;
  inviter_name: string | null;
  inviter_avatar: string | null;
  is_space: boolean;
  topic: string | null;
  members: number;
}

export interface NewRoom {
  kind: "group" | "space";
  name: string;
  topic: string;
  /** Invite only, members of `parent`, or anyone with the link. */
  access: "private" | "space" | "public";
  encrypted: boolean;
  parent: string | null;
  invite: string[];
}

export interface MemberInfo {
  user_id: string;
  name: string;
  avatar: string | null;
  is_me: boolean;
  power: number;
  membership: "join" | "invite" | "ban" | "knock" | "leave";
}

export interface RoomDetails {
  id: string;
  name: string;
  topic: string | null;
  avatar: string | null;
  /** Its own name (a 1:1 chat without one shows the person's). */
  has_name: boolean;
  alias: string | null;
  is_space: boolean;
  is_dm: boolean;
  encrypted: boolean;
  join_rule: string;
  allow_spaces: string[];
  history: string;
  members: number;
  notify: "all" | "mentions" | "mute";
  notify_custom: boolean;
  my_power: number;
  /** Level needed per permission key (power-levels key or event type). */
  levels: Record<string, number>;
  parent_spaces: string[];
}

export interface DeviceInfo {
  device_id: string;
  name: string | null;
  last_seen_ip: string | null;
  last_seen_ts: number | null;
  is_current: boolean;
  verified: boolean | null;
}

export interface SecurityStatus {
  recovery: string;
  backup: string;
  cross_signed: boolean;
}

export interface NotificationRules {
  keywords: string[];
  room_mentions: boolean;
  invites: boolean;
}

export const inviteInfo = (roomId: string) => invoke<InviteInfo>("invite_info", { roomId });
export const acceptInvite = (roomId: string) => invoke<void>("accept_invite", { roomId });
/** Decline an invite, or leave a chat or space. */
export const leaveRoom = (roomId: string) => invoke<void>("leave_room", { roomId });
export const searchUsers = (term: string) => invoke<UserResult[]>("search_users", { term });
export const openDm = (userId: string) => invoke<string>("open_dm", { userId });
/** Our "Saved messages" chat (only us in it), if it exists. */
export const savedMessagesId = () => invoke<string | null>("saved_messages_id");
/** Our "Saved messages" chat, created on first use. */
export const openSavedMessages = () => invoke<string>("open_saved_messages");
export const createRoom = (room: NewRoom) => invoke<string>("create_room", { room });
export const joinAddress = (address: string) => invoke<string>("join_address", { address });
export const spaceRoomsJoined = (spaceId: string) => invoke<string[]>("space_rooms_joined", { spaceId });
export const members = (roomId: string) => invoke<MemberInfo[]>("members", { roomId });
export const inviteUser = (roomId: string, userId: string) => invoke<void>("invite_user", { roomId, userId });
export const moderate = (roomId: string, userId: string, action: "kick" | "ban" | "unban", reason: string | null = null) =>
  invoke<void>("moderate", { roomId, userId, action, reason });
export const setUserPower = (roomId: string, userId: string, power: number) =>
  invoke<void>("set_user_power", { roomId, userId, power });
export const setPermission = (roomId: string, key: string, power: number) =>
  invoke<void>("set_permission", { roomId, key, power });
export const roomDetails = (roomId: string) => invoke<RoomDetails>("room_details", { roomId });
export const setRoomName = (roomId: string, name: string) => invoke<void>("set_room_name", { roomId, name });
export const setRoomTopic = (roomId: string, topic: string) => invoke<void>("set_room_topic", { roomId, topic });
export const setRoomAvatar = (roomId: string, image: string | null, mime = "image/jpeg") =>
  invoke<void>("set_room_avatar", { roomId, image, mime });
export const setJoinRule = (roomId: string, rule: string, spaces: string[] = []) =>
  invoke<void>("set_join_rule", { roomId, rule, spaces });
export const setHistoryVisibility = (roomId: string, history: string) =>
  invoke<void>("set_history_visibility", { roomId, history });
export const enableRoomEncryption = (roomId: string) => invoke<void>("enable_room_encryption", { roomId });
export const setNotifyMode = (roomId: string, mode: "all" | "mentions" | "mute" | "default") =>
  invoke<void>("set_notify_mode", { roomId, mode });
export const reportRoom = (roomId: string, reason: string) => invoke<void>("report_room", { roomId, reason });
export const addToSpace = (spaceId: string, roomId: string) => invoke<void>("add_to_space", { spaceId, roomId });
/** A space's categories (its sub-spaces, Discord-style sections) with their chats. */
export type SpaceCategory = { id: string; name: string; joined: boolean; children: SpaceChild[] };
export const spaceCategories = (spaceId: string) => invoke<SpaceCategory[]>("space_categories", { spaceId });
export const removeFromSpace = (spaceId: string, roomId: string) =>
  invoke<void>("remove_from_space", { spaceId, roomId });
export const setSuggested = (spaceId: string, roomId: string, suggested: boolean) =>
  invoke<void>("set_suggested", { spaceId, roomId, suggested });
export const ownProfile = () => invoke<UserResult>("own_profile");
export const setDisplayName = (name: string) => invoke<void>("set_display_name", { name });
export const setOwnAvatar = (image: string | null, mime = "image/jpeg") => invoke<void>("set_own_avatar", { image, mime });
export const userProfile = (userId: string) => invoke<UserResult>("user_profile", { userId });
export const devices = () => invoke<DeviceInfo[]>("devices");
export const renameDevice = (deviceId: string, name: string) => invoke<void>("rename_device", { deviceId, name });
/** The account page: "profile", "devices", "sign_out:<device>", "deactivate", "reset_identity". */
export const accountUrl = (action: string) => invoke<string>("account_url", { action });
export const securityStatus = () => invoke<SecurityStatus>("security_status");
export const newRecoveryKey = () => invoke<string>("new_recovery_key");
/** New encryption keys made on this device: the server's approval page (or null if none needed). */
export const beginIdentityReset = () => invoke<string | null>("begin_identity_reset");
export const finishIdentityReset = () => invoke<void>("finish_identity_reset");
export const cancelIdentityReset = () => invoke<void>("cancel_identity_reset");
export const ignoredUsers = () => invoke<UserResult[]>("ignored_users");
export const setIgnored = (userId: string, ignored: boolean) => invoke<void>("set_ignored", { userId, ignored });
export const notificationRules = () => invoke<NotificationRules>("notification_rules");
export const setNotificationRule = (rule: "room_mentions" | "invites", enabled: boolean) =>
  invoke<void>("set_notification_rule", { rule, enabled });
export const setKeyword = (keyword: string, add: boolean) => invoke<void>("set_keyword", { keyword, add });
export const appVersion = () => getVersion();
/** What the last crash left (Rust panic or Android Java crash), until sent or dismissed. */
export const lastCrash = () => invoke<string | null>("last_crash");
export const dismissCrash = () => invoke<void>("dismiss_crash");
/** A problem report to a chat: `message`, plus the recent log as a file with `includeLog`. */
export const sendReport = (roomId: string, message: string, includeLog: boolean) =>
  invoke<void>("send_report", { roomId, message, includeLog });

/** What another app shared with us (Android "Share" → AlwyChat), taken once. */
export interface IncomingShare {
  text?: string | null;
  files: Picked[];
  /** iPhone: the chat picked among the share sheet's suggestions. */
  room?: string | null;
}
export const takeShare = () => invoke<IncomingShare>("take_share");
/** iPhone: the share extension opened the app; the share waits to be taken. */
export const onShareArrived = (handler: () => void) => listen("share-arrived", handler);
/** iPhone: we wrote in this chat, so the share sheet suggests it (no-op elsewhere). */
export const donateChat = (roomId: string, name: string, avatar: string | null) =>
  invoke<void>("donate_chat", { roomId, name, avatar });
/** Android: images, GIFs and stickers the keyboard inserted, copied like picked files. */
export const takeKeyboardContent = () => invoke<IncomingShare>("take_keyboard_content");
export const sendLocation = (roomId: string, geoUri: string, description = "") =>
  invoke<void>("send_location", { roomId, geoUri, description });

export type ConnectionStatus = "connecting" | "online" | "offline" | "error";
export function subscribeConnection(onStatus: (status: ConnectionStatus) => void) {
  const channel = new Channel<ConnectionStatus>();
  channel.onmessage = onStatus;
  return invoke<void>("subscribe_connection", { onStatus: channel });
}
/** Back in front: make sure the sync runs. */
export const resumeSync = () => invoke<void>("resume_sync");
/** Resolves to the share's ID, for `updateLiveLocation`. */
export const startLiveLocation = (roomId: string, durationMs: number, geoUri: string) =>
  invoke<string>("start_live_location", { roomId, durationMs, geoUri });
export const updateLiveLocation = (roomId: string, shareId: string, geoUri: string) =>
  invoke<void>("update_live_location", { roomId, shareId, geoUri });
export const stopLiveLocation = (roomId: string) => invoke<void>("stop_live_location", { roomId });
/** Send a message that failed again. */
/** Accept the new encryption identity of `users` (they reset it) and send the message. */
export const sendDespiteIdentityChanges = (roomId: string, itemId: string, users: string[]) =>
  invoke<void>("send_despite_identity_changes", { roomId, itemId, users });
export const retrySend = (roomId: string, itemId: string) => invoke<void>("retry_send", { roomId, itemId });

export interface PushTestResult {
  permission: boolean;
  token: boolean;
  /** When the last real push reached this phone (ms; 0 = never). */
  last_push: number;
  /** Private gateway: a sample notification was shown instead of a real one. */
  sample_shown: boolean;
  registered?: boolean;
  gateway_ok?: boolean;
  rejected?: boolean;
  /** The gateway is reachable by the homeserver only (can't be tested from the phone). */
  internal?: boolean;
  error?: string | null;
}
/** Android: check push end to end; a test notification should appear. */
export const testPush = () => invoke<PushTestResult>("test_push");

/** UnifiedPush on this phone: distributor apps (ntfy…), the one in use, our endpoint. */
export interface UnifiedPushStatus {
  distributors: { id: string; name: string }[];
  current: string | null;
  endpoint: string | null;
}
/** Android: null elsewhere. */
export const unifiedPush = () => invoke<UnifiedPushStatus | null>("unified_push");
/** Use a UnifiedPush distributor (package), or Google's Firebase again (null). */
export const useUnifiedPush = (distributor: string | null) => invoke<void>("use_unified_push", { distributor });

export interface DayCount {
  /** Start of the (UTC) day, ms. */
  day: number;
  mine: number;
  others: number;
}
export interface Activity {
  days: DayCount[];
  /** False while older messages are still being indexed. */
  complete: boolean;
}
export const messageActivity = (roomId: string) => invoke<Activity>("message_activity", { roomId });
/** The first message on or after `ts` (ms). */
export const messageAt = (roomId: string, ts: number) => invoke<string | null>("message_at", { roomId, ts });
