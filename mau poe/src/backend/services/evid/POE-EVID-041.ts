import { defineService, conflict } from "../../core/service";
/** Submitted evidence is never overwritten: changes create a new version linked to the previous one. */
export default defineService<
  {
    existing: { id: string; status: string; version: number; sha256: string };
    incomingSha256: string;
    newId: string;
  },
  {
    action: "replace_in_place" | "new_version" | "no_change";
    next?: { id: string; supersedes: string; version: number };
  }
>(
  {
    code: "POE-EVID-041",
    name: "Prevent accidental replacement of previously submitted evidence",
    roles: ["student", "trainer", "attachment_supervisor"],
  },
  ({ existing, incomingSha256, newId }) => {
    if (existing.sha256 === incomingSha256) return { action: "no_change" };
    if (["draft", "staged"].includes(existing.status)) return { action: "replace_in_place" };
    if (["accepted"].includes(existing.status))
      throw conflict("accepted evidence is locked; withdraw under POE-EVID-042 first");
    return {
      action: "new_version",
      next: { id: newId, supersedes: existing.id, version: existing.version + 1 },
    };
  },
);
