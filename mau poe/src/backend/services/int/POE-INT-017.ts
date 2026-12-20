import { defineService } from "../../core/service";
export type ExportVersion = "1" | "2" | "3";
export interface PortfolioExportV1 {
  format: "poe-export";
  version: "1";
  portfolio: { id: string; learnerRegNo: string; programme: string; state: string };
  evidence: Array<{
    id: string;
    title: string;
    kind: string;
    sha256: string;
    collectedAt: string;
    criteria: string[];
  }>;
  decisions: Array<{ criterion: string; outcome: string; by: string; at: string }>;
}
const upgrade12 = (d: any) => ({
  ...d,
  version: "2",
  evidence: d.evidence.map((e: any) => ({
    id: e.id,
    title: e.title,
    kind: e.kind,
    sha256: e.sha256,
    collectedAt: e.collectedAt,
    criterionIds: e.criteria,
    simulated: false,
  })),
  decisions: d.decisions.map((x: any) => ({
    criterionId: x.criterion,
    outcome: x.outcome,
    decidedBy: x.by,
    decidedAt: x.at,
    revision: 1,
  })),
});
const upgrade23 = (d: any) => ({
  ...d,
  version: "3",
  portfolio: { ...d.portfolio, manifest: null },
  evidence: d.evidence.map((e: any) => ({
    ...e,
    source: e.simulated ? "simulation" : "unspecified",
  })),
  decisions: d.decisions.map((x: any) => ({ ...x, toolRef: null })),
});
const downgrade32 = (d: any) => ({
  ...d,
  version: "2",
  portfolio: (({ manifest, ...p }) => p)(d.portfolio),
  evidence: d.evidence.map(({ source, ...e }: any) => e),
  decisions: d.decisions.map(({ toolRef, ...x }: any) => x),
});
const downgrade21 = (d: any) => ({
  ...d,
  version: "1",
  evidence: d.evidence.map((e: any) => ({
    id: e.id,
    title: e.title,
    kind: e.kind,
    sha256: e.sha256,
    collectedAt: e.collectedAt,
    criteria: e.criterionIds,
  })),
  decisions: d.decisions.map((x: any) => ({
    criterion: x.criterionId,
    outcome: x.outcome,
    by: x.decidedBy,
    at: x.decidedAt,
  })),
});
const REQ: Record<ExportVersion, { top: string[]; evidence: string[]; decisions: string[] }> = {
  "1": {
    top: ["portfolio", "evidence", "decisions"],
    evidence: ["id", "title", "kind", "sha256", "collectedAt", "criteria"],
    decisions: ["criterion", "outcome", "by", "at"],
  },
  "2": {
    top: ["portfolio", "evidence", "decisions"],
    evidence: ["id", "title", "kind", "sha256", "collectedAt", "criterionIds", "simulated"],
    decisions: ["criterionId", "outcome", "decidedBy", "decidedAt", "revision"],
  },
  "3": {
    top: ["portfolio", "evidence", "decisions"],
    evidence: [
      "id",
      "title",
      "kind",
      "sha256",
      "collectedAt",
      "criterionIds",
      "simulated",
      "source",
    ],
    decisions: ["criterionId", "outcome", "decidedBy", "decidedAt", "revision", "toolRef"],
  },
};
/** Versioned export formats. Three documented versions (1 = original, 2 = renamed criterion fields + revisions + simulated flag, 3 = adds source, manifest reference and tool reference). `validate` checks a document against its declared version; `convert` moves between versions step by step (upgrades fill documented defaults; downgrades drop fields and REPORT what was dropped so nothing is lost silently). */
export default defineService<
  { op: "validate"; doc: any } | { op: "convert"; doc: any; to: ExportVersion },
  any
>({ code: "POE-INT-017", name: "Support versioned export formats", roles: "any" }, (i) => {
  const check = (d: any): string[] => {
    const p: string[] = [];
    if (!d || d.format !== "poe-export") return ['format must be "poe-export"'];
    const v = d.version as ExportVersion;
    if (!REQ[v]) return [`unknown version ${d.version}`];
    for (const k of REQ[v].top) if (!(k in d)) p.push(`missing ${k}`);
    (d.evidence ?? []).forEach((e: any, n: number) => {
      for (const k of REQ[v].evidence) if (!(k in e)) p.push(`evidence[${n}] missing ${k}`);
    });
    (d.decisions ?? []).forEach((x: any, n: number) => {
      for (const k of REQ[v].decisions) if (!(k in x)) p.push(`decisions[${n}] missing ${k}`);
    });
    return p;
  };
  if (i.op === "validate") {
    const p = check(i.doc);
    return { valid: !p.length, version: i.doc?.version ?? null, problems: p };
  }
  const p0 = check(i.doc);
  if (p0.length) return { converted: false, problems: p0 };
  let d = i.doc;
  let v = Number(d.version);
  const to = Number(i.to);
  const dropped: string[] = [];
  while (v < to) {
    d = v === 1 ? upgrade12(d) : upgrade23(d);
    v++;
  }
  while (v > to) {
    if (v === 3) dropped.push("evidence[].source", "decisions[].toolRef", "portfolio.manifest");
    if (v === 2) dropped.push("evidence[].simulated", "decisions[].revision");
    d = v === 3 ? downgrade32(d) : downgrade21(d);
    v--;
  }
  const after = check(d);
  return {
    converted: !after.length,
    document: d,
    version: String(to),
    dropped: [...new Set(dropped)],
    problems: after,
  };
});
