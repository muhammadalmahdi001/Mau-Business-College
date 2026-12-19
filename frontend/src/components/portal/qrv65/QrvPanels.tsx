// A65 QRV — Quality review cases. Real routes (under /quality-reviews): GET /kinds, GET /people, GET /subjects, GET /dashboard, GET / (list), GET /:id, POST / (open a review),
// PATCH /:id/assign, POST /:id/action, POST /:id/evidence, POST /:id/corrective-actions, PATCH /corrective-actions/:actionId, GET /history/:subjectType/:subjectId, GET /evidence, GET /export.csv.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { Choose1, nice } from "../ui61";
import { Section } from "../ui62";
import { Q5 } from "./qrvRoutes";

const rowsOf = (d: unknown, ...k: string[]): Rec[] =>
  Array.isArray(d) ? (d as Rec[]) : asArr<Rec>(d, ...k);
const Status = ({ act }: { act: { msg: string; err: string } }) => (
  <>
    {act.msg && (
      <p role="status" className="text-sm text-green-800">
        {act.msg}
      </p>
    )}
    {act.err && (
      <p role="alert" className="text-sm text-red-700">
        {act.err}
      </p>
    )}
  </>
);
const ACTION_LABEL: Record<string, string> = {
  start: "Start the review",
  request_changes: "Ask for changes",
  resubmit: "Send it back for review",
  approve: "Approve",
  reject: "Reject",
  withdraw: "Withdraw",
  reopen: "Reopen",
};
const NEEDS_NOTE = ["request_changes", "reject", "reopen", "withdraw"];
const ACTION_STATE = [
  { id: "open", label: "Open" },
  { id: "in_progress", label: "In progress" },
  { id: "verified", label: "Verified" },
  { id: "closed", label: "Closed" },
];

function usePeople() {
  const q = useGet<unknown>(Q5.getPeople);
  return rowsOf(q.data, "items", "people").map((p) => ({
    id: str(p.id),
    label: `${str(p.name)} (${nice(str(p.role))})`,
  }));
}

