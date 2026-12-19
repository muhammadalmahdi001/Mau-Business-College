// Routes called: GET /registry-b7-qa/evidence, /evidence/:id/versions; POST /evidence, /evidence/:id/submit|approve|reject|version|verify|supersede
import { useState } from "react";
import { Loaded, useGet, day } from "../ui51";
import { apiFetch } from "../../../lib/api";
import { Card, Field, Figure, FigureRow } from "../ui56";
import { Empty, TagInput } from "../ui57";
import { ActionButton, DateBox, SelectField } from "../b3shared";
import { Item, ReasonAction, Ticks, inputDate, useDo } from "../b6shared/b6kit";
import { FilePick, Status, asList, firstProblem, type PickedFile } from "../b7shared/b7kit";

const BASE = "/registry-b7-qa";
type Rec = {
  id: string;
  code: string;
  title: string;
  owner: string;
  mine: boolean;
  source: string;
  sourceRef: string | null;
  evidenceDate: string;
  version: number;
  classification: string;
  approvalStatus: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectNote: string | null;
  sealed: boolean;
  sha256: string | null;
  standardRefs: string[];
  retainUntil: string | null;
  stale: boolean;
};
type Board = {
  standards: string[];
  classes: { id: string; label: string; roles: string }[];
  sources: { id: string; label: string }[];
  canSubmit: boolean;
  canApprove: boolean;
  hiddenCount: number;
  coverage: { standard: string; approved: number; waiting: number }[];
  items: Rec[];
};
type Version = {
  version: number;
  sha256: string;
  sizeBytes: number;
  fileName: string;
  note: string | null;
  addedBy: string;
  at: string;
};

export default function EvidencePanel() {
  const [std, setStd] = useState("");
  const [st, setSt] = useState("");
  const [text, setText] = useState("");
  const qs = new URLSearchParams();
  if (std) qs.set("standard", std);
  if (st) qs.set("status", st);
  if (text.trim()) qs.set("q", text.trim());
  const q = useGet<Board>(`${BASE}/evidence${qs.toString() ? `?${qs}` : ""}`);
  const [adding, setAdding] = useState(false);
  return (
    <Loaded q={q}>
      {(d) => (
        <div className="space-y-4">
          <FigureRow>
            {d.coverage.slice(0, 4).map((c) => (
              <Figure
                key={c.standard}
                label={c.standard}
                value={`${c.approved} approved`}
                tone={c.waiting ? "warn" : undefined}
              />
            ))}
          </FigureRow>
          {d.hiddenCount > 0 && (
            <p className="text-xs text-ink/60">
              {d.hiddenCount} item(s) are not shown because they are classified above your access.
            </p>
          )}
          <div className="grid items-end gap-3 sm:grid-cols-4">
            <SelectField
              label="Standard"
              blank="All standards"
              value={std}
              onChange={setStd}
              options={d.standards.map((s) => ({ id: s, label: s }))}
            />
            <SelectField
              label="Status"
              blank="Any status"
              value={st}
              onChange={setSt}
              options={[
                { id: "draft", label: "Draft" },
                { id: "submitted", label: "Waiting for approval" },
                { id: "approved", label: "Approved" },
                { id: "rejected", label: "Sent back" },
                { id: "superseded", label: "Replaced" },
              ]}
            />
            <Field label="Search titles" value={text} onChange={setText} />
            {d.canSubmit && (
              <ActionButton kind="primary" onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Add evidence"}
              </ActionButton>
            )}
          </div>
          {adding && (
            <AddForm
              d={d}
              done={() => {
                setAdding(false);
                q.reload();
              }}
            />
          )}
          {d.items.length === 0 && <Empty>No evidence matches.</Empty>}
          {d.items.map((r) => (
            <EvidenceCard key={r.id} r={r} d={d} reload={q.reload} />
          ))}
        </div>
      )}
    </Loaded>
  );
}

