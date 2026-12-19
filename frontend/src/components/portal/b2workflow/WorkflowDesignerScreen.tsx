// B2 workflow desk — designer: build a workflow or edit one (editing publishes a NEW version; running requests are untouched).
// Routes called:
//   GET  /workflows/definitions/catalogue        GET  /workflows/definitions/:id/editor
//   POST /workflows/definitions                  POST /workflows/definitions/:id/versions
import { useEffect, useState } from "react";
import { Loaded, Notice, useAction, useGet } from "../ui51";
import { Card, Check, Chip, Field } from "../ui56";
import { Banner, Hint, PageHeader, ToneBadge } from "../ui57";
import { PersonPicker, useDirectory } from "../ui58";
import { Select } from "../ui60";
import { ROLE_OPTIONS, numOrNullText, roleName, type EvidenceReq } from "./wfShared";

const BASE = "/workflows";

type Catalogue = {
  id: string;
  name: string;
  category: string;
  version: number;
  isActive: boolean;
  stages: number;
  requests: number;
  valueUnit: string | null;
}[];
type Editor = {
  id: string;
  name: string;
  description: string | null;
  category: string;
  version: number;
  isLatest: boolean;
  valueUnit: string | null;
  stages: {
    name: string;
    approverRole: string;
    approverUserIds?: string[];
    minAmount?: number | null;
    maxAmount?: number | null;
    dueInHours?: number | null;
    escalateAfterHours?: number | null;
    escalateToRole?: string | null;
    allowResubmit?: boolean;
    requireDistinctActor?: boolean;
    requiredEvidence?: EvidenceReq[];
  }[];
};

type Draft = {
  key: string;
  name: string;
  approverRole: string;
  approverUserIds: string[];
  minAmount: string;
  maxAmount: string;
  evidence: EvidenceReq[];
  dueInHours: string;
  escalateAfterHours: string;
  escalateToRole: string;
  allowResubmit: boolean;
  requireDistinctActor: boolean;
};

let counter = 0;
const blank = (): Draft => ({
  key: `s${++counter}`,
  name: "",
  approverRole: "DEPARTMENT_HEAD",
  approverUserIds: [],
  minAmount: "",
  maxAmount: "",
  evidence: [],
  dueInHours: "",
  escalateAfterHours: "",
  escalateToRole: "",
  allowResubmit: true,
  requireDistinctActor: true,
});

const fromEditor = (e: Editor): Draft[] =>
  e.stages.map((s) => ({
    key: `s${++counter}`,
    name: s.name,
    approverRole: s.approverRole,
    approverUserIds: s.approverUserIds ?? [],
    minAmount: s.minAmount === null || s.minAmount === undefined ? "" : String(s.minAmount),
    maxAmount: s.maxAmount === null || s.maxAmount === undefined ? "" : String(s.maxAmount),
    evidence: s.requiredEvidence ?? [],
    dueInHours: s.dueInHours ? String(s.dueInHours) : "",
    escalateAfterHours: s.escalateAfterHours ? String(s.escalateAfterHours) : "",
    escalateToRole: s.escalateToRole ?? "",
    allowResubmit: s.allowResubmit !== false,
    requireDistinctActor: s.requireDistinctActor !== false,
  }));

const toPayload = (d: Draft) => ({
  name: d.name.trim(),
  approverRole: d.approverRole,
  approverUserIds: d.approverUserIds,
  minAmount: numOrNullText(d.minAmount),
  maxAmount: numOrNullText(d.maxAmount),
  requiredEvidence: d.evidence
    .filter((e) => e.label.trim())
    .map((e) => ({ label: e.label.trim(), required: e.required })),
  dueInHours: numOrNullText(d.dueInHours),
  escalateAfterHours: numOrNullText(d.escalateAfterHours),
  escalateToRole: d.escalateToRole || null,
  allowResubmit: d.allowResubmit,
  requireDistinctActor: d.requireDistinctActor,
});

