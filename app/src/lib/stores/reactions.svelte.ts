// The reactions offered first under a message (the row above "Reply", the smiley's row on a
// computer). One list for everywhere and, if wanted, another for a single chat; both are saved
// with the account (the chat list's preferences), so every device shows the same.
import { asList } from "$lib/stored";
import { spaces } from "./spaces.svelte";

export const DEFAULT_REACTIONS: readonly string[] = ["❤️", "😂", "😮", "😢", "😡", "👍"];

function clean(list: unknown): string[] | null {
  const out = [...new Set(asList(list).filter((e) => typeof e === "string" && e))];
  return out.length ? out.slice(0, DEFAULT_REACTIONS.length) : null;
}

class ReactionChoices {
  /** Our own list for everywhere, null when it's the app's. */
  get own(): string[] | null {
    return clean(spaces.prefs.reactions);
  }

  get general(): string[] {
    return this.own ?? [...DEFAULT_REACTIONS];
  }

  /** The chat's own list, null when it follows the general one. */
  chatChoice(roomId: string): string[] | null {
    return clean(spaces.prefs.room_reactions?.[roomId]);
  }

  for(roomId: string): string[] {
    return this.chatChoice(roomId) ?? this.general;
  }

  /** `null` = back to the app's list. */
  setGeneral(list: string[] | null) {
    return spaces.update((p) => (p.reactions = list ?? []));
  }

  /** `null` = follow the general list again. */
  setChat(roomId: string, list: string[] | null) {
    return spaces.update((p) => {
      const rooms = { ...(p.room_reactions ?? {}) };
      if (list) rooms[roomId] = list;
      else delete rooms[roomId];
      p.room_reactions = rooms;
    });
  }
}

export const reactionChoices = new ReactionChoices();