function EvidenceCard({ r, d, reload }: { r: Rec; d: Board; reload: () => void }) {
  const act = useDo(reload);
  const [panel, setPanel] = useState<"" | "versions" | "verify" | "version">("");
  const cls = d.classes.find((c) => c.id === r.classification);
  return (
    <Item
      title={`${r.code} — ${r.title}`}
      sub={`${r.owner} · evidence dated ${day(r.evidenceDate)} · version ${r.version}`}
      badges={
        <>
          <Status
            s={r.approvalStatus}
            text={r.approvalStatus === "submitted" ? "Waiting for approval" : r.approvalStatus}
          />
          <Status s="neutral" text={cls?.label ?? r.classification} />
          {r.sealed && <Status s="verified" text="Sealed" />}
          {r.stale && <Status s="stale" text="Needs refreshing" />}
        </>
      }
      actions={
        <>
          {act.view}
          {r.mine && ["draft", "rejected"].includes(r.approvalStatus) && (
            <ActionButton
              busy={act.busy}
              onClick={() =>
                void act.run(`${BASE}/evidence/${r.id}/submit`, "POST", {}, "Sent for approval.")
              }
            >
              Submit for approval
            </ActionButton>
          )}
          {d.canApprove && r.approvalStatus === "submitted" && (
            <>
              <ActionButton
                busy={act.busy}
                disabled={r.mine}
                why="You cannot approve evidence you own."
                onClick={() =>
                  void act.run(`${BASE}/evidence/${r.id}/approve`, "POST", {}, "Approved.")
                }
              >
                Approve
              </ActionButton>
              <ReasonAction
                label="Send back"
                min={10}
                busy={act.busy}
                placeholder="What must change?"
                onGo={(note) =>
                  void act.run(`${BASE}/evidence/${r.id}/reject`, "POST", { note }, "Sent back.")
                }
              />
            </>
          )}
          {d.canApprove && r.approvalStatus === "approved" && (
            <ReasonAction
              label="Mark as replaced"
              min={10}
              busy={act.busy}
              placeholder="What replaces it?"
              onGo={(note) =>
                void act.run(
                  `${BASE}/evidence/${r.id}/supersede`,
                  "POST",
                  { note },
                  "Marked as replaced.",
                )
              }
            />
          )}
          <button
            type="button"
            className="min-h-[44px] text-sm underline"
            onClick={() => setPanel(panel === "versions" ? "" : "versions")}
          >
            Versions
          </button>
          {r.sealed && (
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setPanel(panel === "verify" ? "" : "verify")}
            >
              Check a file against the seal
            </button>
          )}
          {r.mine && (
            <button
              type="button"
              className="min-h-[44px] text-sm underline"
              onClick={() => setPanel(panel === "version" ? "" : "version")}
            >
              Upload a new version
            </button>
          )}
        </>
      }
    >
      <p className="text-xs text-ink/70">Supports: {r.standardRefs.join(", ") || "—"}</p>
      {r.sourceRef && <p className="text-xs text-ink/70">Source: {r.sourceRef}</p>}
      {r.rejectNote && <p className="text-sm text-red-700">Sent back: {r.rejectNote}</p>}
      {r.sha256 && <p className="break-all font-mono text-xs text-ink/60">SHA-256 {r.sha256}</p>}
      {r.approvedBy && (
        <p className="text-xs text-ink/70">
          Approved by {r.approvedBy} on {day(r.approvedAt)}
        </p>
      )}
      {panel === "versions" && <Versions id={r.id} />}
      {panel === "verify" && <Verify id={r.id} />}
      {panel === "version" && (
        <NewVersion
          id={r.id}
          done={() => {
            setPanel("");
            reload();
          }}
        />
      )}
    </Item>
  );
}

function Versions({ id }: { id: string }) {
  const q = useGet<{ items: Version[] }>(`${BASE}/evidence/${id}/versions`);
  return (
    <Loaded q={q}>
      {(d) => (
        <ul className="space-y-1">
          {asList<Version>(d.items).map((v) => (
            <li key={v.version} className="border border-line p-2 text-sm">
              <span className="font-medium">Version {v.version}</span> · {v.fileName || "link"} ·{" "}
              {v.sizeBytes ? `${Math.max(1, Math.round(v.sizeBytes / 1024))} KB` : ""} · {v.addedBy}
              , {day(v.at)}
              {v.note && <span className="block text-xs text-ink/70">{v.note}</span>}
              <span className="block break-all font-mono text-xs text-ink/60">{v.sha256}</span>
            </li>
          ))}
        </ul>
      )}
    </Loaded>
  );
}

function Verify({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [f, setF] = useState<PickedFile | null>(null);
  const [res, setRes] = useState<boolean | null>(null);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      <FilePick
        label="File to check"
        hint="Choose the file you hold. It is compared with the sealed copy and is not stored."
        onPick={(x) => {
          setF(x);
          setRes(null);
        }}
      />
      <ActionButton
        busy={busy}
        disabled={!f}
        why="Choose a file first."
        onClick={() => {
          setBusy(true);
          setErr("");
          apiFetch<{ matches: boolean }>(`${BASE}/evidence/${id}/verify`, {
            method: "POST",
            body: JSON.stringify({ file: f }),
          })
            .then((r) => setRes(r.matches))
            .catch((e) => setErr((e as Error).message || "The file could not be compared."))
            .finally(() => setBusy(false));
        }}
      >
        Compare
      </ActionButton>
      {res === true && (
        <p role="status" className="text-sm text-green-800">
          This is exactly the sealed file.
        </p>
      )}
      {res === false && (
        <p role="alert" className="text-sm text-red-700">
          This file is different from the sealed one. It has been changed or is another file.
        </p>
      )}
    </div>
  );
}

