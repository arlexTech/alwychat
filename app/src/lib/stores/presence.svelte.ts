import { getPresence, reportActivity, type Presence } from "$lib/backend";
import { tr, trn } from "$lib/i18n/index.svelte";

/** Our own activity is re-reported this often while the app is in front. */
const REPORT_EVERY_MS = 2 * 60 * 1000;

interface Seen extends Presence {
  /** When we asked (last_active_ago is relative to that). */
  fetchedAt: number;
}

/** People whose server never told anything about them (never online, no last activity) are
 * asked again this rarely. */
const UNKNOWN_AGAIN_MS = 30 * 60 * 1000;

/** Bridged accounts (WhatsApp, Telegram, Signal… puppets and their bots, mautrix style) never
 * have presence or extended profiles: never asked. */
const BRIDGED =
  /^@(whatsapp|telegram|signal|discord|meta|instagram|facebook|messenger|slack|gmessages|imessage|twitter|linkedin|googlechat|gvoice|bluesky|bsky|irc|sms|wechat|line|kakaotalk)(bot|_.+)?:/i;
export const isBridged = (userId: string) => BRIDGED.test(userId);

/** "Online" / "Last seen 5 min ago" for the people on screen, and our own activity. */
class PresenceStore {
  #seen = $state<Record<string, Seen>>({});
  /** When each person was last asked about (answered or not). */
  #asked = new Map<string, number>();
  /** Ticks every minute so "x min ago" labels move on their own. */
  #now = $state(Date.now());
  #started = false;

  /** Ask the server about those of these people not asked within `maxAgeMs` (results merge in
   * when they arrive). Callers run this again and again: the list's order changes with every
   * message, so freshness is decided here, per person. */
  async refresh(userIds: string[], maxAgeMs: number) {
    const now = Date.now();
    const ids = [...new Set(userIds)].filter((id) => {
      if (!id || isBridged(id)) return false;
      const seen = this.#seen[id];
      const unknown = seen && !seen.online && seen.last_active_ago_ms == null;
      return now - (this.#asked.get(id) ?? 0) > (unknown ? UNKNOWN_AGAIN_MS : maxAgeMs);
    });
    if (!ids.length) return;
    for (const id of ids) this.#asked.set(id, now);
    try {
      const fetchedAt = Date.now();
      for (const p of await getPresence(ids)) this.#seen[p.user_id] = { ...p, fetchedAt };
    } catch {
      // Presence is a nicety: keep what we had.
    }
  }

  online(userId: string | null | undefined): boolean {
    return !!userId && !!this.#seen[userId]?.online;
  }

  /** "Online", "Last seen 5 min ago", … or null when unknown. */
  label(userId: string | null | undefined): string | null {
    const p = userId ? this.#seen[userId] : undefined;
    if (!p) return null;
    if (p.online) return tr("Online");
    if (p.last_active_ago_ms == null) return null;
    const ago = this.#now - (p.fetchedAt - p.last_active_ago_ms);
    const min = Math.floor(ago / 60_000);
    if (min < 1) return tr("Last seen just now");
    if (min < 60) return tr("Last seen {min} min ago", { min: min });
    const h = Math.floor(min / 60);
    if (h < 24) return tr("Last seen {h} h ago", { h: h });
    const d = Math.floor(h / 24);
    return d === 1 ? tr("Last seen yesterday") : trn(d, "Last seen {n} day ago", "Last seen {n} days ago");
  }

  /** Start reporting our activity (online while visible, away when hidden). Call once. */
  start() {
    if (this.#started) return;
    this.#started = true;
    const report = () => void reportActivity(document.visibilityState === "visible").catch(() => {});
    report();
    document.addEventListener("visibilitychange", report);
    setInterval(() => document.visibilityState === "visible" && report(), REPORT_EVERY_MS);
    setInterval(() => (this.#now = Date.now()), 60_000);
  }

  /** Re-send our state after the "Show when I'm active" setting changed. */
  reportNow() {
    void reportActivity(document.visibilityState === "visible").catch(() => {});
  }
}

export const presence = new PresenceStore();