function CaseView({ id, onBack }: { id: string; onBack: () => void }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(Q5.getRootById(id), [id, n]);
  const act = useAction(() => setN((x) => x + 1));
  const people = usePeople();
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState("");
  const [ev, setEv] = useState({ title: "", url: "", description: "" });
  const [ca, setCa] = useState({ description: "", to: "", due: "" });
  const d = rec(q.data);
  const allowed = asArr<string>(d.allowedActions);
  const events = rowsOf(d.events),
    evidence = rowsOf(d.evidence),
    actions = rowsOf(d.actions);
  const urlBad = ev.url.trim() !== "" && !/^https?:\/\/\S+\.\S+/.test(ev.url.trim());
  const evBad =
    ev.title.trim().length < 2
      ? "Give the evidence a title."
      : !ev.url.trim()
        ? "Add a link to it."
        : urlBad
          ? "The link must start with http:// or https://."
          : "";
  const caBad =
    ca.description.trim().length < 5
      ? "Describe the action (5+ letters)."
      : !ca.to
        ? "Choose who owns it."
        : "";
  return (
    <div className="space-y-4">
      <Go quiet onClick={onBack}>
        ← Back to the list
      </Go>
      <Status act={act} />
      <Loaded q={q}>
        {() => (
          <>
            <header className="space-y-1">
              <h2 className="text-lg font-semibold">{str(d.title)}</h2>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <StatusPill status={str(d.status)} />
                <span>{str(d.kindLabel ?? d.kind)}</span>
                <span className="text-ink/60">
                  Reviewer: {str(d.assigneeName) || "not assigned"}
                </span>
                {str(d.dueDate) && (
                  <span className="text-ink/60">Due {dayOnly(str(d.dueDate))}</span>
                )}
              </div>
              {str(d.scope) && <p className="text-sm text-ink/80">{str(d.scope)}</p>}
            </header>
            <Section title="What you can do now">
              {allowed.length === 0 ? (
                <Empty>No action is open to you on this review.</Empty>
              ) : (
                <div className="space-y-2">
                  <Field
                    label="Note (needed to ask for changes, reject, withdraw or reopen)"
                    value={note}
                    onChange={setNote}
                    max={4000}
                    area
                  />
                  <div className="flex flex-wrap gap-2">
                    {allowed.map((a) => {
                      const needs = NEEDS_NOTE.includes(a) && note.trim().length < 5;
                      const dangerous = a === "reject" || a === "withdraw";
                      const go = async () => {
                        if (
                          await act.run(
                            Q5.postAction(id),
                            "POST",
                            { action: a, note: note.trim() || undefined },
                            `${ACTION_LABEL[a] ?? nice(a)}: done.`,
                          )
                        )
                          setNote("");
                      };
                      return dangerous ? (
                        <TwoStep
                          key={a}
                          label={ACTION_LABEL[a]}
                          sure={`Yes, ${ACTION_LABEL[a].toLowerCase()}`}
                          danger
                          disabled={needs}
                          onYes={go}
                        />
                      ) : (
                        <Go key={a} busy={act.busy} disabled={needs} onClick={go}>
                          {ACTION_LABEL[a] ?? nice(a)}
                        </Go>
                      );
                    })}
                  </div>
                  {allowed.some((a) => NEEDS_NOTE.includes(a)) && note.trim().length < 5 && (
                    <p className="text-xs text-ink/60">
                      Some buttons are off until you write a note of at least 5 letters.
                    </p>
                  )}
                </div>
              )}
            </Section>
            <Section title="Who reviews it">
              <Select
                label="Reviewer"
                value={assignee}
                onChange={setAssignee}
                options={people}
                none="Choose a person…"
              />
              <Go
                busy={act.busy}
                disabled={!assignee}
                onClick={async () => {
                  if (
                    await act.run(
                      Q5.patchAssign(id),
                      "PATCH",
                      { assigneeId: assignee },
                      "Reviewer assigned.",
                    )
                  )
                    setAssignee("");
                }}
              >
                Assign the reviewer
              </Go>
              {!assignee && (
                <p className="text-xs text-ink/60">Assigning is off until you choose a person.</p>
              )}
            </Section>
            <Section title={`Corrective actions (${actions.length})`}>
              {actions.length === 0 ? (
                <Empty>No corrective action yet.</Empty>
              ) : (
                <ul className="space-y-2">
                  {actions.map((a) => (
                    <li key={str(a.id)} className="rounded border border-line bg-white p-3 text-sm">
                      <div>{str(a.description)}</div>
                      <div className="text-xs text-ink/60">
                        {str(a.assignedToName)}
                        {str(a.dueDate) && ` · due ${dayOnly(str(a.dueDate))}`}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <StatusPill status={str(a.status)} />
                        {ACTION_STATE.filter((s) => s.id !== str(a.status)).map((s) => (
                          <Go
                            key={s.id}
                            quiet
                            busy={act.busy}
                            onClick={() =>
                              void act.run(
                                Q5.patchCorrectiveActions(str(a.id)),
                                "PATCH",
                                { status: s.id },
                                `Marked ${s.label.toLowerCase()}.`,
                              )
                            }
                          >
                            Mark {s.label.toLowerCase()}
                          </Go>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <FormCard
                title="Add a corrective action"
                submit="Add action"
                busy={act.busy}
                disabled={!!caBad}
                onSubmit={async () => {
                  if (
                    await act.run(
                      Q5.postCorrectiveActions(id),
                      "POST",
                      {
                        description: ca.description.trim(),
                        assignedToId: ca.to,
                        dueDate: ca.due || null,
                      },
                      "Action added.",
                    )
                  )
                    setCa({ description: "", to: "", due: "" });
                }}
              >
                {caBad && <p className="text-xs text-ink/60">Adding is off because: {caBad}</p>}
                <Field
                  label="What must be done"
                  value={ca.description}
                  onChange={(v) => setCa({ ...ca, description: v })}
                  area
                />
                <Select
                  label="Owner"
                  value={ca.to}
                  onChange={(v) => setCa({ ...ca, to: v })}
                  options={people}
                  none="Choose a person…"
                />
                <Field
                  label="Due"
                  type="date"
                  value={ca.due}
                  onChange={(v) => setCa({ ...ca, due: v })}
                />
              </FormCard>
            </Section>
            <Section title={`Evidence (${evidence.length})`}>
              {evidence.length === 0 ? (
                <Empty>No evidence attached.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {evidence.map((e) => (
                    <li key={str(e.id)} className="rounded border border-line bg-white p-2">
                      <a
                        className="font-medium text-brand underline"
                        href={str(e.url)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {str(e.title)}
                      </a>{" "}
                      <span className="text-xs text-ink/60">
                        added by {str(e.addedByName)} · {stamp(str(e.createdAt))}
                      </span>
                      <div className="text-xs">{str(e.description)}</div>
                    </li>
                  ))}
                </ul>
              )}
              <FormCard
                title="Attach evidence"
                submit="Attach"
                busy={act.busy}
                disabled={!!evBad}
                onSubmit={async () => {
                  if (
                    await act.run(
                      Q5.postEvidence(id),
                      "POST",
                      {
                        title: ev.title.trim(),
                        url: ev.url.trim(),
                        description: ev.description.trim() || undefined,
                      },
                      "Evidence attached.",
                    )
                  )
                    setEv({ title: "", url: "", description: "" });
                }}
              >
                {evBad && <p className="text-xs text-ink/60">Attaching is off because: {evBad}</p>}
                <Field
                  label="Title"
                  value={ev.title}
                  onChange={(v) => setEv({ ...ev, title: v })}
                  max={200}
                />
                <Field label="Link" value={ev.url} onChange={(v) => setEv({ ...ev, url: v })} />
                <Field
                  label="Note (optional)"
                  value={ev.description}
                  onChange={(v) => setEv({ ...ev, description: v })}
                />
              </FormCard>
            </Section>
            <Section title="What happened">
              {events.length === 0 ? (
                <Empty>No events.</Empty>
              ) : (
                <ol className="space-y-1 text-xs">
                  {events.map((e) => (
                    <li key={str(e.id)} className="rounded border border-line bg-white p-2">
                      {stamp(str(e.createdAt))} · {str(e.actorName)} ·{" "}
                      {nice(str(e.action ?? e.type))}
                      {str(e.note) && ` — ${str(e.note)}`}
                    </li>
                  ))}
                </ol>
              )}
            </Section>
            {str(d.subjectType) && str(d.subjectId) && (
              <HistoryOf type={str(d.subjectType)} id={str(d.subjectId)} />
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

function HistoryOf({ type, id }: { type: string; id: string }) {
  const q = useGet<unknown>(Q5.getHistory(type, id));
  const rows = rowsOf(q.data);
  return (
    <Section title="Earlier decisions on the same item">
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No earlier decision.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                  <StatusPill status={str(r.status)} /> {str(r.kindLabel)} · {str(r.title)}{" "}
                  <span className="text-xs text-ink/60">
                    {str(r.decidedByName)} · {dayOnly(str(r.decidedAt))}
                  </span>
                  {str(r.decisionNote) && <div className="text-xs">{str(r.decisionNote)}</div>}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </Section>
  );
}

export function ReviewListPanel() {
  const [open, setOpen] = useState("");
  const [view, setView] = useState("open");
  const [kind, setKind] = useState("");
  const kinds = useGet<unknown>(Q5.getKinds);
  const dash = useGet<unknown>(Q5.getDashboard);
  const qs = `${view === "mine" ? "mine=1" : view === "overdue" ? "overdue=1" : view === "open" ? "open=1" : ""}${kind ? `${view !== "all" ? "&" : ""}kind=${encodeURIComponent(kind)}` : ""}`;
  const q = useGet<unknown>(`${Q5.getRoot}?${qs}`, [qs]);
  const rows = rowsOf(q.data, "items", "reviews");
  const byStatus = rec(rec(dash.data).byStatus);
  if (open) return <CaseView id={open} onBack={() => setOpen("")} />;
  return (
    <div className="space-y-4">
      <Tally items={Object.entries(byStatus).map(([k, v]) => ({ k: nice(k), v: num(v) }))} />
      <div className="flex flex-wrap items-end gap-3">
        <Segmented
          name="qrv-view"
          value={view}
          onChange={setView}
          options={[
            { id: "open", label: "Open" },
            { id: "mine", label: "Assigned to me" },
            { id: "overdue", label: "Overdue" },
            { id: "all", label: "All" },
          ]}
        />
        <Choose1
          label="Kind"
          value={kind}
          onChange={setKind}
          options={rowsOf(rec(kinds.data).kinds).map((k) => ({
            id: str(k.key),
            label: str(k.label),
          }))}
          none="Every kind"
        />
        <Go
          quiet
          onClick={() =>
            void downloadFrom(
              `${Q5.getExportCsv}?part=reviews${kind ? `&kind=${encodeURIComponent(kind)}` : ""}`,
              "quality-reviews",
            )
          }
        >
          Download as spreadsheet
        </Go>
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No review in this view.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={str(r.id)}>
                  <button
                    type="button"
                    className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-3 text-left text-sm"
                    onClick={() => setOpen(str(r.id))}
                  >
                    <span>
                      <span className="font-medium">{str(r.title)}</span>
                      <span className="block text-xs text-ink/60">
                        {str(r.kindLabel ?? r.kind)} · {str(r.assigneeName) || "no reviewer"}
                        {str(r.dueDate) && ` · due ${dayOnly(str(r.dueDate))}`}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {!!r.overdue && <StatusPill status="Overdue" />}
                      <StatusPill status={str(r.status)} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

export function NewReviewPanel({ onOpen }: { onOpen?: (id: string) => void }) {
  const kinds = useGet<unknown>(Q5.getKinds);
  const people = usePeople();
  const act = useAction();
  const [kind, setKind] = useState("");
  const [term, setTerm] = useState("");
  const [subject, setSubject] = useState("");
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const [due, setDue] = useState("");
  const [who, setWho] = useState("");
  const kd = rowsOf(rec(kinds.data).kinds).find((k) => str(k.key) === kind);
  const type = str(kd?.subjectType);
  const subs = useGet<unknown>(
    type && term.trim().length >= 2
      ? `${Q5.getSubjects}?type=${encodeURIComponent(type)}&q=${encodeURIComponent(term.trim())}`
      : null,
    [type, term],
  );
  const found = rowsOf(subs.data, "items");
  const problem = !kind
    ? "Choose the kind of review."
    : !subject
      ? "Search for and choose the item under review."
      : title.trim().length < 3
        ? "Give the review a title (3+ letters)."
        : "";
  return (
    <FormCard
      title="Open a quality review"
      submit="Open the review"
      busy={act.busy}
      disabled={!!problem}
      onSubmit={async () => {
        const r = await act.run(
          Q5.postRoot,
          "POST",
          {
            kind,
            subjectId: subject,
            title: title.trim(),
            scope: scope.trim() || undefined,
            dueDate: due || null,
            assigneeId: who || null,
          },
          "Review opened.",
        );
        if (r) {
          setTitle("");
          setScope("");
          setSubject("");
          setTerm("");
          if (onOpen && typeof r === "object") onOpen(str(rec(r).id));
        }
      }}
    >
      <Status act={act} />
      {problem && <p className="text-xs text-ink/60">Opening is off because: {problem}</p>}
      <Loaded q={kinds}>
        {() => (
          <Select
            label="Kind of review"
            value={kind}
            onChange={(v) => {
              setKind(v);
              setSubject("");
              setTerm("");
            }}
            options={rowsOf(rec(kinds.data).kinds).map((k) => ({
              id: str(k.key),
              label: str(k.label),
            }))}
            none="Choose…"
          />
        )}
      </Loaded>
      {kd && <p className="text-xs text-ink/70">{str(kd.description)}</p>}
      {kind && (
        <Field
          label={`Search for the ${type}`}
          value={term}
          onChange={(v) => {
            setTerm(v);
            setSubject("");
          }}
          hint="Type at least two letters."
        />
      )}
      {kind && term.trim().length >= 2 && (
        <Loaded q={subs}>
          {() =>
            found.length === 0 ? (
              <p className="text-sm text-ink/60">Nothing matches.</p>
            ) : (
              <ul className="space-y-1">
                {found.map((s) => (
                  <li key={str(s.id)}>
                    <button
                      type="button"
                      aria-pressed={subject === str(s.id)}
                      className={`min-h-[44px] w-full rounded border px-3 text-left text-sm ${subject === str(s.id) ? "border-forest bg-cream" : "border-line bg-white"}`}
                      onClick={() => setSubject(str(s.id))}
                    >
                      {str(s.label)}
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
      <Field label="Title" value={title} onChange={setTitle} max={200} />
      <Field
        label="What the review should look at"
        value={scope}
        onChange={setScope}
        area
        max={2000}
      />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Due" type="date" value={due} onChange={setDue} />
        <Select
          label="Reviewer (optional)"
          value={who}
          onChange={setWho}
          options={people}
          none="Assign later"
        />
      </div>
    </FormCard>
  );
}

export function EvidenceSearchPanel() {
  const [term, setTerm] = useState("");
  const q = useGet<unknown>(
    term.trim().length >= 2 ? `${Q5.getEvidence}?q=${encodeURIComponent(term.trim())}` : null,
    [term],
  );
  const rows = rowsOf(q.data, "items", "evidence");
  return (
    <div className="space-y-3">
      <Banner>Search every piece of evidence attached to any review.</Banner>
      <Field label="Search" value={term} onChange={setTerm} hint="Type at least two letters." />
      {term.trim().length >= 2 && (
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Empty>No evidence matches.</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {rows.map((e) => (
                  <li key={str(e.id)} className="rounded border border-line bg-white p-2">
                    <a
                      className="font-medium text-brand underline"
                      href={str(e.url)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {str(e.title)}
                    </a>
                    <span className="block text-xs text-ink/60">
                      {str(e.reviewTitle ?? e.kind)}
                    </span>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      )}
    </div>
  );
}