function NewVersion({ id, done }: { id: string; done: () => void }) {
  const act = useDo(done);
  const [f, setF] = useState<PickedFile | null>(null);
  const [note, setNote] = useState("");
  const why = firstProblem([
    [note.trim().length < 10, "Say what changed (10+ characters)."],
    [!f, "Choose the new file."],
  ]);
  return (
    <div className="space-y-2 border-t border-line pt-2">
      {act.view}
      <p className="text-xs text-ink/60">A new version needs approval again.</p>
      <FilePick label="New file" onPick={setF} />
      <Field label="What changed" value={note} max={600} onChange={setNote} />
      <ActionButton
        busy={act.busy}
        disabled={!!why}
        why={why}
        onClick={() =>
          void act.run(
            `${BASE}/evidence/${id}/version`,
            "POST",
            { note: note.trim(), file: f },
            "New version saved.",
          )
        }
      >
        Save version
      </ActionButton>
    </div>
  );
}

function AddForm({ d, done }: { d: Board; done: () => void }) {
  const act = useDo(done);
  const [f, setF] = useState({
    title: "",
    source: d.sources[0]?.id ?? "upload",
    ref: "",
    date: inputDate(0),
    cls: d.classes[0]?.id ?? "public",
    retain: "",
  });
  const [refs, setRefs] = useState<string[]>([]);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [extra, setExtra] = useState<string[]>([]);
  const isLink = f.source === "link";
  const isUpload = f.source === "upload";
  const all = [...refs, ...extra];
  const why = firstProblem([
    [f.title.trim().length < 5, "Give the evidence a title (5+ characters)."],
    [all.length === 0, "Tick at least one standard it supports."],
    [isLink && !/^https?:\/\//.test(f.ref), "A link must start with http:// or https://."],
    [isUpload && !file, "Choose the file to upload."],
  ]);
  return (
    <Card title="Add evidence">
      {act.view}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" value={f.title} max={200} onChange={(v) => setF({ ...f, title: v })} />
        <SelectField
          label="Where it comes from"
          value={f.source}
          options={d.sources}
          onChange={(v) => setF({ ...f, source: v })}
        />
        <DateBox
          label="Date of the evidence"
          value={f.date}
          onChange={(v) => setF({ ...f, date: v })}
        />
        <SelectField
          label="Who may see it"
          value={f.cls}
          options={d.classes.map((c) => ({ id: c.id, label: `${c.label} — ${c.roles}` }))}
          onChange={(v) => setF({ ...f, cls: v })}
        />
        <DateBox
          label="Keep until (optional)"
          value={f.retain}
          onChange={(v) => setF({ ...f, retain: v })}
        />
        {(isLink || f.source === "external") && (
          <Field
            label={isLink ? "Link" : "Where to find it"}
            value={f.ref}
            max={500}
            onChange={(v) => setF({ ...f, ref: v })}
          />
        )}
      </div>
      {isUpload && (
        <div className="mt-3">
          <FilePick
            label="File"
            hint="Up to 2 MB. It is sealed with a SHA-256 fingerprint."
            onPick={setFile}
          />
        </div>
      )}
      <div className="mt-3 space-y-3">
        <Ticks
          label="Standards it supports"
          options={d.standards.map((s) => ({ id: s, label: s }))}
          value={refs}
          onChange={setRefs}
        />
        <TagInput label="Other standards or clauses (optional)" tags={extra} onChange={setExtra} />
      </div>
      <div className="mt-3">
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/evidence`,
              "POST",
              {
                title: f.title.trim(),
                source: f.source,
                sourceRef: f.ref.trim() || null,
                evidenceDate: new Date(`${f.date}T12:00:00`).toISOString(),
                classification: f.cls,
                standardRefs: all,
                retainUntil: f.retain ? new Date(`${f.retain}T12:00:00`).toISOString() : null,
                file: isUpload ? file : null,
              },
              "Saved as a draft.",
            )
          }
        >
          Save draft
        </ActionButton>
      </div>
    </Card>
  );
}
