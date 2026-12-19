// A18 — quality reviews (QA001-006, 010, 015, 017-019, 023-026, 030; CMP034; DASH010).
import { QualityEvidencePanel } from "../../components/portal/QualityEvidencePanel"; // A31 FDB020
import { FormEvent, useCallback, useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection, StatCard, Badge } from "../../components/portal/Primitives";
import SubjectPicker from "../../components/SubjectPicker";
import { apiFetch, downloadFrom, useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";

type Kind = {
  key: string;
  label: string;
  subjectType: string;
  codes: string[];
  description: string;
};
type Row = {
  id: string;
  kind: string;
  title: string;
  subjectLabel: string;
  status: string;
  overdue: boolean;
  requestedByName: string;
  assigneeName: string | null;
  dueDate: string | null;
  evidenceCount: number;
};
type Dash = {
  open: number;
  overdue: number;
  unassigned: number;
  averageDaysToDecision: number | null;
  correctiveActions: { open: number; overdue: number };
  requirements: { unmetMandatory: number; reviewOverdue: number };
};
type Detail = Row & {
  scope: string | null;
  decisionNote: string | null;
  allowedActions: string[];
  canAssign: boolean;
  openActions: number;
  events: {
    id: string;
    actorName: string;
    action: string;
    toStatus: string | null;
    note: string | null;
    createdAt: string;
  }[];
  evidence: { id: string; title: string; url: string; addedByName: string }[];
  actions: {
    id: string;
    description: string;
    status: string;
    assignedToName: string;
    dueDate: string | null;
  }[];
};
type Person = { id: string; name: string; role: string };

const links = [
  { to: "/admin/dashboard", label: "Dashboard" },
  { to: "/admin/compliance", label: "Compliance & QA" },
  { to: "/admin/corrective-actions", label: "Corrective Actions" },
  ...A18_LINKS,
];
const LABEL: Record<string, string> = {
  start: "Start review",
  request_changes: "Ask for changes",
  resubmit: "Send back for review",
  approve: "Approve",
  reject: "Reject",
  withdraw: "Withdraw",
  reopen: "Reopen",
};
const tone = (s: string) =>
  (s === "approved"
    ? "ok"
    : s === "rejected" || s === "withdrawn"
      ? "danger"
      : s === "changes_requested"
        ? "warn"
        : "neutral") as "ok" | "warn" | "danger" | "neutral";

export default function AdminQualityReviews() {
  const userName = useCurrentUserName();
  const [kinds, setKinds] = useState<Kind[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [dash, setDash] = useState<Dash | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [filter, setFilter] = useState({ status: "", kind: "", open: true });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ kind: "", subjectId: "", title: "", scope: "", dueDate: "" });
  const [note, setNote] = useState("");
  const [ev, setEv] = useState({ title: "", url: "" });
  const [act, setAct] = useState({ description: "", assignedToId: "", dueDate: "" });
  const [assignee, setAssignee] = useState("");
  const [evQ, setEvQ] = useState("");
  const [evHits, setEvHits] = useState<
    {
      id: string;
      title: string;
      url: string;
      addedByName: string;
      review: { id: string; title: string; subjectLabel: string };
    }[]
  >([]);
  // QA019: one search across the evidence of every review.
  useEffect(() => {
    if (evQ.trim().length < 2) {
      setEvHits([]);
      return;
    }
    const t = setTimeout(() => {
      apiFetch<typeof evHits>(`/quality-reviews/evidence?q=${encodeURIComponent(evQ)}`)
        .then(setEvHits)
        .catch(() => setEvHits([]));
    }, 300);
    return () => clearTimeout(t);
  }, [evQ]);
  const kind = kinds.find((k) => k.key === form.kind);

  const fail = (e: unknown, fallback: string) =>
    setError(e instanceof Error ? e.message : fallback);
  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (filter.status) qs.set("status", filter.status);
    if (filter.kind) qs.set("kind", filter.kind);
    if (filter.open && !filter.status) qs.set("open", "1");
    try {
      const [r, d] = await Promise.all([
        apiFetch<Row[]>(`/quality-reviews?${qs}`),
        apiFetch<Dash>("/quality-reviews/dashboard"),
      ]);
      setRows(r);
      setDash(d);
      setError("");
    } catch (e) {
      fail(e, "Could not load reviews.");
    }
  }, [filter]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    apiFetch<{ kinds: Kind[] }>("/quality-reviews/kinds")
      .then((k) => setKinds(k.kinds))
      .catch(() => undefined);
    apiFetch<Person[]>("/quality-reviews/people")
      .then(setPeople)
      .catch(() => undefined);
  }, []);

  async function open(id: string) {
    try {
      setDetail(await apiFetch<Detail>(`/quality-reviews/${id}`));
      setNote("");
      setError("");
    } catch (e) {
      fail(e, "Could not open the review.");
    }
  }
  async function run(fn: () => Promise<unknown>, reopenId?: string) {
    setBusy(true);
    try {
      await fn();
      await load();
      if (reopenId) await open(reopenId);
    } catch (e) {
      fail(e, "That did not work.");
    } finally {
      setBusy(false);
    }
  }
  const post = (path: string, body: unknown, method = "POST") =>
    apiFetch(`/quality-reviews${path}`, { method, body: JSON.stringify(body) });

  function create(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const r = (await post("", {
        kind: form.kind,
        subjectId: form.subjectId,
        title: form.title,
        scope: form.scope || undefined,
        dueDate: form.dueDate || null,
      })) as { id: string };
      setForm({ kind: "", subjectId: "", title: "", scope: "", dueDate: "" });
      await open(r.id);
    });
  }

  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Quality reviews</h1>
      <p className="mt-1 text-sm text-ink/60">
        One workflow for course, curriculum, assessment, programme and regulatory reviews: a named
        reviewer, evidence, corrective actions and a recorded decision.
      </p>
      {error && (
        <p role="alert" className="mt-4 text-sm text-navy-dark">
          {error}
        </p>
      )}

      {dash && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Open reviews"
            value={dash.open}
            hint={`${dash.unassigned} without a reviewer`}
          />
          <StatCard label="Overdue reviews" value={dash.overdue} />
          <StatCard
            label="Open corrective actions"
            value={dash.correctiveActions.open}
            hint={`${dash.correctiveActions.overdue} overdue`}
          />
          <StatCard
            label="Mandatory requirements not met"
            value={dash.requirements.unmetMandatory}
            hint={`${dash.requirements.reviewOverdue} past review date`}
          />
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_380px]">
        <PortalSection
          title="Register"
          action={
            <span className="flex gap-3 text-sm">
              <button
                className="underline"
                onClick={() =>
                  downloadFrom(
                    `/quality-reviews/export.csv?part=reviews${filter.kind ? `&kind=${filter.kind}` : ""}`,
                    "quality-reviews.csv",
                  )
                }
              >
                Register CSV
              </button>
              <button
                className="underline"
                onClick={() =>
                  downloadFrom(
                    "/quality-reviews/export.csv?part=events",
                    "quality-review-trail.csv",
                  )
                }
              >
                Audit trail CSV
              </button>
            </span>
          }
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <select
              className="input"
              value={filter.kind}
              onChange={(e) => setFilter({ ...filter, kind: e.target.value })}
              aria-label="Review type"
            >
              <option value="">All types</option>
              {kinds.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={filter.status}
              onChange={(e) => setFilter({ ...filter, status: e.target.value })}
              aria-label="Status"
            >
              <option value="">Open only</option>
              {[
                "requested",
                "in_review",
                "changes_requested",
                "approved",
                "rejected",
                "withdrawn",
              ].map((s) => (
                <option key={s} value={s}>
                  {s.replace("_", " ")}
                </option>
              ))}
            </select>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-ink/60">No reviews match.</p>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    className="block w-full py-3 text-left hover:bg-paper"
                    onClick={() => open(r.id)}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium">{r.title}</span>
                      <Badge tone={r.overdue ? "danger" : tone(r.status)}>
                        {r.overdue ? "overdue" : r.status.replace("_", " ")}
                      </Badge>
                    </span>
                    <span className="block text-xs text-ink/55">
                      {kinds.find((k) => k.key === r.kind)?.label ?? r.kind} · {r.subjectLabel} ·
                      reviewer: {r.assigneeName ?? "not named"} · {r.evidenceCount} evidence
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </PortalSection>

        <PortalSection title="Ask for a review">
          <form onSubmit={create} className="grid gap-3">
            <select
              required
              className="input"
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value, subjectId: "" })}
              aria-label="Type of review"
            >
              <option value="">Type of review…</option>
              {kinds.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
            {kind && (
              <p className="text-xs text-ink/55">
                {kind.description} ({kind.codes.join(", ")})
              </p>
            )}
            {kind && (
              <SubjectPicker
                key={kind.subjectType}
                type={kind.subjectType}
                label={kind.subjectType}
                value={form.subjectId}
                onChange={(id) => setForm({ ...form, subjectId: id })}
              />
            )}
            <input
              required
              className="input"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Title, e.g. 2026 course quality review"
            />
            <textarea
              className="input"
              rows={2}
              value={form.scope}
              onChange={(e) => setForm({ ...form, scope: e.target.value })}
              placeholder="What should the reviewer look at?"
            />
            <label className="text-xs text-ink/60">
              Due date
              <input
                type="date"
                className="input mt-1 w-full"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              />
            </label>
            <button disabled={busy || !form.subjectId} className="btn-primary">
              Request review
            </button>
          </form>
        </PortalSection>
      </div>

      <PortalSection title="Evidence repository">
        <input
          className="input w-full"
          value={evQ}
          onChange={(e) => setEvQ(e.target.value)}
          placeholder="Search evidence by title, description or what was reviewed"
          aria-label="Search evidence"
        />
        {evHits.length > 0 && (
          <ul className="mt-2 divide-y divide-line text-sm">
            {evHits.map((h) => (
              <li key={h.id} className="py-2">
                <a className="underline" href={h.url} target="_blank" rel="noreferrer">
                  {h.title}
                </a>{" "}
                <button className="text-xs underline" onClick={() => open(h.review.id)}>
                  {h.review.title}
                </button>
                <span className="block text-xs text-ink/55">
                  {h.review.subjectLabel} · added by {h.addedByName}
                </span>
              </li>
            ))}
          </ul>
        )}
        {evQ.trim().length >= 2 && evHits.length === 0 && (
          <p className="mt-2 text-sm text-ink/60">No evidence matches.</p>
        )}
      </PortalSection>

      {detail && (
        <PortalSection
          title={detail.title}
          action={
            <button className="text-sm underline" onClick={() => setDetail(null)}>
              Close
            </button>
          }
        >
          <p className="text-sm text-ink/70">
            {detail.subjectLabel} · requested by {detail.requestedByName} · reviewer{" "}
            {detail.assigneeName ?? "not named"} ·{" "}
            <Badge tone={tone(detail.status)}>{detail.status.replace("_", " ")}</Badge>
          </p>
          {detail.scope && <p className="mt-2 text-sm">{detail.scope}</p>}
          {detail.decisionNote && (
            <p className="mt-2 text-sm">
              <strong>Decision:</strong> {detail.decisionNote}
            </p>
          )}

          {detail.canAssign && (
            <div className="mt-4 flex gap-2">
              <select
                className="input"
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                aria-label="Reviewer"
              >
                <option value="">Name the reviewer…</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role.replace(/_/g, " ").toLowerCase()})
                  </option>
                ))}
              </select>
              <button
                disabled={busy || !assignee}
                className="btn-secondary"
                onClick={() =>
                  run(
                    () => post(`/${detail.id}/assign`, { assigneeId: assignee }, "PATCH"),
                    detail.id,
                  )
                }
              >
                Assign
              </button>
            </div>
          )}

          {detail.allowedActions.length > 0 && (
            <div className="mt-4 grid gap-2">
              <textarea
                aria-label="Note"
                className="input"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note for the record (needed to approve, reject, ask for changes, withdraw or reopen)"
              />
              <div className="flex flex-wrap gap-2">
                {detail.allowedActions.map((a) => (
                  <button
                    key={a}
                    disabled={busy}
                    className={a === "approve" ? "btn-primary" : "btn-secondary"}
                    onClick={() =>
                      run(() => post(`/${detail.id}/action`, { action: a, note }), detail.id)
                    }
                  >
                    {LABEL[a] ?? a}
                  </button>
                ))}
              </div>
              {detail.openActions > 0 && (
                <p className="text-xs text-ink/55">
                  {detail.openActions} corrective action(s) must be verified or closed before this
                  can be approved.
                </p>
              )}
            </div>
          )}

          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">Evidence</h3>
              <ul className="mt-2 text-sm">
                {detail.evidence.map((e) => (
                  <li key={e.id}>
                    <a className="underline" href={e.url} target="_blank" rel="noreferrer">
                      {e.title}
                    </a>{" "}
                    <span className="text-xs text-ink/50">{e.addedByName}</span>
                  </li>
                ))}
                {detail.evidence.length === 0 && <li className="text-ink/60">None yet.</li>}
              </ul>
              <form
                className="mt-2 grid gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await post(`/${detail.id}/evidence`, ev);
                    setEv({ title: "", url: "" });
                  }, detail.id);
                }}
              >
                <input
                  required
                  className="input"
                  value={ev.title}
                  onChange={(e) => setEv({ ...ev, title: e.target.value })}
                  placeholder="Evidence title"
                />
                <input
                  required
                  className="input"
                  value={ev.url}
                  onChange={(e) => setEv({ ...ev, url: e.target.value })}
                  placeholder="https://… or /uploads/…"
                />
                <button disabled={busy} className="btn-secondary">
                  Attach evidence
                </button>
              </form>
            </div>
            <div>
              <h3 className="text-sm font-semibold">Corrective actions</h3>
              <ul className="mt-2 text-sm">
                {detail.actions.map((a) => (
                  <li key={a.id}>
                    {a.description}{" "}
                    <Badge tone={a.status === "closed" || a.status === "verified" ? "ok" : "warn"}>
                      {a.status.replace("_", " ")}
                    </Badge>{" "}
                    <span className="text-xs text-ink/50">{a.assignedToName}</span>
                    <QualityEvidencePanel targetType="corrective_action" targetId={a.id} />
                  </li>
                ))}
                {detail.actions.length === 0 && <li className="text-ink/60">None raised.</li>}
              </ul>
              <form
                className="mt-2 grid gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await post(`/${detail.id}/corrective-actions`, {
                      description: act.description,
                      assignedToId: act.assignedToId,
                      dueDate: act.dueDate || null,
                    });
                    setAct({ description: "", assignedToId: "", dueDate: "" });
                  }, detail.id);
                }}
              >
                <input
                  required
                  className="input"
                  value={act.description}
                  onChange={(e) => setAct({ ...act, description: e.target.value })}
                  placeholder="What has to be done?"
                />
                <select
                  required
                  className="input"
                  value={act.assignedToId}
                  onChange={(e) => setAct({ ...act, assignedToId: e.target.value })}
                  aria-label="Owner"
                >
                  <option value="">Owner…</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  className="input"
                  value={act.dueDate}
                  onChange={(e) => setAct({ ...act, dueDate: e.target.value })}
                  aria-label="Due date"
                />
                <button disabled={busy} className="btn-secondary">
                  Raise action
                </button>
              </form>
            </div>
          </div>

          <h3 className="mt-6 text-sm font-semibold">History</h3>
          <ol className="mt-2 text-sm">
            {detail.events.map((e) => (
              <li key={e.id} className="border-l-2 border-line pl-3 pb-2">
                <span className="text-xs text-ink/50">
                  {new Date(e.createdAt).toLocaleString()} · {e.actorName}
                </span>
                <br />
                {e.action.replace("_", " ")}
                {e.toStatus ? ` → ${e.toStatus.replace("_", " ")}` : ""}
                {e.note ? ` — ${e.note}` : ""}
              </li>
            ))}
          </ol>
        </PortalSection>
      )}
    </PortalShell>
  );
}
