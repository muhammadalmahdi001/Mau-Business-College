// Routes called: GET /registry-b7-tvc/standards, /standards/map, /standards/people, /standards/evidence, /standards/clauses/:id/history; POST /standards/clauses/:id/assess, /standards/import
import { useState } from "react";
import { Loaded, useGet, day, when } from "../ui51";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, inputDate, useDo } from "../b6shared/b6kit";
import { Status, asList, firstProblem } from "../b7shared/b7kit";

const BASE = "/registry-b7-tvc";
type Clause = {
  id: string;
  clause: string;
  title: string;
  parent: string | null;
  health: string;
  status: string;
  basisType: string | null;
  basisRef: string | null;
  evidence: string | null;
  owner: string | null;
  ownerId: string | null;
  assessedAt: string | null;
  nextReviewAt: string | null;
  note: string | null;
};
type Map = {
  standard: string;
  statuses: { id: string; label: string }[];
  basis: { id: string; label: string }[];
  canWork: boolean;
  items: Clause[];
  summary: {
    total: number;
    met: number;
    partial: number;
    gap: number;
    unassessed: number;
    stale: number;
    notApplicable: number;
    readinessPercent: number;
  };
};

export default function StandardsPanel() {
  const list = useGet<{ items: { standard: string; clauses: number }[] }>(`${BASE}/standards`);
  const [std, setStd] = useState("TVETS 05:2023");
  const [filter, setFilter] = useState("open");
  const q = useGet<Map>(`${BASE}/standards/map?standard=${encodeURIComponent(std)}`);
  const [importing, setImporting] = useState(false);
  return (
    <div className="space-y-4">
      <Loaded q={q}>
        {(d) => {
          const items = d.items.filter((c) =>
            filter === "all"
              ? true
              : filter === "open"
                ? ["unassessed", "gap", "partial", "stale"].includes(c.health)
                : c.health === filter,
          );
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <SelectField
                  label="Standard"
                  value={std}
                  onChange={setStd}
                  options={[
                    { id: "TVETS 05:2023", label: "TVETS 05:2023 (ODeL)" },
                    ...asList<{ standard: string; clauses: number }>(list.data?.items)
                      .filter((s) => s.standard !== "TVETS 05:2023")
                      .map((s) => ({ id: s.standard, label: s.standard })),
                  ]}
                />
                <SelectField
                  label="Show clauses"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { id: "open", label: "Needing work" },
                    { id: "gap", label: "Gaps" },
                    { id: "met", label: "Met" },
                    { id: "all", label: "All" },
                  ]}
                />
                {d.canWork && (
                  <ActionButton kind="plain" onClick={() => setImporting(!importing)}>
                    {importing ? "Close" : "Add another standard"}
                  </ActionButton>
                )}
              </div>
              {importing && (
                <ImportForm
                  done={(s) => {
                    setImporting(false);
                    setStd(s);
                    list.reload();
                    q.reload();
                  }}
                />
              )}
              <FigureRow>
                <Figure
                  label="Ready (met or not applicable)"
                  value={`${d.summary.readinessPercent}%`}
                />
                <Figure label="Met" value={d.summary.met} />
                <Figure
                  label="Partly met"
                  value={d.summary.partial}
                  tone={d.summary.partial ? "warn" : undefined}
                />
                <Figure
                  label="Gaps"
                  value={d.summary.gap}
                  tone={d.summary.gap ? "danger" : undefined}
                />
                <Figure label="Not assessed" value={d.summary.unassessed} />
                <Figure
                  label="Review overdue"
                  value={d.summary.stale}
                  tone={d.summary.stale ? "warn" : undefined}
                />
              </FigureRow>
              {items.length === 0 && <Empty>No clauses in this view.</Empty>}
              {items.map((c) => (
                <ClauseCard key={c.id} c={c} d={d} std={std} reload={q.reload} />
              ))}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}

function ClauseCard({ c, d, std, reload }: { c: Clause; d: Map; std: string; reload: () => void }) {
  const [mode, setMode] = useState<"" | "assess" | "history">("");
  return (
    <Item
      title={`${c.clause} ${c.title}`}
      sub={
        c.owner
          ? `Owner ${c.owner}${c.assessedAt ? ` · assessed ${day(c.assessedAt)}` : ""}`
          : "No owner yet"
      }
      badges={
        <Status
          s={c.health === "unassessed" ? "unassessed" : c.health}
          text={
            c.health === "stale"
              ? "Review overdue"
              : c.health === "unassessed"
                ? "Not assessed"
                : (d.statuses.find((s) => s.id === c.health)?.label ?? c.health)
          }
        />
      }
      actions={
        <>
          {d.canWork && (
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setMode(mode === "assess" ? "" : "assess")}
            >
              Assess
            </button>
          )}
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setMode(mode === "history" ? "" : "history")}
          >
            History
          </button>
        </>
      }
    >
      {c.basisRef && (
        <p className="text-sm">
          Basis ({d.basis.find((b) => b.id === c.basisType)?.label ?? c.basisType}): {c.basisRef}
          {c.evidence && <span className="block text-xs text-ink/70">Evidence: {c.evidence}</span>}
        </p>
      )}
      {c.note && <p className="text-sm text-ink/80">{c.note}</p>}
      {c.nextReviewAt && <p className="text-xs text-ink/60">Next review {day(c.nextReviewAt)}</p>}
      {mode === "assess" && (
        <Assess
          c={c}
          d={d}
          std={std}
          done={() => {
            setMode("");
            reload();
          }}
        />
      )}
      {mode === "history" && <History id={c.id} />}
    </Item>
  );
}

