import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    finding: { id: string; severity: "minor" | "major" | "critical"; text: string };
    action: { description: string; assigneeId: string; dueOn: string };
    createdOn: string;
    severityDueDays?: Record<string, number>;
  },
  {
    action: {
      id: string;
      findingId: string;
      description: string;
      assigneeId: string;
      dueOn: string;
      status: "open";
      createdBy: string;
    };
  }
>(
  {
    code: "POE-VER-012",
    name: "Record corrective actions",
    roles: ["internal_verifier", "qa_officer"],
    covers: ["POE-VER-013"],
  },
  (
    { finding, action, createdOn, severityDueDays = { minor: 60, major: 30, critical: 7 } },
    ctx,
  ) => {
    ensure(
      action.description.trim().length >= 20,
      "describe the corrective action (20+ characters)",
    );
    ensure(!!action.assigneeId, "assign a responsible person");
    const max = new Date(Date.parse(createdOn) + severityDueDays[finding.severity] * 86400000)
      .toISOString()
      .slice(0, 10);
    ensure(action.dueOn > createdOn.slice(0, 10), "due date must be in the future");
    ensure(
      action.dueOn <= max,
      `a ${finding.severity} finding must be actioned within ${severityDueDays[finding.severity]} days (by ${max})`,
    );
    return {
      action: {
        id: `CA-${finding.id}-1`,
        findingId: finding.id,
        description: action.description,
        assigneeId: action.assigneeId,
        dueOn: action.dueOn,
        status: "open" as const,
        createdBy: ctx.actor.id,
      },
    };
  },
);
