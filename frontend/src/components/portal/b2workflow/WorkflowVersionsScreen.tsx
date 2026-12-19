// B2 workflow desk — version history of a workflow and a side-by-side comparison of two versions.
// Routes called: GET /workflows/definitions/catalogue, GET /workflows/definitions/:id/versions, GET /workflows/versions/compare
import { useState } from "react";
import { Loaded, day, useGet } from "../ui51";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { Select } from "../ui60";
import { roleName } from "./wfShared";

const BASE = "/workflows";
type Catalogue = { id: string; name: string; version: number }[];
type Version = {
  id: string;
  version: number;
  changeNote: string | null;
  isLatest: boolean;
  stages: number;
  runningOrFinished: number;
  publishedAt: string;
  supersededAt: string | null;
};
type Diff = {
  from: { version: number };
  to: { version: number };
  changes: {
    order: number;
    kind: "added" | "removed" | "changed";
    name: string;
    fields: { field: string; from: unknown; to: unknown }[];
  }[];
};

const FIELD: Record<string, string> = {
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

function show(field: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "none";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (field === "approverRole" || field === "escalateToRole") return roleName(String(v));
  if (Array.isArray(v))
    return v.length
      ? v
          .map((x) =>
            typeof x === "object" && x
              ? `${(x as { label?: string }).label ?? ""}${(x as { required?: boolean }).required === false ? " (optional)" : ""}`
              : String(x),
          )
          .join(", ")
      : "none";
  return String(v);
}

export default function WorkflowVersionsScreen() {
  const cat = useGet<Catalogue>(`${BASE}/definitions/catalogue`);
  const [defId, setDefId] = useState("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Workflow versions"
        intro="Every change to a workflow publishes a new version. Requests keep the version they started on, so you can always see which rules applied."
      />
      <Loaded q={cat} empty={<Empty>No workflows yet.</Empty>}>
        {(rows) => (
          <Select
            label="Workflow"
            value={defId}
            onChange={setDefId}
            none="Choose a workflow"
            options={rows.map((r) => ({ id: r.id, label: `${r.name} (latest v${r.version})` }))}
          />
        )}
      </Loaded>
      {defId ? (
        <VersionList key={defId} id={defId} />
      ) : (
        <Hint>Choose a workflow to see its versions.</Hint>
      )}
    </div>
  );
}

function VersionList({ id }: { id: string }) {
  const q = useGet<Version[]>(`${BASE}/definitions/${id}/versions`);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const diff = useGet<Diff>(
    a && b && a !== b ? `${BASE}/versions/compare?from=${a}&to=${b}` : null,
    [a, b],
  );
  return (
    <Loaded q={q}>
      {(rows) => (
        <div className="space-y-4">
          <ul className="divide-y divide-line border border-line bg-white text-sm">
            {rows.map((v) => (
              <li
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span>
                  <strong>Version {v.version}</strong> · published {day(v.publishedAt)} · {v.stages}{" "}
                  stage{v.stages === 1 ? "" : "s"} · {v.runningOrFinished} request
                  {v.runningOrFinished === 1 ? "" : "s"}
                  <span className="block text-xs text-ink/65">
                    {v.changeNote ?? "First version"}
                  </span>
                </span>
                <ToneBadge
                  text={v.isLatest ? "Current" : `Replaced ${day(v.supersededAt)}`}
                  tone={v.isLatest ? "ok" : "neutral"}
                />
              </li>
            ))}
          </ul>
          {rows.length > 1 ? (
            <div className="space-y-3">
              <h3 className="font-display text-lg">Compare two versions</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="From"
                  value={a}
                  onChange={setA}
                  none="Choose"
                  options={rows.map((v) => ({ id: v.id, label: `Version ${v.version}` }))}
                />
                <Select
                  label="To"
                  value={b}
                  onChange={setB}
                  none="Choose"
                  options={rows.map((v) => ({ id: v.id, label: `Version ${v.version}` }))}
                />
              </div>
              {a && b && a === b && <Hint>Choose two different versions.</Hint>}
              {a && b && a !== b && (
                <Loaded q={diff}>
                  {(d) =>
                    d.changes.length === 0 ? (
                      <Banner tone="ok" title="No differences">
                        Version {d.from.version} and version {d.to.version} have identical stages.
                      </Banner>
                    ) : (
                      <ul className="space-y-2">
                        {d.changes.map((c) => (
                          <li key={c.order} className="border border-line bg-white p-3 text-sm">
                            <p className="font-medium">
                              Stage {c.order}: {c.name}{" "}
                              <ToneBadge
                                text={
                                  c.kind === "added"
                                    ? "Added"
                                    : c.kind === "removed"
                                      ? "Removed"
                                      : "Changed"
                                }
                                tone={
                                  c.kind === "added"
                                    ? "ok"
                                    : c.kind === "removed"
                                      ? "danger"
                                      : "warn"
                                }
                              />
                            </p>
                            {c.fields.map((f) => (
                              <p key={f.field} className="text-xs text-ink/75">
                                {FIELD[f.field] ?? f.field}: {show(f.field, f.from)} →{" "}
                                <strong>{show(f.field, f.to)}</strong>
                              </p>
                            ))}
                          </li>
                        ))}
                      </ul>
                    )
                  }
                </Loaded>
              )}
            </div>
          ) : (
            <Hint>This workflow has only one version, so there is nothing to compare yet.</Hint>
          )}
        </div>
      )}
    </Loaded>
  );
}
