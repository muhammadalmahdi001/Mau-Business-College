// B2 WFL-011 — workflow version comparison. Pure.
export type VersionStage = {
  order: number;
  name: string;
  approverRole: string;
  minAmount?: number | null;
  maxAmount?: number | null;
  dueInHours?: number | null;
  escalateAfterHours?: number | null;
  escalateToRole?: string | null;
  allowResubmit?: boolean;
  requireDistinctActor?: boolean;
  requiredEvidence?: { label: string; required?: boolean }[] | null;
  approverUserIds?: string[];
};
export type StageChange = {
  order: number;
  kind: "added" | "removed" | "changed";
  name: string;
  fields: { field: string; from: unknown; to: unknown }[];
};

const FIELDS: (keyof VersionStage)[] = [
  "name",
  "approverRole",
  "minAmount",
  "maxAmount",
  "dueInHours",
  "escalateAfterHours",
  "escalateToRole",
  "allowResubmit",
  "requireDistinctActor",
];

const norm = (v: unknown) => (v === undefined ? null : v);

export function diffStages(from: VersionStage[], to: VersionStage[]): StageChange[] {
  const out: StageChange[] = [];
  const orders = [...new Set([...from.map((s) => s.order), ...to.map((s) => s.order)])].sort(
    (a, b) => a - b,
  );
  for (const order of orders) {
    const a = from.find((s) => s.order === order);
    const b = to.find((s) => s.order === order);
    if (!a && b) out.push({ order, kind: "added", name: b.name, fields: [] });
    else if (a && !b) out.push({ order, kind: "removed", name: a.name, fields: [] });
    else if (a && b) {
      const fields: StageChange["fields"] = [];
      for (const f of FIELDS)
        if (norm(a[f]) !== norm(b[f])) fields.push({ field: f, from: norm(a[f]), to: norm(b[f]) });
      const ae = JSON.stringify(
        (a.requiredEvidence ?? []).map((e) => [e.label, e.required !== false]),
      );
      const be = JSON.stringify(
        (b.requiredEvidence ?? []).map((e) => [e.label, e.required !== false]),
      );
      if (ae !== be)
        fields.push({
          field: "requiredEvidence",
          from: a.requiredEvidence ?? [],
          to: b.requiredEvidence ?? [],
        });
      const aa = [...(a.approverUserIds ?? [])].sort().join(",");
      const ba = [...(b.approverUserIds ?? [])].sort().join(",");
      if (aa !== ba)
        fields.push({
          field: "approverUserIds",
          from: a.approverUserIds ?? [],
          to: b.approverUserIds ?? [],
        });
      if (fields.length) out.push({ order, kind: "changed", name: b.name, fields });
    }
  }
  return out;
}

export const FIELD_LABELS: Record<string, string> = {
  name: "Stage name",
  approverRole: "Approver role",
  minAmount: "Lowest amount",
  maxAmount: "Highest amount",
  dueInHours: "Due after (hours)",
  escalateAfterHours: "Escalate after (hours)",
  escalateToRole: "Escalate to",
  allowResubmit: "Allow resubmission",
  requireDistinctActor: "Different approver per stage",
  requiredEvidence: "Required evidence",
  approverUserIds: "Named approvers",
};