function problems(name: string, drafts: Draft[], isNew: boolean): string[] {
  const out: string[] = [];
  if (isNew && name.trim().length < 2) out.push("Give the workflow a name.");
  if (drafts.length === 0) out.push("Add at least one stage.");
  drafts.forEach((d, i) => {
    if (d.name.trim().length < 2) out.push(`Stage ${i + 1} needs a name.`);
    if (d.escalateAfterHours && !d.escalateToRole)
      out.push(`Stage ${i + 1}: choose who it escalates to.`);
    const lo = numOrNullText(d.minAmount);
    const hi = numOrNullText(d.maxAmount);
    if (lo !== null && hi !== null && lo > hi)
      out.push(`Stage ${i + 1}: the lowest amount is above the highest.`);
  });
  return out;
}

export default function WorkflowDesignerScreen() {
  const catalogue = useGet<Catalogue>(`${BASE}/definitions/catalogue`);
  const [pick, setPick] = useState<string>("");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Workflow designer"
        intro="Define who approves what, in which order, for which amounts and with which evidence. Saving changes to an existing workflow publishes a new version."
      />
      <Loaded q={catalogue}>
        {(rows) => (
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Choose a workflow"
          >
            <Chip on={pick === ""} onClick={() => setPick("")}>
              New workflow
            </Chip>
            {rows.map((r) => (
              <Chip key={r.id} on={pick === r.id} onClick={() => setPick(r.id)}>
                {r.name} v{r.version}
              </Chip>
            ))}
          </div>
        )}
      </Loaded>
      {pick ? (
        <EditExisting
          key={pick}
          id={pick}
          onSaved={(newId) => {
            catalogue.reload();
            setPick(newId);
          }}
        />
      ) : (
        <CreateNew
          onSaved={(id) => {
            catalogue.reload();
            setPick(id);
          }}
        />
      )}
    </div>
  );
}

function CreateNew({ onSaved }: { onSaved: (id: string) => void }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("general");
  const [description, setDescription] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([blank()]);
  const [done, setDone] = useState("");
  const act = useAction();
  const issues = problems(name, drafts, true);

  async function save() {
    setDone("");
    // The create route answers with the new definition; read its id after the call through the list refresh.
    const ok = await act.run(
      `${BASE}/definitions`,
      "POST",
      {
        name: name.trim(),
        category,
        description: description || undefined,
        stages: drafts.map(toPayload),
      },
      "Workflow created.",
    );
    if (ok) {
      setDone("Created. Pick it from the list above to refine it.");
      setName("");
      setDescription("");
      setDrafts([blank()]);
      onSaved("");
    }
  }
  return (
    <div className="space-y-4">
      <Card title="New workflow">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Name"
            value={name}
            onChange={setName}
            required
            hint="For example: Equipment purchase approval"
          />
          <Field
            label="Category"
            value={category}
            onChange={setCategory}
            hint="Used to group workflows, e.g. procurement, academic."
          />
        </div>
        <Field label="Description" value={description} onChange={setDescription} area rows={2} />
      </Card>
      <StageEditor drafts={drafts} setDrafts={setDrafts} />
      <SaveBar issues={issues} busy={act.busy} label="Create workflow" onSave={save} />
      <Notice msg={done || act.msg} err={act.err} />
    </div>
  );
}

function EditExisting({ id, onSaved }: { id: string; onSaved: (newId: string) => void }) {
  const q = useGet<Editor>(`${BASE}/definitions/${id}/editor`);
  return <Loaded q={q}>{(e) => <Editing e={e} onSaved={onSaved} />}</Loaded>;
}

