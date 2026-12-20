import { defineService, ensure } from "../../core/service";
import type { Role } from "../../core/types";

export interface MinuteItem {
  ref: string;
  discussion: string;
  outcome: "agreed" | "action" | "deferred" | "noted";
  actionOwnerId?: string;
  actionDueOn?: string;
}
export interface ModerationMeeting {
  date: string;
  chairId: string;
  minuteTakerId: string;
  attendees: Array<{ id: string; role: Role; present: boolean; apologies?: boolean }>;
  quorum: { minPresent: number; mustIncludeRoles: Role[] };
  items: MinuteItem[];
  signedBy: string[];
}
export interface MinutesOutput {
  quorumMet: boolean;
  problems: string[];
  present: string[];
  apologies: string[];
  actions: Array<{ ref: string; ownerId: string; dueOn: string }>;
  fullySigned: boolean;
}

/** Validates moderation minutes: quorum and required roles present, chair and minute-taker attending, actions owned and dated, minutes signed. */
export default defineService<{ meeting: ModerationMeeting }, MinutesOutput>(
  {
    code: "POE-VER-017",
    name: "Record moderation minutes and attendance",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator", "external_verifier"],
  },
  ({ meeting }) => {
    ensure(meeting.items.length > 0, "minutes need at least one item");
    const problems: string[] = [];
    const present = meeting.attendees.filter((a) => a.present);
    const quorumMet =
      present.length >= meeting.quorum.minPresent &&
      meeting.quorum.mustIncludeRoles.every((r) => present.some((p) => p.role === r));
    if (present.length < meeting.quorum.minPresent)
      problems.push(`${present.length} present; quorum is ${meeting.quorum.minPresent}`);
    meeting.quorum.mustIncludeRoles
      .filter((r) => !present.some((p) => p.role === r))
      .forEach((r) => problems.push(`no ${r} present`));
    if (!present.some((p) => p.id === meeting.chairId)) problems.push("the chair was not present");
    if (!present.some((p) => p.id === meeting.minuteTakerId))
      problems.push("the minute-taker was not present");
    const actions: MinutesOutput["actions"] = [];
    for (const it of meeting.items) {
      if (it.discussion.trim().length < 10)
        problems.push(`${it.ref}: record the discussion (10+ characters)`);
      if (it.outcome === "action") {
        if (!it.actionOwnerId || !it.actionDueOn)
          problems.push(`${it.ref}: an action needs an owner and a due date`);
        else {
          if (
            !present.some((p) => p.id === it.actionOwnerId) &&
            !meeting.attendees.some((a) => a.id === it.actionOwnerId)
          )
            problems.push(
              `${it.ref}: action owner ${it.actionOwnerId} is not on the attendee list`,
            );
          actions.push({ ref: it.ref, ownerId: it.actionOwnerId, dueOn: it.actionDueOn });
        }
      }
    }
    const fullySigned =
      meeting.signedBy.includes(meeting.chairId) &&
      meeting.signedBy.includes(meeting.minuteTakerId);
    if (!fullySigned) problems.push("minutes must be signed by the chair and the minute-taker");
    return {
      quorumMet,
      problems,
      present: present.map((p) => p.id),
      apologies: meeting.attendees.filter((a) => a.apologies).map((a) => a.id),
      actions,
      fullySigned,
    };
  },
);
