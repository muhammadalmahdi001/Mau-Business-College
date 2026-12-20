import type { SettingKind, KindSpec } from "./types";

/**
 * What each kind of setting is, which existing rule service checks it, and who may edit and approve it. The role lists mirror the
 * services' own role lists, so a person who could not run the check cannot edit the setting either.
 */
export const KIND_SPECS: Record<SettingKind, KindSpec> = {
  portfolio_template: {
    kind: "portfolio_template",
    label: "Portfolio template",
    description:
      "The sections a learner's portfolio must hold for a programme, with evidence limits and the authenticity declaration.",
    validator: "POE-ADM-003",
    editRoles: ["programme_coordinator", "institution_admin", "qa_officer"],
    approveRoles: ["institution_admin", "qa_officer"],
    scopeLabel: "Programme",
    scoped: true,
  },
  sampling_rule: {
    kind: "sampling_rule",
    label: "Verification sampling rule",
    description:
      "How much of each assessor's work is sampled for internal verification, and how new assessors are treated.",
    validator: "POE-ADM-009",
    editRoles: ["qa_officer", "institution_admin", "internal_verifier"],
    approveRoles: ["institution_admin", "qa_officer"],
    scopeLabel: "Programme",
    scoped: true,
  },
  export_template: {
    kind: "export_template",
    label: "Export template",
    description: "What a portfolio export contains and hides for each kind of recipient.",
    validator: "POE-ADM-011",
    editRoles: ["institution_admin", "programme_coordinator", "qa_officer"],
    approveRoles: ["institution_admin", "qa_officer"],
    scopeLabel: "Template key",
    scoped: true,
  },
  evidence_checklist: {
    kind: "evidence_checklist",
    label: "Evidence-quality checklist",
    description:
      "The questions an assessor answers about each piece of evidence (authenticity, validity, currency, sufficiency) and the pass mark.",
    validator: "POE-ADM-016",
    editRoles: ["qa_officer", "institution_admin", "internal_verifier"],
    approveRoles: ["institution_admin", "qa_officer"],
    scopeLabel: "Programme",
    scoped: true,
  },
  accommodations: {
    kind: "accommodations",
    label: "Accommodations",
    description:
      "The adjustments a learner may ask for when submitting evidence. None may change the competency standard.",
    validator: "POE-ACC-010",
    editRoles: ["institution_admin", "qa_officer", "programme_coordinator"],
    approveRoles: ["institution_admin", "qa_officer"],
    scopeLabel: "Programme",
    scoped: true,
  },
};

/** Starting points, so an administrator edits something that already passes the checks instead of facing a blank form. */
export const STARTERS: Record<SettingKind, Record<string, any>> = {
  portfolio_template: {
    id: "standard",
    name: "Standard competency portfolio",
    programmeId: "*",
    version: 1,
    sections: [
      {
        id: "evidence-main",
        title: "Evidence of competence",
        kind: "evidence",
        required: true,
        minItems: 1,
        maxItems: 60,
      },
      {
        id: "reflection",
        title: "Reflection on your learning",
        kind: "reflection",
        required: false,
        minItems: 0,
        maxItems: 5,
      },
      { id: "declaration", title: "Authenticity declaration", kind: "declaration", required: true },
    ],
  },
  sampling_rule: {
    baseRatePct: 20,
    minPerAssessor: 1,
    newAssessorBoostPct: 30,
    maxRatePct: 100,
    stratifyBy: ["assessor", "unit"],
    reproducibleSeed: true,
  },
  export_template: {
    id: "external-verifier",
    name: "External verifier pack",
    format: "zip",
    include: ["manifest", "decisions", "evidence_index", "evidence_files"],
    redact: ["internal_comments"],
    maxTotalMb: 512,
    recipientKind: "external_verifier",
  },
  evidence_checklist: {
    id: "standard-quality",
    version: 1,
    passMarkPct: 70,
    items: [
      {
        id: "auth-1",
        dimension: "authenticity",
        text: "The evidence is the learner's own work.",
        mandatory: true,
        weight: 3,
      },
      {
        id: "val-1",
        dimension: "validity",
        text: "The evidence matches the performance criteria it is linked to.",
        mandatory: true,
        weight: 3,
      },
      {
        id: "cur-1",
        dimension: "currency",
        text: "The evidence shows current practice within the validity period.",
        mandatory: false,
        weight: 2,
      },
      {
        id: "suf-1",
        dimension: "sufficiency",
        text: "There is enough evidence to judge competence consistently.",
        mandatory: false,
        weight: 2,
      },
    ],
  },
  accommodations: {
    options: [
      {
        key: "extra-time",
        label: "Extra time for submission",
        kind: "extra_time",
        requiresApproval: true,
        alteresStandard: false,
        defaultExtraTimePct: 25,
        maxExtraTimePct: 50,
      },
      {
        key: "alt-format",
        label: "Evidence in an alternative format",
        kind: "alternative_format",
        requiresApproval: true,
        alteresStandard: false,
      },
    ],
  },
};

