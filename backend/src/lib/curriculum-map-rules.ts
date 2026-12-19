// A31 CMP006/007/008/010/017/019/030 — competency elements, performance criteria, knowledge evidence, assessment mapping, history, export. Pure rules.
export const CRITERION_KINDS = ["performance", "knowledge"] as const;

export function checkElement(input: { text: string }): string | null {
  const t = (input.text ?? "").trim();
  if (t.length < 5 || t.length > 300) return "Describe the element in 5 to 300 characters.";
  return null;
}
export function checkCriterion(input: { text: string; kind: string }): string | null {
  const t = (input.text ?? "").trim();
  if (t.length < 5 || t.length > 400) return "Describe the criterion in 5 to 400 characters.";
  if (!(CRITERION_KINDS as readonly string[]).includes(input.kind))
    return "A criterion is either performance or knowledge evidence.";
  return null;
}

/** Moves one item to a new 1-based position and returns the ids in their new order. */
export function reorder(ids: string[], id: string, toPosition: number): string[] | null {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  const rest = ids.filter((x) => x !== id);
  const pos = Math.max(0, Math.min(rest.length, Math.floor(toPosition) - 1));
  return [...rest.slice(0, pos), id, ...rest.slice(pos)];
}

export type Criterion = { id: string; elementId: string; kind: string; text: string };
export type Link = { criterionId: string; assessmentId: string };
/** Which criteria no assessment checks, per kind — the gap list a coordinator needs before a programme goes to moderation. */
export function mappingGaps(criteria: Criterion[], links: Link[]) {
  const covered = new Set(links.map((l) => l.criterionId));
  const unmapped = criteria.filter((c) => !covered.has(c.id));
  return {
    total: criteria.length,
    mapped: criteria.length - unmapped.length,
    percent: criteria.length
      ? Math.round(((criteria.length - unmapped.length) / criteria.length) * 100)
      : 0,
    unmapped: unmapped.map((c) => ({ id: c.id, kind: c.kind, text: c.text })),
    knowledgeUnmapped: unmapped.filter((c) => c.kind === "knowledge").length,
  };
}
export function checkLink(
  criterionCompetencyId: string,
  assessmentCompetencyIds: string[],
): string | null {
  if (
    assessmentCompetencyIds.length > 0 &&
    !assessmentCompetencyIds.includes(criterionCompetencyId)
  )
    return "That assessment is not set against this competency.";
  return null;
}

/** Assessor assignment: one active assessor per competency per programme intake is not required, but a person cannot be assigned twice. */
export function checkAssessor(
  existingUserIds: string[],
  userId: string,
  isAssessorRole: boolean,
): string | null {
  if (!isAssessorRole)
    return "Only trainers, examiners and coordinators can be competency assessors.";
  if (existingUserIds.includes(userId))
    return "That person is already an assessor for this competency.";
  return null;
}
export const mayAssess = (assessorIds: string[], userId: string, isManager: boolean) =>
  isManager || assessorIds.length === 0 || assessorIds.includes(userId);

export type StatusEvent = {
  level: string | null;
  to: string;
  by: string | null;
  at: Date;
  reason: string | null;
};
/** Only a real change is recorded in the history; the first entry has no "from". */
export function statusEvent(
  from: string | null | undefined,
  to: string,
  by: string | null,
  reason: string | null,
  at = new Date(),
): StatusEvent | null {
  if ((from ?? null) === to) return null;
  if (!["developing", "competent", "advanced", "not_yet_competent"].includes(to)) return null;
  return { level: from ?? null, to, by, at, reason: reason?.trim().slice(0, 300) || null };
}
export const historyTimeline = (events: StatusEvent[]) =>
  [...events].sort((a, b) => b.at.getTime() - a.at.getTime());

const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Flat CSV of the whole map; spreadsheet-formula characters are neutralised so the file is safe to open. */
export function mapToCsv(
  rows: {
    programme: string;
    unit: string;
    competency: string;
    element: string;
    criterionKind: string;
    criterion: string;
    assessments: string[];
  }[],
): string {
  const safe = (v: string) => esc(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
  const head = "Programme,Unit,Competency,Element,Criterion type,Criterion,Assessed by";
  return [
    head,
    ...rows.map((r) =>
      [
        r.programme,
        r.unit,
        r.competency,
        r.element,
        r.criterionKind,
        r.criterion,
        r.assessments.join("; "),
      ]
        .map(safe)
        .join(","),
    ),
  ].join("\n");
}
