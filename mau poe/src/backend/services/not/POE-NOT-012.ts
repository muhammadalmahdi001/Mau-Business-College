import { defineService, ensure } from "../../core/service";

export interface InboxItem {
  id: string;
  userId: string;
  type: string;
  title: string;
  dedupeKey: string;
  createdAt: string;
  readAt?: string;
}
export interface InboxOutput {
  inbox: InboxItem[];
  added: boolean;
  collapsedInto: string | null;
  unread: number;
  trimmed: string[];
}

/** In-app notification inbox rules: one entry per dedupe key (a repeat refreshes the existing unread entry), newest first, and a per-user cap that drops the oldest read items first. */
export default defineService<
  { existing: InboxItem[]; incoming: Omit<InboxItem, "readAt">; maxPerUser: number },
  InboxOutput
>(
  {
    code: "POE-NOT-012",
    name: "Support in-app notifications",
    roles: [
      "system_admin",
      "programme_coordinator",
      "qa_officer",
      "student",
      "internal_assessor",
      "internal_verifier",
      "trainer",
    ],
  },
  ({ existing, incoming, maxPerUser }) => {
    ensure(maxPerUser >= 5, "a user inbox must hold at least 5 items");
    ensure(incoming.title.trim().length > 0, "a notification needs a title");
    let list = existing.filter((n) => n.userId === incoming.userId).map((n) => ({ ...n }));
    const dup = list.find((n) => n.dedupeKey === incoming.dedupeKey);
    let added = false,
      collapsedInto: string | null = null;
    if (dup && !dup.readAt) {
      dup.createdAt = incoming.createdAt;
      dup.title = incoming.title;
      collapsedInto = dup.id;
    } else {
      list.push({ ...incoming });
      added = true;
    }
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    const trimmed: string[] = [];
    while (list.length > maxPerUser) {
      const idx = [...list].reverse().findIndex((n) => n.readAt);
      const pos = idx === -1 ? list.length - 1 : list.length - 1 - idx;
      trimmed.push(list[pos].id);
      list.splice(pos, 1);
    }
    return {
      inbox: list,
      added,
      collapsedInto,
      unread: list.filter((n) => !n.readAt).length,
      trimmed,
    };
  },
);
