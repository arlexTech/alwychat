// "Share" from another app (Android, iPhone): pick a chat, then the text and files wait in its
// composer for a caption and Send. On iPhone a chat picked among the share sheet's suggestions
// comes with the share (`room`): no picker then (ChatsScreen).
import { discardPicked, donateChat, isAndroid, isIOS, isTauri, leaveApp, onShareArrived, takeShare, type IncomingShare } from "$lib/backend";

/** How often a chat is told to iOS again (each message would be needless work). */
const DONATE_EVERY = 10 * 60_000;

class ShareStore {
  /** Waiting for the user to pick a chat. */
  incoming = $state<IncomingShare | null>(null);
  /** Picked: the chat's composer takes it (ChatView). */
  ready = $state<(IncomingShare & { roomId: string }) | null>(null);
  #started = false;
  #donated = new Map<string, number>();

  /** Check now, and each time the app comes back to the front (a share brings it there). */
  start() {
    if (!(isAndroid || (isIOS && isTauri)) || this.#started) return;
    this.#started = true;
    void this.check();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void this.check();
    });
    // Shared while the app was already on screen (MainActivity.onNewIntent).
    window.addEventListener("alwychat-share", () => void this.check());
    // iPhone: the share extension opened the app (io.github.arlextech.alwychat:/share).
    if (isIOS) void onShareArrived(() => void this.check());
  }

  /** We wrote in this chat: on iPhone, the share sheet then suggests it. */
  donate(roomId: string, name: string, avatar: string | null) {
    if (!(isIOS && isTauri)) return;
    const last = this.#donated.get(roomId) ?? 0;
    if (Date.now() - last < DONATE_EVERY) return;
    this.#donated.set(roomId, Date.now());
    donateChat(roomId, name, avatar).catch(() => {});
  }

  async check() {
    const share = await takeShare().catch(() => null);
    if (!share || (!share.text?.trim() && !share.files.length)) return;
    this.cancel();
    this.incoming = share;
  }

  deliver(roomId: string) {
    if (this.incoming) this.ready = { ...this.incoming, roomId };
    this.incoming = null;
  }

  /** The composer of `roomId` takes the share (once). */
  take(roomId: string): IncomingShare | null {
    const ready = this.ready;
    if (ready?.roomId !== roomId) return null;
    this.ready = null;
    return ready;
  }

  /** The person backed out of "Share to…": drop it and go back to the app they shared from
   * (closes the floating window it may have opened in). */
  dismiss() {
    this.cancel();
    if (isAndroid) leaveApp().catch(() => {});
  }

  cancel() {
    for (const f of [...(this.incoming?.files ?? []), ...(this.ready?.files ?? [])]) discardPicked(f).catch(() => {});
    this.incoming = null;
    this.ready = null;
  }
}

export const share = new ShareStore();
