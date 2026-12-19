// B2 DIR-027 — what the Principal may do that the Deputy Principal may not (and the reverse). Pure.
export type Capability = {
  key: string;
  label: string;
  description: string;
  defaults: readonly string[];
};

/** Defaults. Super admin always holds every capability. A grant row in the database overrides the default for one role. */
export const CAPABILITIES: readonly Capability[] = [
  {
    key: "board.pack.publish",
    label: "Publish a board pack",
    description: "Make a board pack visible to members.",
    defaults: ["PRINCIPAL"],
  },
  {
    key: "workflow.thresholds.edit",
    label: "Change approval thresholds",
    description: "Alter amount bands in approval workflows.",
    defaults: ["PRINCIPAL"],
  },
  {
    key: "workflow.reverse",
    label: "Reverse an approved request",
    description: "Compensate for a request that was already approved.",
    defaults: ["PRINCIPAL"],
  },
  {
    key: "workflow.cancel_any",
    label: "Cancel any workflow request",
    description: "Cancel a request someone else started.",
    defaults: ["PRINCIPAL", "DEPUTY_PRINCIPAL"],
  },
  {
    key: "hr.renewal.approve",
    label: "Approve contract renewals",
    description: "Decide staff contract renewals.",
    defaults: ["PRINCIPAL", "DEPUTY_PRINCIPAL"],
  },
  {
    key: "hr.contract.end",
    label: "End a staff contract",
    description: "Terminate an active contract.",
    defaults: ["PRINCIPAL"],
  },
  {
    key: "admissions.over_capacity",
    label: "Offer a place beyond capacity",
    description: "Override an intake capacity limit.",
    defaults: ["PRINCIPAL"],
  },
  {
    key: "admissions.appeal.decide",
    label: "Decide admission appeals",
    description: "Uphold or dismiss an admission appeal.",
    defaults: ["PRINCIPAL", "DEPUTY_PRINCIPAL"],
  },
  {
    key: "security.exception.approve",
    label: "Approve a security exception",
    description: "Accept a time-limited deviation from a security control.",
    defaults: ["PRINCIPAL"],
  },
  {
    key: "governance.objective.edit",
    label: "Edit strategic objectives",
    description: "Create or change strategic-plan objectives.",
    defaults: ["PRINCIPAL", "DEPUTY_PRINCIPAL"],
  },
];

export const capabilityByKey = (key: string) => CAPABILITIES.find((c) => c.key === key);
export const MATRIX_ROLES = ["PRINCIPAL", "DEPUTY_PRINCIPAL"] as const;

export type Grant = { role: string; capability: string; granted: boolean; createdAt: Date };

/** The latest grant row for a role and capability wins over the default. */
export function hasCapability(role: string, key: string, grants: Grant[]): boolean {
  if (role === "SUPER_ADMIN") return true;
  const cap = capabilityByKey(key);
  if (!cap) return false;
  const latest = grants
    .filter((g) => g.role === role && g.capability === key)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return latest ? latest.granted : cap.defaults.includes(role);
}

export function grantProblem(i: {
  role: string;
  key: string;
  reason: string;
  actorRole: string;
  granted: boolean;
}): string | null {
  if (!(MATRIX_ROLES as readonly string[]).includes(i.role))
    return "Only the Principal and Deputy Principal columns can be changed here.";
  if (!capabilityByKey(i.key)) return "Unknown capability.";
  if (i.actorRole !== "SUPER_ADMIN" && i.actorRole !== "PRINCIPAL")
    return "Only the Principal or a super admin can change this matrix.";
  if (i.actorRole === "PRINCIPAL" && i.role === "PRINCIPAL" && !i.granted)
    return "The Principal cannot remove their own capability.";
  if (i.reason.trim().length < 10)
    return "Give a reason (at least 10 characters). It is kept in the history.";
  return null;
}

export function matrixRows(grants: Grant[]) {
  return CAPABILITIES.map((c) => ({
    key: c.key,
    label: c.label,
    description: c.description,
    PRINCIPAL: hasCapability("PRINCIPAL", c.key, grants),
    DEPUTY_PRINCIPAL: hasCapability("DEPUTY_PRINCIPAL", c.key, grants),
    differs:
      hasCapability("PRINCIPAL", c.key, grants) !==
      hasCapability("DEPUTY_PRINCIPAL", c.key, grants),
    defaultPrincipal: c.defaults.includes("PRINCIPAL"),
    defaultDeputy: c.defaults.includes("DEPUTY_PRINCIPAL"),
  }));
}