function Editing({ e, onSaved }: { e: Editor; onSaved: (newId: string) => void }) {
  const [drafts, setDrafts] = useState<Draft[]>(() => fromEditor(e));
  const [note, setNote] = useState("");
  const [unit, setUnit] = useState(e.valueUnit ?? "KES");
  const act = useAction();
  useEffect(() => setDrafts(fromEditor(e)), [e]);
  const issues = problems(e.name, drafts, false);
  if (!e.isLatest)
    return (
      <Banner tone="warn" title="Older version">
        This is version {e.version}, which has been replaced. Choose the latest version from the
        list to edit.
      </Banner>
    );
  if (note.trim().length < 5) issues.push("Describe what you changed (at least 5 characters).");

  async function save() {
    const ok = await act.run(
      `${BASE}/definitions/${e.id}/versions`,
      "POST",
      { stages: drafts.map(toPayload), changeNote: note.trim(), valueUnit: unit || null },
      `Version ${e.version + 1} published. Running requests stay on version ${e.version}.`,
    );
    if (ok) onSaved("");
  }
  return (
    <div className="space-y-4">
      <Card title={`${e.name} — version ${e.version}`}>
        <p className="text-sm text-ink/70">
          Editing creates version {e.version + 1}. Requests already in progress keep the rules they
          started with.
        </p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Field label="Currency label for amounts" value={unit} onChange={setUnit} max={10} />
          <Field
            label="What changed?"
            value={note}
            onChange={setNote}
            required
            hint="Shown in the version history."
          />
        </div>
      </Card>
      <StageEditor drafts={drafts} setDrafts={setDrafts} />
      <SaveBar
        issues={issues}
        busy={act.busy}
        label={`Publish version ${e.version + 1}`}
        onSave={save}
      />
      <Notice msg={act.msg} err={act.err} />
    </div>
  );
}

