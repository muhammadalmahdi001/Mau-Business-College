import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    meeting: {
      heldOn: string;
      chairId: string;
      invitedIds: string[];
      attendees: Array<{ id: string; role: string; present: boolean }>;
      quorum: number;
      agenda: string[];
      items: Array<{ topic: string; decision: string; actionOwnerId?: string; dueOn?: string }>;
      minutesBy: string;
    };
    requiredRoles?: string[];
  },
  {
    valid: boolean;
    problems: string[];
    presentCount: number;
    quorumMet: boolean;
    actions: Array<{ topic: string; ownerId: string; dueOn: string }>;
  }
>(
  {
    code: "POE-VER-016",
    name: "Support moderation meetings",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator"],
    covers: ["POE-VER-017"],
  },
  ({ meeting: m, requiredRoles = ["internal_verifier"] }) => {
    const p = new Problems();
    const present = m.attendees.filter((a) => a.present);
    const quorumMet = present.length >= m.quorum;
    p.check(quorumMet, `quorum of ${m.quorum} not met (${present.length} present)`);
    p.check(
      present.some((a) => a.id === m.chairId),
      "chair must be present",
    );
    p.check(
      present.some((a) => a.id === m.minutesBy),
      "minute-taker must be present",
    );
    for (const r of requiredRoles)
      p.check(
        present.some((a) => a.role === r),
        `required role absent: ${r}`,
      );
    p.check(
      m.attendees.every((a) => m.invitedIds.includes(a.id) || a.present),
      "attendance list contains uninvited absentees",
    );
    p.check(m.items.length > 0, "no decisions recorded");
    const actions: Array<{ topic: string; ownerId: string; dueOn: string }> = [];
    for (const it of m.items) {
      p.check(it.decision.trim().length >= 10, `${it.topic}: decision text too short`);
      if (it.actionOwnerId) {
        p.check(!!it.dueOn, `${it.topic}: action needs a due date`);
        if (it.dueOn) actions.push({ topic: it.topic, ownerId: it.actionOwnerId, dueOn: it.dueOn });
      }
    }
    return { valid: p.ok, problems: p.list, presentCount: present.length, quorumMet, actions };
  },
);