function Assess({ c, d, std, done }: { c: Clause; d: Map; std: string; done: () => void }) {
  const ppl = useGet<{ items: { id: string; label: string }[] }>(`${BASE}/standards/people`);
  const ev = useGet<{ items: { id: string; label: string }[] }>(
    `${BASE}/standards/evidence?standard=${encodeURIComponent(std)}`,
  );
  const act = useDo(done);
  const [f, setF] = useState({
    status: c.status === "unassessed" ? "met" : c.status,
    basis: c.basisType ?? d.basis[0]?.id ?? "process",
    ref: c.basisRef ?? "",
    evidence: "",
    owner: c.ownerId ?? "",
    next: inputDate(180),
    note: c.note ?? "",
  });
  const why = firstProblem([
    [f.ref.trim().length < 10, "Say where the proof can be found (10+ characters)."],
    [f.basis === "evidence" && !f.evidence, "Choose the approved evidence record."],
    [!f.owner, "Choose the owner."],
    [new Date(f.next) <= new Date(), "Set a review date in the future."],
    [
      ["gap", "partial"].includes(f.status) && f.note.trim().length < 15,
      "Explain the gap or what is missing (15+ characters).",
    ],
  ]);
  return (
    <Card title={`Assess clause ${c.clause}`}>
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Result"
          value={f.status}
          onChange={(v) => setF({ ...f, status: v })}
          options={d.statuses}
        />
        <SelectField
          label="Basis"
          value={f.basis}
          onChange={(v) => setF({ ...f, basis: v })}
          options={d.basis}
        />
        <Field
          label="Where the proof is"
          value={f.ref}
          max={500}
          onChange={(v) => setF({ ...f, ref: v })}
        />
        {f.basis === "evidence" && (
          <Loaded q={ev}>
            {(e) => (
              <SelectField
                label="Evidence record"
                blank="Choose"
                value={f.evidence}
                onChange={(v) => setF({ ...f, evidence: v })}
                options={asList<{ id: string; label: string }>(e.items)}
                hint="Only approved evidence for this standard is listed."
              />
            )}
          </Loaded>
        )}
        <Loaded q={ppl}>
          {(p) => (
            <SelectField
              label="Owner"
              blank="Choose"
              value={f.owner}
              onChange={(v) => setF({ ...f, owner: v })}
              options={asList<{ id: string; label: string }>(p.items)}
            />
          )}
        </Loaded>
        <DateBox label="Review again on" value={f.next} onChange={(v) => setF({ ...f, next: v })} />
      </div>
      <div className="mt-3">
        <Field
          label="Note"
          area
          rows={2}
          max={1200}
          value={f.note}
          onChange={(v) => setF({ ...f, note: v })}
        />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/standards/clauses/${c.id}/assess`,
              "POST",
              {
                status: f.status,
                basisType: f.basis,
                basisRef: f.ref.trim(),
                evidenceId: f.basis === "evidence" ? f.evidence : null,
                ownerId: f.owner,
                nextReviewAt: new Date(`${f.next}T12:00:00`).toISOString(),
                note: f.note.trim(),
              },
              "Assessment saved.",
            )
          }
        >
          Save assessment
        </ActionButton>
      </div>
    </Card>
  );
}

function History({ id }: { id: string }) {
  const q = useGet<{ items: { at: string; status: string; note: string | null; by: string }[] }>(
    `${BASE}/standards/clauses/${id}/history`,
  );
  return (
    <Loaded q={q}>
      {(h) => (
        <ul className="space-y-1 text-sm">
          {h.items.length === 0 && <li className="text-ink/70">No assessments yet.</li>}
          {h.items.map((x, i) => (
            <li key={i}>
              {when(x.at)} — {x.by}: <Status s={x.status} />
              {x.note && <span className="block text-xs text-ink/70">{x.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </Loaded>
  );
}

function ImportForm({ done }: { done: (standard: string) => void }) {
  const act = useDo(() => done(name.trim()));
  const [name, setName] = useState("");
  const [csv, setCsv] = useState("");
  const why = firstProblem([
    [name.trim().length < 3, "Name the standard."],
    [
      csv.trim().split("\n").length < 2,
      "Paste a CSV with a header line (clause,title) and at least one clause.",
    ],
  ]);
  return (
    <Card title="Add another standard">
      {act.view}
      <Field label="Standard name" value={name} max={80} onChange={setName} />
      <Field
        label="Clauses (CSV with columns clause,title)"
        area
        rows={6}
        max={60000}
        hint={"Example:\nclause,title\n4.1,Understanding the organisation"}
        value={csv}
        onChange={setCsv}
      />
      <div className="mt-2">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/standards/import`,
              "POST",
              { standard: name.trim(), csv },
              "Clauses imported.",
            )
          }
        >
          Import
        </ActionButton>
      </div>
    </Card>
  );
}