function SaveBar({
  issues,
  busy,
  label,
  onSave,
}: {
  issues: string[];
  busy: boolean;
  label: string;
  onSave: () => void;
}) {
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="min-h-[44px] bg-navy px-5 text-sm text-white disabled:opacity-50"
        disabled={busy || issues.length > 0}
        onClick={onSave}
      >
        {busy ? "Saving…" : label}
      </button>
      {issues.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-ink/70" aria-label="Why saving is off">
          {issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StageEditor({ drafts, setDrafts }: { drafts: Draft[]; setDrafts: (d: Draft[]) => void }) {
  const patch = (key: string, p: Partial<Draft>) =>
    setDrafts(drafts.map((d) => (d.key === key ? { ...d, ...p } : d)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= drafts.length) return;
    const next = [...drafts];
    [next[i], next[j]] = [next[j], next[i]];
    setDrafts(next);
  };
  return (
    <div className="space-y-3">
      <h3 className="font-display text-lg">Stages, in order</h3>
      {drafts.map((d, i) => (
        <StageCard
          key={d.key}
          d={d}
          index={i}
          total={drafts.length}
          patch={(p) => patch(d.key, p)}
          move={(by) => move(i, by)}
          remove={() => setDrafts(drafts.filter((x) => x.key !== d.key))}
        />
      ))}
      <button
        type="button"
        className="min-h-[44px] border border-navy px-4 text-sm text-navy"
        onClick={() => setDrafts([...drafts, blank()])}
      >
        Add a stage
      </button>
    </div>
  );
}

function StageCard({
  d,
  index,
  total,
  patch,
  move,
  remove,
}: {
  d: Draft;
  index: number;
  total: number;
  patch: (p: Partial<Draft>) => void;
  move: (by: number) => void;
  remove: () => void;
}) {
  const dir = useDirectory();
  const [confirm, setConfirm] = useState(false);
  return (
    <Card
      title={`Stage ${index + 1}`}
      action={
        <span className="flex items-center gap-1 text-sm">
          <button
            type="button"
            className="min-h-[44px] min-w-[44px] border border-line"
            aria-label={`Move stage ${index + 1} up`}
            disabled={index === 0}
            onClick={() => move(-1)}
          >
            ↑
          </button>
          <button
            type="button"
            className="min-h-[44px] min-w-[44px] border border-line"
            aria-label={`Move stage ${index + 1} down`}
            disabled={index === total - 1}
            onClick={() => move(1)}
          >
            ↓
          </button>
          {confirm ? (
            <>
              <button
                type="button"
                className="min-h-[44px] bg-red-700 px-3 text-white"
                onClick={remove}
              >
                Yes, remove
              </button>
              <button
                type="button"
                className="min-h-[44px] px-2 underline"
                onClick={() => setConfirm(false)}
              >
                Keep
              </button>
            </>
          ) : (
            <button
              type="button"
              className="min-h-[44px] px-2 text-red-700 underline disabled:opacity-40"
              disabled={total === 1}
              onClick={() => setConfirm(true)}
            >
              Remove
            </button>
          )}
        </span>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Stage name" value={d.name} onChange={(v) => patch({ name: v })} required />
        <Select
          label="Approver role"
          value={d.approverRole}
          onChange={(v) => patch({ approverRole: v })}
          options={ROLE_OPTIONS}
        />
      </div>

      <div className="mt-3 space-y-2">
        <p className="text-sm font-medium">Named approvers (optional)</p>
        <Hint>
          When you name people, only they (or someone they delegate to) can decide this stage. Leave
          empty to let anyone with the role decide.
        </Hint>
        <div className="flex flex-wrap gap-2">
          {d.approverUserIds.map((id) => {
            const p = dir.people.find((x) => x.id === id);
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1 border border-line bg-white px-2 py-1 text-sm"
              >
                {p?.label ?? "Chosen person"}
                <button
                  type="button"
                  className="min-h-[32px] min-w-[32px] text-red-700"
                  aria-label={`Remove ${p?.label ?? "person"}`}
                  onClick={() =>
                    patch({ approverUserIds: d.approverUserIds.filter((x) => x !== id) })
                  }
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
        <PersonPicker
          labelText="Add an approver"
          value=""
          onChange={(id) =>
            id &&
            !d.approverUserIds.includes(id) &&
            patch({ approverUserIds: [...d.approverUserIds, id] })
          }
          people={dir.people.filter((p) => p.active)}
          ok={dir.ok}
        />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field
          label="Applies from amount (optional)"
          value={d.minAmount}
          onChange={(v) => patch({ minAmount: v })}
          hint="Leave empty for no lower limit."
        />
        <Field
          label="Applies up to amount (optional)"
          value={d.maxAmount}
          onChange={(v) => patch({ maxAmount: v })}
          hint="Leave empty for no upper limit."
        />
        <Field
          label="Decide within (hours)"
          value={d.dueInHours}
          onChange={(v) => patch({ dueInHours: v })}
          hint="Approvers are alerted when this passes."
        />
        <Field
          label="Escalate after (hours)"
          value={d.escalateAfterHours}
          onChange={(v) => patch({ escalateAfterHours: v })}
        />
        <Select
          label="Escalate to"
          value={d.escalateToRole}
          onChange={(v) => patch({ escalateToRole: v })}
          options={ROLE_OPTIONS}
          none="Nobody"
        />
      </div>

      <div className="mt-3 space-y-2">
        <p className="text-sm font-medium">Evidence needed before approving</p>
        {d.evidence.map((e, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <div className="min-w-[12rem] flex-1">
              <Field
                label={`Evidence ${i + 1}`}
                value={e.label}
                onChange={(v) =>
                  patch({ evidence: d.evidence.map((x, k) => (k === i ? { ...x, label: v } : x)) })
                }
              />
            </div>
            <Check
              label="Required"
              checked={e.required}
              onChange={(v) =>
                patch({ evidence: d.evidence.map((x, k) => (k === i ? { ...x, required: v } : x)) })
              }
            />
            <button
              type="button"
              className="min-h-[44px] px-2 text-red-700 underline"
              onClick={() => patch({ evidence: d.evidence.filter((_, k) => k !== i) })}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="min-h-[44px] border border-line px-3 text-sm"
          onClick={() => patch({ evidence: [...d.evidence, { label: "", required: true }] })}
        >
          Add evidence item
        </button>
      </div>

      <div className="mt-3 space-y-1">
        <Check
          label="A rejection sends the request back to its starter to fix and resubmit"
          checked={d.allowResubmit}
          onChange={(v) => patch({ allowResubmit: v })}
        />
        <Check
          label="This stage must be approved by someone who did not approve an earlier stage"
          checked={d.requireDistinctActor}
          onChange={(v) => patch({ requireDistinctActor: v })}
        />
      </div>
      <p className="mt-2 text-xs text-ink/60">
        Approver:{" "}
        <ToneBadge
          text={
            d.approverUserIds.length
              ? `${d.approverUserIds.length} named`
              : roleName(d.approverRole)
          }
          tone="neutral"
        />
      </p>
    </Card>
  );
}