/** Maps stored content to the input the rule service expects. */
export function validatorInput(
  kind: SettingKind,
  content: Record<string, any>,
  extra: { allCriterionIds?: string[] } = {},
): Record<string, unknown> {
  switch (kind) {
    case "portfolio_template":
      return { template: content, allCriterionIds: extra.allCriterionIds };
    case "sampling_rule":
      return { rules: content };
    case "export_template":
      return { template: content };
    case "evidence_checklist":
      return { checklist: content };
    case "accommodations":
      return { options: content.options };
  }
}

/**
 * Trims and fills in content so equal settings compare equal: strings are trimmed, lists keep their order, and numeric fields that
 * arrive as text from a form become numbers. It never invents a value the author did not give.
 */
export function normaliseContent(kind: SettingKind, raw: unknown): Record<string, any> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new TypeError("content must be an object");
  const c = JSON.parse(JSON.stringify(raw)) as Record<string, any>;
  const trim = (o: any): any => {
    if (typeof o === "string") return o.trim();
    if (Array.isArray(o)) return o.map(trim);
    if (o && typeof o === "object") {
      for (const k of Object.keys(o)) o[k] = trim(o[k]);
    }
    return o;
  };
  trim(c);
  const num = (o: any, k: string) => {
    if (typeof o[k] === "string" && o[k] !== "" && Number.isFinite(Number(o[k])))
      o[k] = Number(o[k]);
  };
  switch (kind) {
    case "sampling_rule":
      for (const k of ["baseRatePct", "minPerAssessor", "newAssessorBoostPct", "maxRatePct"])
        num(c, k);
      break;
    case "export_template":
      num(c, "maxTotalMb");
      break;
    case "evidence_checklist":
      num(c, "passMarkPct");
      num(c, "version");
      for (const i of c.items ?? []) num(i, "weight");
      break;
    case "accommodations":
      for (const o of c.options ?? []) {
        num(o, "defaultExtraTimePct");
        num(o, "maxExtraTimePct");
      }
      break;
    case "portfolio_template":
      num(c, "version");
      for (const s of c.sections ?? []) {
        num(s, "minItems");
        num(s, "maxItems");
      }
      break;
  }
  return c;
}

/** Plain-language one-liner for lists and the history. */
export function summarise(kind: SettingKind, c: Record<string, any>): string {
  switch (kind) {
    case "portfolio_template":
      return `${c.sections?.length ?? 0} sections, ${(c.sections ?? []).filter((s: any) => s.required).length} required`;
    case "sampling_rule":
      return `${c.baseRatePct}% base, up to ${c.maxRatePct}%, +${c.newAssessorBoostPct}% for new assessors, at least ${c.minPerAssessor} per assessor`;
    case "export_template":
      return `${String(c.recipientKind ?? "").replace(/_/g, " ")}, ${c.format}, ${c.include?.length ?? 0} parts, up to ${c.maxTotalMb} MB`;
    case "evidence_checklist":
      return `${c.items?.length ?? 0} questions, pass mark ${c.passMarkPct}%`;
    case "accommodations":
      return `${c.options?.length ?? 0} options`;
  }
}

/** Field-level differences between two contents, for the review screen. Paths use dots and [index]. */
export interface Change {
  path: string;
  before: unknown;
  after: unknown;
  type: "added" | "removed" | "changed";
}
export function diffContent(a: unknown, b: unknown, path = ""): Change[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  const isObj = (x: unknown): x is Record<string, unknown> =>
    !!x && typeof x === "object" && !Array.isArray(x);
  if (isObj(a) && isObj(b)) {
    const out: Change[] = [];
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort())
      out.push(...diffContent(a[k], b[k], path ? `${path}.${k}` : k));
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const itemsKeyed = [...a, ...b].every(
      (x) =>
        (isObj(x) && typeof (x as any).id === "string") ||
        (isObj(x) && typeof (x as any).key === "string"),
    );
    if (itemsKeyed) {
      const idOf = (x: any) => String(x.id ?? x.key);
      const am = new Map(a.map((x) => [idOf(x), x]));
      const bm = new Map(b.map((x) => [idOf(x), x]));
      const out: Change[] = [];
      for (const id of new Set([...am.keys(), ...bm.keys()]))
        out.push(...diffContent(am.get(id), bm.get(id), `${path}[${id}]`));
      return out;
    }
    const out: Change[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++)
      out.push(...diffContent(a[i], b[i], `${path}[${i}]`));
    return out;
  }
  if (a === undefined) return [{ path, before: undefined, after: b, type: "added" }];
  if (b === undefined) return [{ path, before: a, after: undefined, type: "removed" }];
  return [{ path, before: a, after: b, type: "changed" }];
}
