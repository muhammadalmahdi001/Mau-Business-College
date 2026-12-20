import type { Field, Opt } from "./kit";

/* Small constructors for the form fields that almost every feature uses, so a feature reads as a list of questions. */

export const portfolio = (o: Partial<Field> = {}): Field => ({
  id: "portfolioId",
  label: "Portfolio",
  kind: "select",
  options: { lookup: "portfolio" },
  required: true,
  ...o,
});
export const learner = (o: Partial<Field> = {}): Field => ({
  id: "learnerId",
  label: "Learner",
  kind: "select",
  options: { lookup: "learner" },
  required: true,
  ...o,
});
export const evidence = (o: Partial<Field> = {}): Field => ({
  id: "evidenceId",
  label: "Evidence item",
  kind: "select",
  options: { lookup: "evidence" },
  dependsOn: "portfolioId",
  required: true,
  ...o,
});
export const evidenceMany = (o: Partial<Field> = {}): Field => ({
  ...evidence({ id: "evidenceIds", label: "Evidence items", multi: true }),
  ...o,
});
export const unit = (o: Partial<Field> = {}): Field => ({
  id: "unitId",
  label: "Unit",
  kind: "select",
  options: { lookup: "unit" },
  required: true,
  ...o,
});
export const criterion = (o: Partial<Field> = {}): Field => ({
  id: "criterionId",
  label: "Criterion",
  kind: "select",
  options: { lookup: "criterion" },
  required: true,
  ...o,
});
export const criteria = (o: Partial<Field> = {}): Field => ({
  id: "criterionIds",
  label: "Criteria",
  kind: "select",
  multi: true,
  options: { lookup: "criterion" },
  dependsOn: "unitId",
  required: true,
  ...o,
});
export const task = (o: Partial<Field> = {}): Field => ({
  id: "taskId",
  label: "Assessment task",
  kind: "select",
  options: { lookup: "task" },
  required: true,
  ...o,
});
export const assessor = (o: Partial<Field> = {}): Field => ({
  id: "assessorId",
  label: "Assessor",
  kind: "select",
  options: { lookup: "assessor" },
  required: true,
  ...o,
});
export const verifier = (o: Partial<Field> = {}): Field => ({
  id: "verifierId",
  label: "Verifier",
  kind: "select",
  options: { lookup: "verifier" },
  required: true,
  ...o,
});
export const staff = (o: Partial<Field> = {}): Field => ({
  id: "staffId",
  label: "Staff member",
  kind: "select",
  options: { lookup: "staff" },
  required: true,
  ...o,
});
export const placement = (o: Partial<Field> = {}): Field => ({
  id: "placementId",
  label: "Placement",
  kind: "select",
  options: { lookup: "placement" },
  required: true,
  ...o,
});
export const decision = (o: Partial<Field> = {}): Field => ({
  id: "decisionId",
  label: "Decision",
  kind: "select",
  options: { lookup: "decision" },
  dependsOn: "portfolioId",
  required: true,
  ...o,
});
export const toolRec = (o: Partial<Field> = {}): Field => ({
  id: "toolId",
  label: "Assessment tool",
  kind: "select",
  options: { lookup: "tool" },
  required: true,
  ...o,
});

export const text = (id: string, label: string, o: Partial<Field> = {}): Field => ({
  id,
  label,
  kind: "text",
  required: true,
  ...o,
});
export const area = (id: string, label: string, o: Partial<Field> = {}): Field => ({
  id,
  label,
  kind: "longtext",
  required: true,
  ...o,
});
export const num = (id: string, label: string, o: Partial<Field> = {}): Field => ({
  id,
  label,
  kind: "number",
  required: true,
  ...o,
});
export const date = (id: string, label: string, o: Partial<Field> = {}): Field => ({
  id,
  label,
  kind: "date",
  required: true,
  ...o,
});
export const datetime0 = (id: string, label: string, o: Partial<Field> = {}): Field => ({
  id,
  label,
  kind: "datetime",
  required: true,
  ...o,
});
export const when = (id: string, label: string, o: Partial<Field> = {}): Field => ({
  id,
  label,
  kind: "datetime",
  required: true,
  ...o,
});
export const yes = (id: string, label: string, o: Partial<Field> = {}): Field => ({
  id,
  label,
  kind: "bool",
  ...o,
});
export const lines = (id: string, label: string, o: Partial<Field> = {}): Field => ({
  id,
  label,
  kind: "lines",
  help: "One per line",
  ...o,
});
export const rows = (
  id: string,
  label: string,
  fields: Field[],
  o: Partial<Field> = {},
): Field => ({
  id,
  label,
  kind: "rows",
  fields,
  ...o,
});
export const pick = (
  id: string,
  label: string,
  options: Array<string | [string, string]>,
  o: Partial<Field> = {},
): Field => ({
  id,
  label,
  kind: "select",
  required: true,
  options: options.map(
    (x): Opt =>
      typeof x === "string"
        ? { value: x, label: x.replace(/_/g, " ").replace(/^./, (s) => s.toUpperCase()) }
        : { value: x[0], label: x[1] },
  ),
  ...o,
});
export const many = (
  id: string,
  label: string,
  options: Array<string | [string, string]>,
  o: Partial<Field> = {},
): Field => pick(id, label, options, { multi: true, ...o });

/** Judgement choices shared by several review features. */
export const JUDGEMENT = ["met", "not_met", "insufficient_evidence"] as const;
