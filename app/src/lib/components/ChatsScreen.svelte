<script lang="ts">
  import { holdUntilLift } from "$lib/touchHold";
  import { inBody } from "$lib/layout";
  import { coreTexts } from "$lib/coreText";
  import { tr, trc } from "$lib/i18n/index.svelte";
  import Settings from "@lucide/svelte/icons/settings";
  import Smile from "@lucide/svelte/icons/smile";
  import Bookmark from "@lucide/svelte/icons/bookmark";
  import Headphones from "@lucide/svelte/icons/headphones";
  import Copy from "@lucide/svelte/icons/copy";
  import UserRound from "@lucide/svelte/icons/user-round";
  import ContextMenu from "./ContextMenu.svelte";
  import { contextMenu } from "$lib/stores/menu.svelte";
  import MessageCircle from "@lucide/svelte/icons/message-circle";
  import LayoutGrid from "@lucide/svelte/icons/layout-grid";
  import { inFolder, isUnread, spaces } from "$lib/stores/spaces.svelte";
  import FolderPage from "./FolderPage.svelte";
  import FolderPlus from "@lucide/svelte/icons/folder-plus";
  import FolderMinus from "@lucide/svelte/icons/folder-minus";
  import Pin from "@lucide/svelte/icons/pin";
  import PinOff from "@lucide/svelte/icons/pin-off";
  import Bell from "@lucide/svelte/icons/bell";
  import BellOff from "@lucide/svelte/icons/bell-off";
  import MailOpen from "@lucide/svelte/icons/mail-open";
  import Mail from "@lucide/svelte/icons/mail";
  import Archive from "@lucide/svelte/icons/archive";
  import ArchiveRestore from "@lucide/svelte/icons/archive-restore";
  import Plus from "@lucide/svelte/icons/plus";
  import SpacesPane from "./SpacesPane.svelte";
  import { viewOnce } from "$lib/stores/viewOnce.svelte";
  import { onMount, untrack } from "svelte";
  import { friendlyError } from "$lib/errors";
  import logo from "$lib/assets/logo.svg";
  import Download from "@lucide/svelte/icons/download";
  import { updates } from "$lib/stores/updates.svelte";
  import ProgressBar from "./ProgressBar.svelte";
  import { sidePanels } from "$lib/stores/panel.svelte";
  import { prefs } from "$lib/stores/prefs.svelte";
  import { flip } from "svelte/animate";
  import { fade, fly } from "svelte/transition";
  import {
    clearNotifications,
    getSettings,
    isAndroid,
    launchRoom,
    startSearchBackfill,
    onOpenRoom,
    setupPush,
    logUi,
    roomSummary,
    lastCrash,
    dismissCrash,
    notificationLabels,
    systemStatus,
    setArchived,
    setMarkedUnread,
    setPinned,
    type Account,
    type Folder,
    type RoomSummary,
  } from "$lib/backend";
  import { chat } from "$lib/stores/chat.svelte";
  import { drafts } from "$lib/stores/drafts.svelte";
  import { MessageSearch } from "$lib/stores/search.svelte";
  import SearchResults from "./SearchResults.svelte";
  import { presence } from "$lib/stores/presence.svelte";
  import { profiles } from "$lib/stores/profiles.svelte";
  import { call } from "$lib/stores/call.svelte";
  import { perfMark } from "$lib/backend";
  import CallView from "./CallView.svelte";
  import CallDock from "./CallDock.svelte";
  import PersonMenu from "./PersonMenu.svelte";
  import UserPage from "./UserPage.svelte";
  import IncomingCall from "./IncomingCall.svelte";
  import { chatList } from "$lib/stores/chatList.svelte";
  import { encryption } from "$lib/stores/encryption.svelte";
  import Avatar from "./Avatar.svelte";
  import ChatRow from "./ChatRow.svelte";
  import ChatView from "./ChatView.svelte";
  import { onBack } from "$lib/back.svelte";
  import { themeById } from "$lib/themes";
  import ChatScene from "./ChatScene.svelte";
  import { mediaUrl } from "$lib/media";
  import EncryptionSheet from "./EncryptionSheet.svelte";
  import SettingsPage from "./SettingsPage.svelte";
  import SquarePen from "@lucide/svelte/icons/square-pen";
  import InvitePane from "./InvitePane.svelte";
  import NewChatPage from "./NewChatPage.svelte";
  import { me } from "$lib/stores/me.svelte";
  import { nav } from "$lib/stores/nav.svelte";
  import { share } from "$lib/stores/share.svelte";
  import { saved } from "$lib/stores/saved.svelte";
  import { connection } from "$lib/stores/connection.svelte";
  import { liveLocation } from "$lib/stores/liveLocation.svelte";
  import WifiOff from "@lucide/svelte/icons/wifi-off";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import X from "@lucide/svelte/icons/x";
  import MuteChooser from "./MuteChooser.svelte";
  import { mutes } from "$lib/stores/mutes.svelte";
  import { laterTime } from "$lib/format";
  import { appOffer, nativeApp } from "$lib/nativeApp.svelte";
  import Bug from "@lucide/svelte/icons/bug";
  import ReportPage from "./ReportPage.svelte";
  import SecurityPage from "./SecurityPage.svelte";
  import RecoverySetup from "./RecoverySetup.svelte";
  import Lock from "@lucide/svelte/icons/lock";
  import { openExternal } from "$lib/backend";
  import { pickedMediaUrl } from "$lib/media";
  import ForwardPage from "./ForwardPage.svelte";
  import FileIcon from "@lucide/svelte/icons/file";

  let { account, onSignOut }: { account: Account; onSignOut: () => void } = $props();

  /** The chat list's people: presence asked at most this often per person, profiles (status,
   * time zone) more rarely. */
  const LIST_PRESENCE_MS = 5 * 60_000;
  const LIST_PROFILE_MS = 15 * 60_000;

  type Filter = "all" | "unread" | "people" | "groups" | "pinned" | "archived";
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: tr("All") },
    { id: "unread", label: tr("Unread") },
    { id: "people", label: tr("People") },
    { id: "groups", label: tr("Groups") },
    { id: "pinned", label: tr("Pinned") },
    { id: "archived", label: tr("Archived") },
  ];

  /** A built-in filter, or `folder:<id>`. */
  let filter = $state<string>("all");
  const activeFolder = $derived(
    filter.startsWith("folder:") ? (spaces.prefs.folders.find((f) => `folder:${f.id}` === filter) ?? null) : null,
  );
  // A folder deleted (here or on another device) falls back to All.
  $effect(() => {
    if (filter.startsWith("folder:") && spaces.loaded && !activeFolder) filter = "all";
  });
  /** The folder editor: a folder, or "new". */
  let folderEdit = $state<Folder | "new" | null>(null);
  $effect(() => {
    if (folderEdit) return onBack(() => (folderEdit = null));
  });
  /** Long-press on a folder chip edits it (touch); right-click does on desktop. */
  let chipTimer: ReturnType<typeof setTimeout> | undefined;
  let chipLongPressed = false;
  function chipDown(f: Folder) {
    chipLongPressed = false;
    chipTimer = setTimeout(() => (holdUntilLift(), (chipLongPressed = true), (folderEdit = f)), 500);
  }
  let query = $state("");
  /** Bottom bar: chats, or spaces and their chats. */
  let tab = $state<"chats" | "spaces">("chats");
  /** Messages matching the search box, under the matching chats. */
  const messageSearch = new MessageSearch();
  $effect(() => {
    messageSearch.query = query;
    messageSearch.changed();
  });

  function openHit(roomId: string, eventId: string) {
    chat.jump(roomId, eventId);
    selectedId = roomId;
  }
  let selectedId = $state<string | null>(null);
  /** Switching between Chats and Spaces closes the open chat ("Select a chat" placeholder): a
   * chat only opens when it's clicked (or a space is, which opens its first chat). */
  /** Bumped when Spaces is tapped while already there: back to the list of spaces. */
  let spacesHome = $state(0);
  /** The Spaces tab's + (New space page, drawn by SpacesPane). */
  let newSpaceOpen = $state(false);
  function openTab(next: "chats" | "spaces") {
    if (tab === next) {
      if (next === "spaces") spacesHome++;
      return;
    }
    tab = next;
    selectedId = null;
  }
  let settingsOpen = $state(false);
  let newChatOpen = $state(false);
  $effect(() => {
    if (newChatOpen) return onBack(() => (newChatOpen = false));
  });
  /** Right-click menu on a chat row. */
  let rowMenu = $state<{ room: RoomSummary; x: number; y: number; settings?: () => void } | null>(null);
  /** "Mute for…" open for this chat. */
  let muting = $state<RoomSummary | null>(null);
  let actionError = $state<string | null>(null);
  /** The open chat's shared theme colours. */
  const theme = $derived(themeById(chat.style?.theme));

  // Android: a chat's scenery runs on under the status and navigation bars (dark): light bar
  // icons while it fills the phone's screen (one pane, no page over it).
  let phone = $state(false);
  $effect(() => {
    const query = matchMedia("(max-width: 720px)");
    phone = query.matches;
    const changed = () => (phone = query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  });
  $effect(() => {
    if (!isAndroid) return;
    const scenic = !!selected && !selected.is_invite && (!!theme.scene || !!chat.style?.wallpaper);
    prefs.setDarkBars(phone && scenic && sidePanels.pages === 0);
  });
  $effect(() => () => prefs.setDarkBars(false));

  // Android back: a full-screen call shrinks to its pill first.
  $effect(() => {
    if (call.active && !call.minimized) return onBack(() => (call.minimized = true));
  });
  // Then menus and sheets, then the open chat.
  $effect(() => {
    if (selected) return onBack(closeChat);
  });
  $effect(() => {
    if (settingsOpen) return onBack(() => (settingsOpen = false));
  });
  $effect(() => {
    if (encryption.sheetOpen) return onBack(() => (encryption.sheetOpen = false));
  });
  $effect(() => {
    if (rowMenu) return onBack(() => (rowMenu = null));
  });

  const myName = $derived(me.profile?.name ?? account.display_name ?? account.user_id.slice(1).split(":")[0]);
  /** An opened chat the list hides (an upgraded chat's older version, for its history). */
  let outside = $state<RoomSummary | null>(null);
  $effect(() => {
    const id = selectedId;
    if (!id || outside?.id === id || chatList.rooms.some((r) => r.id === id)) return;
    roomSummary(id).then((r) => selectedId === id && (outside = r), () => {});
  });
  const selected = $derived(chatList.rooms.find((r) => r.id === selectedId) ?? (outside?.id === selectedId ? outside : null));

  // Archived chats only appear under "Archived" (and in search).
  const matches: Record<Filter, (r: RoomSummary) => boolean> = {
    all: (r) => !r.is_archived,
    unread: (r) => !r.is_archived && (r.unread_messages > 0 || r.marked_unread || r.is_invite),
    people: (r) => !r.is_archived && r.is_dm,
    groups: (r) => !r.is_archived && !r.is_dm,
    pinned: (r) => r.is_favourite,
    archived: (r) => r.is_archived,
  };

  const visible = $derived.by(() => {
    const q = query.trim().toLocaleLowerCase();
    // Search covers every chat; otherwise space chats stay in their space unless shown here.
    const list = q
      ? chatList.rooms.filter((r) => r.name.toLocaleLowerCase().includes(q))
      : activeFolder
        ? chatList.rooms.filter((r) => inFolder(activeFolder, r))
        : chatList.rooms.filter((r) => matches[filter as Filter](r) && spaces.inChats(r));
    // Pinned chats first; otherwise keep the core's order (most recent activity).
    return [...list.filter((r) => r.is_favourite), ...list.filter((r) => !r.is_favourite)];
  });

  // Chats are loaded before they're opened: the first ones listed, and any with something new.
  $effect(() => {
    const rooms = chatList.rooms.filter((r) => !r.is_invite && !r.is_space);
    const top = visible.filter((r) => !r.is_invite && !r.is_space).map((r) => r.id);
    untrack(() => chat.watch(rooms, top));
  });

  const folderUnread = (f: Folder) => chatList.rooms.filter((r) => inFolder(f, r) && isUnread(r)).length;
  const chatsUnread = $derived(chatList.rooms.filter((r) => !r.is_archived && spaces.inChats(r) && isUnread(r)).length);
  const spacesUnread = $derived(
    chatList.rooms.filter((r) => spaces.spacesOf(r.id).length && !spaces.inChats(r) && isUnread(r)).length,
  );

  function folderToggle(folderId: string, roomId: string, inside: boolean) {
    rowMenu = null;
    spaces.setInFolder(folderId, roomId, inside).catch((e) => (actionError = String(e)));
  }

  /** `settings`: opened from the chat's header, which adds "Chat settings" (and the person). */
  function openRowMenu(event: MouseEvent, room: RoomSummary, settings?: () => void) {
    event.preventDefault();
    const extra = settings ? (room.is_dm && room.dm_user ? 3 : 1) : 0;
    const at = inBody(event);
    rowMenu = {
      room,
      settings,
      x: Math.min(at.x, at.width - 220),
      y: Math.max(8, Math.min(at.y, at.height - 200 - 40 * (spaces.prefs.folders.length + extra))),
    };
  }

  /** Right-click on our own photo (top left). */
  function meMenu(event: MouseEvent) {
    contextMenu.show(
      event,
      [
        { label: tr("Set a status"), icon: Smile, run: () => ((settingsStart = "status"), (settingsOpen = true)) },
        { label: tr("Saved messages"), icon: Bookmark, run: async () => showChat(await saved.open()) },
        "-",
        { label: tr("Settings"), icon: Settings, run: () => ((settingsStart = null), (settingsOpen = true)) },
        { label: tr("Voice & video"), icon: Headphones, run: () => ((settingsStart = "voice"), (settingsOpen = true)) },
        "-",
        { label: tr("Copy my user ID"), icon: Copy, run: () => contextMenu.copy(account.user_id) },
      ],
      myName,
    );
  }
  let settingsStart = $state<"status" | "voice" | null>(null);

  async function rowAction(
    action: (room: RoomSummary) => Promise<void>,
    change: (room: RoomSummary) => Partial<RoomSummary>,
  ) {
    if (!rowMenu) return;
    const room = rowMenu.room;
    rowMenu = null;
    actionError = null;
    try {
      await action(room);
      chatList.patch(room.id, change(room));
    } catch (e) {
      actionError = String(e);
    }
  }

  // Green dots on 1:1 chats: ask about the people of the first ones every few minutes. The list
  // changes order with every message: the stores skip whoever was asked recently.
  const dmUsers = $derived(
    chatList.rooms
      .filter((r) => r.is_dm && r.dm_user)
      .slice(0, 40)
      .map((r) => r.dm_user as string)
      .join(" "),
  );
  $effect(() => {
    const ids = dmUsers.split(" ").filter(Boolean);
    const ask = () => (presence.refresh(ids, LIST_PRESENCE_MS), profiles.refresh(ids, LIST_PROFILE_MS));
    void ask();
    // Not while the app is hidden (the WebView keeps running timers in the background): asked
    // again as soon as it's back on screen.
    const again = () => !document.hidden && ask();
    const timer = setInterval(again, LIST_PRESENCE_MS);
    document.addEventListener("visibilitychange", again);
    return () => (clearInterval(timer), document.removeEventListener("visibilitychange", again));
  });

  onMount(() => {
    chatList.start(account.user_id);
    // Timing for docs/perf.md: when the first chat rows are on screen (logged by the core).
    let marked = false;
    $effect.root(() => {
      $effect(() => {
        if (marked || !chatList.rooms.length) return;
        marked = true;
        requestAnimationFrame(() => requestAnimationFrame(() => void perfMark("chat list shown", performance.now())));
      });
    });
    void me.refresh();
    share.start();
    // iPhone: a chat picked among the share sheet's suggestions goes straight to its composer.
    $effect.root(() => {
      $effect(() => {
        const room = share.incoming?.room;
        if (!room) return;
        share.deliver(room);
        nav.openChat(room);
      });
    });
    connection.start();
    liveLocation.start();
    nav.attach(
      showChat,
      () => ((tab = "spaces"), (selectedId = null), (newChatOpen = false)),
    );
    nav.attachChatMenu(openRowMenu);
    nav.attachMute((r) => (muting = r));
    encryption.start().catch((e) => console.warn("encryption status unavailable", e));
    updates.start();
    mutes.start();
    presence.start();
    call.listen();
    void viewOnce.load();
    spaces.start();
    saved.start();
    drafts.start();
    startSearchBackfill().catch(() => {});
    messageSearch.start();
    // Tapped notifications open their chat (cold start, or while running).
    launchRoom().then((id) => id && showChat(id), () => {});
    // A notification click: the chat must come up even during a call (the call view covered
    // it), so the call shrinks to its pill / dock like "Back to chats".
    const stopOpenRoom = onOpenRoom((id) => {
      if (call.active && !call.sideChat) call.minimized = true;
      showChat(id);
    });
    // Re-register push each start: the token may have changed since. A new install asks
    // once for permission to show notifications (Android 13+), right after signing in;
    // after that, only the switch in Settings asks again.
    if (isAndroid)
      getSettings()
        .then(async (s) => {
          if (s.notifications && !localStorage.getItem("alwychat.askedNotifications")) {
            localStorage.setItem("alwychat.askedNotifications", "1");
            const status = await systemStatus().catch(() => null);
            if (status && !status.notifications) await systemStatus("notifications").catch(() => {});
          }
          await pushSetup(s.notifications);
        })
        .catch((e) => console.warn("push setup failed", e));
    if (isAndroid) notificationLabels(androidNotificationLabels()).catch(() => {});
    // A crash last time (Rust panic or Android Java crash): offer to report it.
    lastCrash().then((c) => (crashReport = !!c), () => {});
    return () => {
      void stopOpenRoom.then((stop) => stop());
      chatList.reset();
      chat.close();
      encryption.reset();
    };
  });

  /** Register push; on failure (offline, server unreachable) try again a bit later. */
  async function pushSetup(enabled: boolean, attempt = 0) {
    try {
      await setupPush(enabled);
    } catch (e) {
      void logUi(`push setup failed (attempt ${attempt + 1}): ${e}`);
      if (attempt < 8) setTimeout(() => void pushSetup(enabled, attempt + 1), Math.min(30_000 * 2 ** attempt, 600_000));
    }
  }

  /** The last run crashed: banner offering a report; `reporting`: the report page is open. */
  let crashReport = $state(false);
  let reporting = $state(false);
  /** Security & recovery, opened from the "Set up recovery" banner. */
  let securityOpen = $state(false);

  /** Open a chat from anywhere (a share, a notification, a profile's "Message"): pages that
   * would cover it close first (they're drawn above the chat). */
  function showChat(id: string) {
    // From the Spaces tab, a chat that lives in Chats (a 1:1 just opened by "Message", saved
    // messages…) switches to Chats; a chat of the space stays where it is.
    if (tab === "spaces") {
      const room = chatList.rooms.find((r) => r.id === id);
      if (!room || spaces.inChats(room)) tab = "chats";
    }
    selectedId = id;
    newChatOpen = settingsOpen = securityOpen = false;
    folderEdit = null;
    call.profile = null;
  }

  /** Texts of Android's message notifications (shown by Kotlin, maybe without the UI). */
  function androidNotificationLabels(): Record<string, string> {
    const labels: Record<string, string> = {
      you: tr("You"),
      reply: tr("Reply"),
      read: tr("Mark as read"),
      message: tr("Message"),
      not_sent: tr("Not sent: {text}", { text: "%s" }),
      test: tr("Notifications work on this phone."),
    };
    // The core's English texts (sender / preview), translated.
    for (const [english, text] of Object.entries(coreTexts())) labels[`text:${english}`] = text;
    return labels;
  }

  // Opening a chat clears its notification.
  $effect(() => {
    if (selectedId && isAndroid) clearNotifications(selectedId).catch(() => {});
  });

  function closeChat() {
    selectedId = null;
    call.chatOpen = false;
    chat.close();
  }
</script>

<div class="shell" class:has-selection={selected} class:call-side={call.sideChat} class:side-panel={sidePanels.open > 0}>
  <aside class="list-pane">
    <header data-tauri-drag-region="deep">
      <button class="me" onclick={() => ((settingsStart = null), (settingsOpen = true))} oncontextmenu={meMenu} aria-label={tr("Settings")} title={tr("Settings")}>
        <Avatar name={myName} mxc={me.profile?.avatar ?? null} size={36} />
      </button>
      <h1>{tab === "chats" ? tr("Chats") : tr("Spaces")}</h1>
      {#if tab === "spaces"}
        <button class="new-chat" onclick={() => (newSpaceOpen = true)} aria-label={tr("New space")} title={tr("New space")}><Plus size={22} /></button>
      {:else}
        <button class="new-chat" onclick={() => (newChatOpen = true)} aria-label={tr("New chat")} title={tr("New chat")}><SquarePen size={21} /></button>
      {/if}
    </header>

    {#if connection.shown}
      <div class="connection" class:offline={connection.shown !== "connecting"} transition:fly={{ y: -8, duration: 160 }}>
        {#if connection.shown === "connecting"}<LoaderCircle size={15} class="spin" /> {tr("Connecting…")}
        {:else if connection.shown === "offline"}<WifiOff size={15} /> {tr("Waiting for network…")}
        {:else}<WifiOff size={15} /> {tr("Can't reach the server, retrying…")}{/if}
      </div>
    {/if}
    {#if updates.available}
      {@const u = updates}
      <button class="unlock-banner update" disabled={u.stage === "downloading" || u.stage === "installing"} onclick={() => u.install()} transition:fade>
        <span class="update-icon"><Download size={18} /></span>
        <span>
          <strong>{tr("Update to AlwyChat {version}", { version: u.available!.version })}</strong>
          <small>
            {#if u.stage === "downloading"}{u.progress === null ? tr("Downloading…") : tr("Downloading… {percent}%", { percent: Math.round(u.progress * 100) })}
            {:else if u.stage === "installing"}{isAndroid ? tr("Confirm the installation") : tr("Installing, AlwyChat restarts…")}
            {:else if u.stage === "needs-permission"}{tr("Allow AlwyChat to install updates, then tap here again")}
            {:else if u.error}{u.error}
            {:else}{tr("Tap to update")}{/if}
          </small>
          {#if u.stage === "downloading"}<span class="update-bar"><ProgressBar value={u.progress} label={tr("Download progress")} /></span>{/if}
        </span>
      </button>
    {/if}
    {#if crashReport}
      <div class="unlock-banner app-offer" transition:fade>
        <span class="update-icon"><Bug size={18} /></span>
        <button class="app-offer-text" onclick={() => ((reporting = true), (crashReport = false))}>
          <strong>{tr("AlwyChat closed unexpectedly")}</strong>
          <small>{tr("Tap to send a report and help fix it")}</small>
        </button>
        <button class="icon app-offer-close" onclick={() => ((crashReport = false), dismissCrash().catch(() => {}))} aria-label={tr("Not now")} title={tr("Not now")}><X size={18} /></button>
      </div>
    {/if}
    {#if appOffer.shown}
      {@const app = nativeApp()}
      {#if app}
        <div class="unlock-banner app-offer" transition:fade>
          <span class="update-icon"><Download size={18} /></span>
          <button class="app-offer-text" onclick={() => (openExternal(app.url), appOffer.dismiss())}>
            <strong>{tr("Get the AlwyChat app for {system}", { system: app.system })}</strong>
            <small>{tr("Notifications even with this tab closed. Tap to download")}</small>
          </button>
          <button class="icon app-offer-close" onclick={() => appOffer.dismiss()} aria-label={tr("Not now")} title={tr("Not now")}><X size={18} /></button>
        </div>
      {/if}
    {/if}
    {#if encryption.locked}
      <button class="unlock-banner" onclick={() => (encryption.sheetOpen = true)} transition:fade>
        <span class="update-icon"><Lock size={18} /></span>
        {#if encryption.status?.recovery === "disabled"}
          <span><strong>{tr("Confirm this device")}</strong><small>{tr("With your other device, or start fresh here")}</small></span>
        {:else}
          <span><strong>{tr("Unlock your messages")}</strong><small>{tr("Verify this device to read encrypted history")}</small></span>
        {/if}
      </button>
    {/if}

    {#if tab === "spaces"}
      <div class="rows">
        <SpacesPane {selectedId} onSelect={(id) => (selectedId = id)} onRowMenu={openRowMenu} onExit={() => (selectedId = null)} home={spacesHome} bind:newSpace={newSpaceOpen} />
      </div>
    {:else}
    <input class="search" type="search" placeholder={tr("Search")} bind:value={query} />

    <nav class="chips">
      {#each filters as f (f.id)}
        <button class:active={filter === f.id} onclick={() => (filter = f.id)}>{f.label}</button>
      {/each}
      {#each spaces.prefs.folders as f (f.id)}
        {@const unread = folderUnread(f)}
        <button
          class:active={filter === `folder:${f.id}`}
          onclick={() => !chipLongPressed && (filter = `folder:${f.id}`)}
          oncontextmenu={(e) => (e.preventDefault(), clearTimeout(chipTimer), (folderEdit = f))}
          onpointerdown={() => chipDown(f)}
          onpointerup={() => clearTimeout(chipTimer)}
          onpointerleave={() => clearTimeout(chipTimer)}
          title={tr("Right-click or long-press to edit")}
        >
          {f.name}{#if unread}<span class="chip-count">{unread}</span>{/if}
        </button>
      {/each}
      <button class="add-folder" onclick={() => (folderEdit = "new")} aria-label={tr("New folder")} title={tr("New folder")}>
        <Plus size={16} />
      </button>
    </nav>

    {#if actionError}<p class="state error small">{friendlyError(actionError)}</p>{/if}

    <div class="rows">
      {#if chatList.error}
        <p class="state error">{chatList.error}</p>
      {:else if !chatList.loaded}
        {#each Array(8) as _, i (i)}
          <div class="skeleton" style:animation-delay="{i * 60}ms"></div>
        {/each}
      {:else if visible.length === 0 && !messageSearch.active}
        <p class="state">{query ? tr("No chats match your search") : tr("Nothing here yet")}</p>
      {:else}
        {#each visible as room (room.id)}
          <div animate:flip={{ duration: 220 }}>
            <ChatRow
              {room}
              selected={room.id === selectedId}
              onclick={() => (selectedId = room.id)}
              oncontextmenu={(e) => openRowMenu(e, room)}
            />
          </div>
        {/each}
        {#if messageSearch.active}
          <h4 class="results-title">
            {tr("Messages")}
            {#if messageSearch.status?.indexing}<small>{tr("· reading older history ({chats_done}/{chats} chats)", { chats_done: messageSearch.status.chats_done, chats: messageSearch.status.chats })}</small>{/if}
          </h4>
          {#if messageSearch.hits.length}
            <SearchResults hits={messageSearch.hits} onPick={(h) => openHit(h.room_id, h.event_id)} onMore={() => messageSearch.more()} />
          {:else if !messageSearch.loading}
            <p class="state small">{tr("No messages found")}</p>
          {/if}
        {/if}
      {/if}
    </div>
    {/if}

    <CallDock />
    <nav class="tabbar">
      <button class:active={tab === "chats"} onclick={() => openTab("chats")}>
        <span class="tab-icon"><MessageCircle size={22} />{#if chatsUnread}<span class="dot">{chatsUnread}</span>{/if}</span>
        {tr("Chats")}
      </button>
      <button class:active={tab === "spaces"} onclick={() => openTab("spaces")}>
        <span class="tab-icon"><LayoutGrid size={22} />{#if spacesUnread}<span class="dot">{spacesUnread}</span>{/if}</span>
        {tr("Spaces")}
      </button>
    </nav>
  </aside>

  <section
    class="chat-pane"
    class:scenic={!!selected && !selected.is_invite && (!!theme.scene || !!chat.style?.wallpaper)}
    style:--accent-a={theme.a}
    style:--accent-b={theme.b}
    style:--incoming={theme.incoming ?? (chat.style?.wallpaper ? "rgb(20 22 30 / 0.82)" : null)}
  >
    {#if selected && !selected.is_invite && chat.style?.wallpaper}
      <div class="wallpaper" style:background-image="url({mediaUrl(chat.style.wallpaper, 1200)})"></div>
    {:else if selected && !selected.is_invite && theme.scene}
      {#key theme.scene}<div class="scene-wrap" in:fade={{ duration: 300 }}><ChatScene scene={theme.scene} /></div>{/key}
    {/if}
    {#if selected?.is_invite}
      <InvitePane
        room={selected}
        onBack={closeChat}
        onAccepted={() => {
          if (selected?.is_space) nav.openSpace(selected.id);
        }}
        onDeclined={closeChat}
      />
    {:else if selected}
      <ChatView room={selected} onBack={closeChat} />
    {:else}
      <div class="placeholder" data-tauri-drag-region="deep">
        <img src={logo} alt="" width="72" height="72" />
        <span>{tr("Select a chat to start messaging")}</span>
      </div>
    {/if}
  </section>
</div>

{#if encryption.sheetOpen}
  <EncryptionSheet />
{/if}

{#if share.incoming && !share.incoming.room}
  {@const s = share.incoming}
  <div class="share-layer">
  <ForwardPage
    title={tr("Share to…")}
    cancel
    onClose={() => share.dismiss()}
    onPick={(r) => {
      share.deliver(r.id);
      nav.openChat(r.id);
    }}
  >
    <div class="share-preview">
      {#each s.files.slice(0, 4) as f (f.path)}
        {#if f.mime.startsWith("image/")}<img src={pickedMediaUrl(f.path)} alt="" />{:else}<span class="share-file"><FileIcon size={16} />{f.name}</span>{/if}
      {/each}
      {#if s.files.length > 4}<span class="share-file">+{s.files.length - 4}</span>{/if}
      {#if s.text}<p>{s.text}</p>{/if}
    </div>
  </ForwardPage>
  </div>
{/if}

{#if newChatOpen}
  <NewChatPage
    onClose={() => (newChatOpen = false)}
    onOpen={(id, isSpace) => (isSpace ? nav.openSpace(id) : nav.openChat(id))}
  />
{/if}

{#if settingsOpen}
  <SettingsPage userId={account.user_id} start={settingsStart} onClose={() => (settingsOpen = false)} {onSignOut} />
{/if}

{#if muting}
  {@const room = muting}
  <MuteChooser
    title={tr("Mute {name}", { name: room.name })}
    onPick={(until) =>
      void mutes
        .muteRoom(room.id, until)
        .then(() => chatList.patch(room.id, { is_muted: true }))
        .catch((e) => (actionError = String(e)))}
    onClose={() => (muting = null)}
  />
{/if}
{#if rowMenu}
  {@const r = rowMenu.room}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="menu-catcher" onclick={() => (rowMenu = null)} oncontextmenu={(e) => (e.preventDefault(), (rowMenu = null))}></div>
  <div class="row-menu" style:left="{rowMenu.x}px" style:top="{rowMenu.y}px" transition:fade={{ duration: 100 }}>
    {#if rowMenu.settings}
      {@const open = rowMenu.settings}
      <button onclick={() => ((rowMenu = null), open())}><Settings size={16} />{tr("Chat settings")}</button>
      {#if r.is_dm && r.dm_user}
        {@const user = r.dm_user}
        <button onclick={() => ((rowMenu = null), (call.profile = user))}><UserRound size={16} />{tr("Profile")}</button>
        <button onclick={() => ((rowMenu = null), void contextMenu.copy(user).then((m) => contextMenu.flash(m)))}><Copy size={16} />{tr("Copy user ID")}</button>
      {/if}
      <hr />
    {/if}
    <button onclick={() => rowAction((c) => setPinned(c.id, !c.is_favourite), (c) => ({ is_favourite: !c.is_favourite, is_archived: false }))}>
      {#if r.is_favourite}<PinOff size={16} />{tr("Unpin")}{:else}<Pin size={16} />{tr("Pin")}{/if}
    </button>
    {#if r.is_muted}
      {@const until = mutes.roomUntil(r.id)}
      <button onclick={() => rowAction((c) => mutes.unmuteRoom(c.id), () => ({ is_muted: false }))}>
        <Bell size={16} />{until ? tr("Unmute (muted until {time})", { time: laterTime(until) }) : trc("chat", "Unmute")}
      </button>
    {:else}
      <button onclick={() => ((muting = r), (rowMenu = null))}><BellOff size={16} />{trc("chat", "Mute")}…</button>
    {/if}
    <button
      onclick={() =>
        rowAction(
          (c) => setMarkedUnread(c.id, !(c.marked_unread || c.unread_messages > 0)),
          (c) => ({ marked_unread: !(c.marked_unread || c.unread_messages > 0) }),
        )}
    >
      {#if r.marked_unread || r.unread_messages > 0}<MailOpen size={16} />{tr("Mark as read")}{:else}<Mail size={16} />{tr("Mark as unread")}{/if}
    </button>
    <button onclick={() => rowAction((c) => setArchived(c.id, !c.is_archived), (c) => ({ is_archived: !c.is_archived, is_favourite: false }))}>
      {#if r.is_archived}<ArchiveRestore size={16} />{tr("Unarchive")}{:else}<Archive size={16} />{tr("Archive")}{/if}
    </button>
    {#each spaces.prefs.folders as f (f.id)}
      {@const inside = inFolder({ ...f, unread_only: false, hide_muted: false }, r)}
      <button onclick={() => folderToggle(f.id, r.id, !inside)}>
        {#if inside}<FolderMinus size={16} />{tr("Remove from {name}", { name: f.name })}{:else}<FolderPlus size={16} />{tr("Add to {name}", { name: f.name })}{/if}
      </button>
    {/each}
  </div>
{/if}

{#if folderEdit}
  <FolderPage folder={folderEdit === "new" ? null : folderEdit} onClose={() => (folderEdit = null)} />
{/if}

<CallView />
{#if call.menu}<PersonMenu />{/if}
{#if reporting}<ReportPage crashed onClose={() => (reporting = false)} />{/if}
{#if securityOpen}<SecurityPage onClose={() => (securityOpen = false)} />{/if}
{#if encryption.mustSaveRecovery || encryption.recoveryOpen}
  <RecoverySetup replacing={!encryption.mustSaveRecovery} />
{/if}
{#if call.profile}
  <UserPage
    userId={call.profile}
    onClose={() => (call.profile = null)}
    onOpenChat={(id) => ((call.profile = null), nav.openChat(id))}
  />
{/if}
<IncomingCall />
<ContextMenu />

<style>
  /* Above every other page, whatever is open when the share arrives (pages stack in order). */
  .share-layer {
    position: relative;
    z-index: 55;
  }
  .shell {
    display: grid;
    /* minmax(0, …): a bare 1fr won't shrink below its widest row (long previews). */
    grid-template-columns: minmax(300px, 380px) minmax(0, 1fr);
    height: 100vh;
    height: var(--app-height, 100dvh);
  }
  .list-pane {
    min-width: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: 1px solid var(--border);
    background: var(--surface);
  }
  header {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 16px 16px 8px;
  }
  /* Phones drawn edge to edge: the status bar already leaves room above, so the header sits
     closer under it (like Messenger). */
  :global(html.edges) header {
    padding-top: 10px;
  }
  h1 {
    flex: 1;
    margin: 0;
    font-size: 1.6rem;
    font-weight: 700;
  }
  .share-preview {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 12px;
  }
  .share-preview img {
    width: 64px;
    height: 64px;
    border-radius: 10px;
    object-fit: cover;
  }
  .share-file {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-radius: 10px;
    background: var(--surface);
    font-size: 0.9rem;
  }
  .share-preview p {
    width: 100%;
    margin: 0;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--surface);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .connection {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin: 0 12px 6px;
    padding: 6px 12px;
    border-radius: 999px;
    background: var(--surface);
    color: var(--muted);
    font-size: 0.85rem;
  }
  .connection.offline {
    color: #ffb020;
  }
  .connection :global(.spin) {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  /* A theme with scenery or a photo: the chat sits on it, always dark. */
  .scene-wrap,
  .wallpaper {
    position: absolute;
    inset: 0;
    z-index: 0;
  }
  /* Phones drawn edge to edge: the chat's scenery goes on under the status bar and the home /
     navigation bar (outside the body, see app.css), with the header's shade over it at the top,
     so the bars match the chat. */
  :global(html.edges) .scene-wrap,
  :global(html.edges) .wallpaper {
    top: calc(-1 * var(--edge-top));
    bottom: calc(-1 * var(--edge-bottom));
  }
  :global(html.edges) .chat-pane.scenic > :global(header)::before {
    content: "";
    position: absolute;
    right: 0;
    bottom: 100%;
    left: 0;
    height: var(--edge-top);
    background: rgb(0 0 0 / 0.3);
  }
  .wallpaper {
    background-position: center;
    background-size: cover;
  }
  .wallpaper::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(rgb(0 0 0 / 0.25), rgb(0 0 0 / 0.55));
  }
  /* Light ink for the dark scenery, on the chat itself only: pages opened from the chat
     (settings, members…) keep the app theme's colours. */
  .chat-pane.scenic > :global(header),
  .chat-pane.scenic > :global(.scroller),
  .chat-pane.scenic > :global(form),
  .chat-pane.scenic > :global(.pin-banner),
  .chat-pane.scenic > :global(.countdown-strip),
  .chat-pane.scenic > :global(.live-bar),
  .chat-pane.scenic > :global(.timeline),
  .chat-pane.scenic > :global(.call-banner),
  .chat-pane.scenic > :global(.typing),
  .chat-pane.scenic > :global(.to-bottom),
  .chat-pane.scenic > :global(.latest) {
    --text: #f2f4f8;
    --muted: rgb(235 240 255 / 0.72);
    --surface: rgb(16 20 34 / 0.72);
    --surface-2: rgb(10 14 28 / 0.55);
    --surface-hover: rgb(255 255 255 / 0.08);
    --border: rgb(255 255 255 / 0.1);
    --bg: #0b0f1c;
    color: var(--text);
    color-scheme: dark;
  }
  .chat-pane.scenic > :global(header),
  .chat-pane.scenic > :global(.scroller),
  .chat-pane.scenic > :global(form),
  .chat-pane.scenic > :global(.pin-banner),
  .chat-pane.scenic > :global(.countdown-strip),
  .chat-pane.scenic > :global(.live-bar),
  .chat-pane.scenic > :global(.timeline),
  .chat-pane.scenic > :global(.call-banner),
  .chat-pane.scenic > :global(.typing) {
    position: relative;
    z-index: 1;
  }
  .chat-pane.scenic > :global(header) {
    border-bottom-color: transparent;
    /* No backdrop blur: over a scene it dropped scrolling and typing to ~20 fps on desktop. */
    background: rgb(0 0 0 / 0.3);
  }
  /* The scene's drawing has many blur filters: its own layer, so it's drawn once and not
     again on every frame the chat above it moves. */
  .scene-wrap,
  .wallpaper {
    transform: translateZ(0);
    will-change: transform;
  }
  .chat-pane.scenic > :global(form) {
    border-top-color: transparent;
  }
  .new-chat {
    display: grid;
    width: 40px;
    height: 40px;
    place-items: center;
    border: none;
    border-radius: 50%;
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
  .new-chat:hover {
    background: var(--surface-hover);
  }
  .me {
    padding: 0;
    border: none;
    background: none;
    cursor: pointer;
    border-radius: 50%;
  }
  .results-title {
    margin: 14px 12px 4px;
    color: var(--muted);
    font-size: 0.867rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .results-title small {
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
  }
  .search {
    margin: 4px 16px 8px;
    padding: 10px 14px;
    border: none;
    border-radius: 999px;
    background: var(--surface-2);
    outline: none;
  }
  .search:focus {
    box-shadow: 0 0 0 2px var(--accent-a);
  }
  .chips {
    display: flex;
    gap: 6px;
    padding: 0 16px 8px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .chips::-webkit-scrollbar {
    display: none; /* Android WebView ignores scrollbar-width */
  }
  .chips button {
    flex: none;
    padding: 6px 14px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: transparent;
    font-size: 0.85rem;
    cursor: pointer;
    transition: background 0.15s var(--ease), border-color 0.15s var(--ease);
  }
  .chip-count {
    margin-left: 6px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--surface-2);
    font-size: 0.75rem;
  }
  .chips button.active .chip-count {
    background: rgb(255 255 255 / 0.25);
  }
  .chips .add-folder {
    display: grid;
    place-items: center;
    padding: 6px 9px;
    color: var(--muted);
  }
  .chips button.active {
    border-color: transparent;
    background: var(--accent);
    color: white;
  }
  .tabbar {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    border-top: 1px solid var(--border);
    background: inherit;
  }
  /* iPhone: the tabs go down into the home bar's strip (like iOS's own tab bars), which left a
     wide empty band under them. */
  :global(html.ios:not(.keyboard)) .tabbar {
    margin-bottom: calc(14px - var(--edge-bottom));
  }
  .tabbar button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 8px 0 6px;
    border: none;
    background: none;
    color: var(--muted);
    font-size: 0.8rem;
    cursor: pointer;
  }
  .tabbar button.active {
    color: var(--text);
    font-weight: 600;
  }
  .tabbar button.active .tab-icon {
    background: color-mix(in srgb, var(--accent-a) 22%, transparent);
    color: var(--accent-a);
  }
  .tab-icon {
    position: relative;
    display: grid;
    width: 56px;
    height: 30px;
    place-items: center;
    border-radius: 999px;
    transition: background 0.2s var(--ease);
  }
  .dot {
    position: absolute;
    top: -2px;
    right: 6px;
    min-width: 18px;
    padding: 1px 5px;
    border-radius: 999px;
    background: var(--accent);
    color: white;
    font-size: 0.733rem;
    font-weight: 600;
    line-height: 16px;
  }
  .rows {
    flex: 1;
    overflow-y: auto;
    padding: 0 6px 12px;
  }
  .state {
    padding: 32px 16px;
    text-align: center;
    color: var(--muted);
  }
  .state.error {
    color: var(--danger);
  }
  .skeleton {
    height: 60px;
    margin: 8px 10px;
    border-radius: var(--radius);
    background: linear-gradient(90deg, var(--surface-2), var(--surface-hover), var(--surface-2));
    background-size: 200% 100%;
    animation: shimmer 1.2s infinite linear;
  }
  @keyframes shimmer {
    to {
      background-position: -200% 0;
    }
  }
  .chat-pane {
    /* Re-derived here: --accent on :root was computed from the default colours. */
    --accent: linear-gradient(135deg, var(--accent-a), var(--accent-b));
    /* Your bubbles: one gradient over the whole screen (Messenger), top to bottom. */
    --bubble: linear-gradient(to bottom, var(--accent-a), var(--accent-b));
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  /* Chat or space settings open on the right (wide screens): the chats make room for them. */
  @media (min-width: 900px) {
    .shell.side-panel {
      padding-right: var(--side-panel);
    }
  }
  /* In a call with its chat open (computer): the chat pane sits on the right of the call. */
  .shell.call-side .chat-pane {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 61;
    width: var(--side-chat);
    border-left: 1px solid var(--border);
    background: var(--bg);
  }
  .unlock-banner {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 4px 16px 10px;
    padding: 10px 14px;
    border: 1px solid color-mix(in srgb, var(--accent-a) 45%, transparent);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--accent-a) 14%, var(--surface));
    text-align: left;
    cursor: pointer;
  }
  .unlock-banner span:last-child {
    display: flex;
    flex-direction: column;
  }
  .unlock-banner > span:not(.update-icon) {
    flex: 1;
    min-width: 0;
  }
  .unlock-banner strong {
    font-size: 0.95rem;
    line-height: 1.3;
  }
  .unlock-banner small {
    font-size: 0.85rem;
    line-height: 1.35;
  }
  .update-bar {
    display: block;
    margin-top: 6px;
  }
  .update-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--accent-a) 22%, transparent);
    color: var(--accent-a);
  }
  .app-offer {
    cursor: default;
    padding-right: 6px;
  }
  /* Buttons inside the banner: no browser button look (grey box, border). */
  .app-offer-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .app-offer-close {
    display: grid;
    flex: none;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .app-offer-close:hover {
    background: var(--surface-hover);
  }
  .unlock-banner:disabled {
    cursor: default;
  }
  .unlock-banner small {
    color: var(--muted);
  }
  .placeholder {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    color: var(--muted);
  }
  .placeholder img {
    border-radius: 18px;
    opacity: 0.85;
  }

  /* Phone layout: one pane at a time. */
  @media (max-width: 720px) {
    .shell {
      grid-template-columns: minmax(0, 1fr);
    }
    header {
      padding-right: calc(16px + var(--window-controls));
    }
    .chat-pane {
      display: none;
    }
    .shell.has-selection .list-pane {
      display: none;
    }
    /* Full screen: same colour as the system bars around it (MainActivity paints them --bg). */
    .list-pane {
      border-right: none;
      background: var(--bg);
    }
    .shell.has-selection .chat-pane {
      display: flex;
    }
  }
  .state.small {
    padding: 4px 16px;
    font-size: 0.85rem;
  }
  .menu-catcher {
    position: fixed;
    inset: 0;
    z-index: 40;
  }
  .row-menu {
    position: fixed;
    z-index: 41;
    display: flex;
    flex-direction: column;
    min-width: 200px;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-2);
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.45);
  }
  .row-menu button {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 10px;
    border: none;
    border-radius: 8px;
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .row-menu button:hover {
    background: var(--surface-hover);
  }
  .row-menu hr {
    width: 100%;
    margin: 4px 0;
    border: none;
    border-top: 1px solid var(--border);
  }
  /* Tap anywhere else to close the open menu. */
</style>
