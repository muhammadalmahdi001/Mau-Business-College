// A57 — the trainer's portfolio desk: how complete each learner's portfolio is for a course, the review queue (approve, ask for changes, record how the evidence was checked),
// a learner's visible items with trainer or assessor feedback, portfolio section templates for a course, archived portfolios, and who has been opening portfolios.
// Real routes: GET /portfolio-review/pending, POST /portfolio-review/items/:id/review|verify; under /registry-port41: GET /completion/:courseId/class, GET /learners/:id/items,
// GET|POST /items/:id/feedback/trainer|assessor, GET /feedback/trainer/verdicts|assessor/verdicts, GET|POST /templates (+ /templates/course/:id), GET|POST /archives, POST /archives/:id/restore, POST /archives/auto,
// GET /access, GET /access/summary. Courses come from GET /trainer-self/course-options.
// Replaces generated forms for PORT010–PORT020 on the trainer side.
import { useEffect, useMemo, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { EmptyState } from "../../components/portal/StateViews";
import RelatedTools from "../../components/portal/RelatedTools";
import { Loaded, Notice, TabPanel, Tabs, useAction, useGet } from "../../components/portal/ui51";
import {
  BarList,
  Card,
  CourseSelect,
  Field,
  Figure,
  FigureRow,
  Meter,
  SearchBox,
  StatusPill,
  SubHead,
  TwoStep,
  dayOnly,
  plural,
  stamp,
  useCall,
  useFilter,
  useTrainerCourseOptions,
} from "../../components/portal/ui56";
import { Pick, type Opt } from "../../components/portal/ui52";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Fold,
  Hint,
  NumberField,
  PageHeader,
  Segmented,
  ToneBadge,
  asArr,
  clip,
  first,
  label,
  num,
  rec,
  saveCsv,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import { openPortfolioFile, useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-port41";
type Row = { studentId: string; name: string; overallPct: number; missing: number };
type Class = { learners: number; complete: number; completePct: number; rows: Row[] };
type Pending = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  linkUrl: string | null;
  submittedAt: string | null;
  student: { id: string; user: { name: string } };
  files: { assetId: string; name: string }[];
  verification: string;
};
type Item = { id: string; title: string; category: string; reviewStatus: string; level?: string };
type Section = { title: string; minItems: string; description: string };

const TABS = [
  { id: "class", label: "Class completion" },
  { id: "queue", label: "Review queue" },
  { id: "learner", label: "Learner portfolio" },
  { id: "templates", label: "Templates" },
  { id: "archive", label: "Archives" },
  { id: "access", label: "Who opened portfolios" },
];
const METHODS: Opt[] = [
  { id: "document_check", label: "Checked the document" },
  { id: "observed_work", label: "Saw the work done" },
  { id: "employer_confirmation", label: "Employer confirmed" },
  { id: "other", label: "Other" },
];
const OUTCOMES: Opt[] = [
  { id: "verified", label: "Verified" },
  { id: "unverifiable", label: "Could not verify" },
  { id: "rejected", label: "Rejected" },
];
const tone = (p: number) => (p >= 100 ? "ok" : p >= 60 ? "warn" : "danger");

/* ---------- class completion ---------- */
function ClassTab({ courseId, onOpen }: { courseId: string; onOpen: (r: Row) => void }) {
  const q = useGet<Class>(`${B}/completion/${courseId}/class`);
  const rows = q.data?.rows ?? [];
  const f = useFilter(rows, (r) => r.name);
  const [only, setOnly] = useState<"all" | "behind" | "done">("all");
  const shown = f.shown.filter((r) =>
    only === "behind" ? r.overallPct < 60 : only === "done" ? r.overallPct >= 100 : true,
  );
  const bands = [
    { label: "Complete", value: rows.filter((r) => r.overallPct >= 100).length },
    { label: "60–99%", value: rows.filter((r) => r.overallPct >= 60 && r.overallPct < 100).length },
    { label: "1–59%", value: rows.filter((r) => r.overallPct > 0 && r.overallPct < 60).length },
    { label: "Not started", value: rows.filter((r) => r.overallPct <= 0).length },
  ];
  return (
    <Loaded q={q}>
      {(c) => (
        <div className="space-y-4">
          <FigureRow>
            <Figure label="Learners" value={c.learners} />
            <Figure
              label="Portfolios complete"
              value={c.complete}
              tone="ok"
              hint={`${c.completePct}% of the class`}
            />
            <Figure
              label="Behind (under 60%)"
              value={rows.filter((r) => r.overallPct < 60).length}
              tone={rows.some((r) => r.overallPct < 60) ? "warn" : "ok"}
            />
            <Figure
              label="Average"
              value={`${rows.length ? Math.round(rows.reduce((s, r) => s + r.overallPct, 0) / rows.length) : 0}%`}
            />
          </FigureRow>
          <Cols>
            <Card title="Where the class is">
              <BarList items={bands} total={Math.max(1, rows.length)} />
            </Card>
            <Card title="Nudge">
              <p className="text-sm text-ink/70">
                Learners who are furthest behind come first in the list. Open a learner to see their
                items and leave feedback.
              </p>
              <button
                type="button"
                className="btn-secondary mt-2"
                onClick={() =>
                  saveCsv(
                    "portfolio-completion.csv",
                    ["Learner", "Complete %", "Sections missing"],
                    rows.map((r) => [r.name, r.overallPct, r.missing]),
                  )
                }
              >
                Download as CSV
              </button>
            </Card>
          </Cols>
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox
              value={f.query}
              onChange={f.setQuery}
              label="Find a learner"
              placeholder="Find a learner"
            />
            <Segmented
              name="Show"
              value={only}
              onChange={setOnly}
              options={[
                { id: "all", label: "All", count: rows.length },
                { id: "behind", label: "Behind" },
                { id: "done", label: "Complete" },
              ]}
            />
          </div>
          <DataTable
            caption="Portfolio completion by learner"
            rows={shown}
            rowKey={(r) => r.studentId}
            initialSort={{ key: "p", dir: 1 }}
            columns={[
              {
                key: "n",
                head: "Learner",
                cell: (r) => (
                  <button type="button" className="text-navy underline" onClick={() => onOpen(r)}>
                    {r.name}
                  </button>
                ),
                sort: (r) => r.name,
              },
              {
                key: "p",
                head: "Complete",
                cell: (r) => (
                  <div className="flex min-w-[8rem] items-center gap-2">
                    <Meter
                      value={r.overallPct}
                      label={`${r.name} ${r.overallPct}%`}
                      tone={tone(r.overallPct)}
                    />
                    <span className="w-10 text-right tabular-nums">{r.overallPct}%</span>
                  </div>
                ),
                sort: (r) => r.overallPct,
              },
              {
                key: "m",
                head: "Sections missing",
                cell: (r) =>
                  r.missing ? (
                    <ToneBadge text={`${r.missing} missing`} tone="warn" />
                  ) : (
                    <ToneBadge text="none" tone="ok" />
                  ),
                sort: (r) => r.missing,
                align: "right",
              },
            ]}
            empty="No learners match."
          />
        </div>
      )}
    </Loaded>
  );
}

/* ---------- review queue ---------- */
function QueueItem({ it, onDone }: { it: Pending; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState("verified");
  const [method, setMethod] = useState("document_check");
  const review = useAction(onDone);
  const verify = useAction(onDone);
  const open = useCall();
  return (
    <li className="border border-line bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{it.title}</p>
          <p className="text-xs text-ink/60">
            {it.student.user.name} · {label(it.category)} · submitted {stamp(it.submittedAt)}
          </p>
        </div>
        <StatusPill status={it.verification || "unverified"} />
      </div>
      {it.description && (
        <p className="mt-2 whitespace-pre-wrap text-sm text-ink/80">{it.description}</p>
      )}
      <div className="mt-2 flex flex-wrap gap-3 text-sm">
        {it.linkUrl && /^https?:/.test(it.linkUrl) && (
          <a
            className="text-navy underline"
            href={it.linkUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open the link
          </a>
        )}
        {it.files.map((f) => (
          <button
            key={f.assetId}
            type="button"
            className="text-navy underline"
            disabled={open.busy}
            onClick={() =>
              open
                .call("/portfolio-review/files/" + f.assetId + "/url")
                .then(() => openPortfolioFile(f.assetId))
            }
          >
            {f.name}
          </button>
        ))}
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="space-y-2">
          <Field
            label="Note to the learner"
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={1000}
            hint="Required if you ask for changes."
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary disabled:opacity-50"
              disabled={review.busy}
              onClick={() =>
                review.run(
                  `/portfolio-review/items/${it.id}/review`,
                  "POST",
                  { decision: "approved", note: note.trim() || undefined },
                  "Approved.",
                )
              }
            >
              Approve
            </button>
            <button
              type="button"
              className="btn-secondary disabled:opacity-50"
              disabled={review.busy || note.trim().length < 5}
              onClick={() =>
                review.run(
                  `/portfolio-review/items/${it.id}/review`,
                  "POST",
                  { decision: "changes_requested", note: note.trim() },
                  "Changes requested.",
                )
              }
            >
              Ask for changes
            </button>
          </div>
          <Notice msg={review.msg} err={review.err} />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">How did you check this evidence?</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Pick label="Result" value={outcome} onChange={setOutcome} options={OUTCOMES} />
            <Pick label="Method" value={method} onChange={setMethod} options={METHODS} />
          </div>
          <button
            type="button"
            className="btn-secondary disabled:opacity-50"
            disabled={verify.busy}
            onClick={() =>
              verify.run(
                `/portfolio-review/items/${it.id}/verify`,
                "POST",
                { outcome, method, note: note.trim() || undefined },
                "Check recorded.",
              )
            }
          >
            Record the check
          </button>
          <Notice msg={verify.msg} err={verify.err} />
        </div>
      </div>
    </li>
  );
}

function QueueTab() {
  const q = useGet<Pending[]>("/portfolio-review/pending");
  const f = useFilter(q.data ?? [], (r) => `${r.title} ${r.student.user.name} ${r.category}`);
  return (
    <div className="space-y-3">
      <SearchBox
        value={f.query}
        onChange={f.setQuery}
        label="Search the queue"
        placeholder="Search by learner or title"
      />
      <Loaded q={q}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>The review queue is empty. Nothing is waiting for you.</Empty>
          ) : (
            <>
              <Banner tone="warn" title={`${plural(rows.length, "item")} waiting for review`} />
              <ul className="space-y-3">
                {f.shown.map((it) => (
                  <QueueItem key={it.id} it={it} onDone={q.reload} />
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- learner portfolio and feedback ---------- */
function FeedbackThread({ item, kind }: { item: Item; kind: "trainer" | "assessor" }) {
  const list = useGet<Rec[]>(`${B}/items/${item.id}/feedback/${kind}`);
  const verdicts = useGet<unknown>(`${B}/feedback/${kind}/verdicts`);
  const [body, setBody] = useState("");
  const [verdict, setVerdict] = useState("");
  const act = useAction(() => {
    setBody("");
    setVerdict("");
    list.reload();
  });
  const opts: Opt[] = asArr<string | Rec>(verdicts.data).map((v) =>
    typeof v === "string"
      ? { id: v, label: label(v) }
      : { id: first(v.key, v.id, v.value), label: first(v.label, label(first(v.key))) },
  );
  return (
    <div className="space-y-3">
      <Loaded q={list}>
        {(rows) =>
          rows.length === 0 ? (
            <Hint>No {kind} feedback on this item yet.</Hint>
          ) : (
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li key={str(r.id, String(i))} className="border border-line bg-paper p-2 text-sm">
                  <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink/60">
                    <span>
                      {first(r.authorName, r.author, label(kind))} · {stamp(first(r.createdAt))}
                    </span>
                    {first(r.verdict) && <ToneBadge text={first(r.verdict)} />}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{first(r.body)}</p>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(
            `${B}/items/${item.id}/feedback/${kind}`,
            "POST",
            { body: body.trim(), verdict: verdict || undefined },
            "Feedback sent to the learner.",
          );
        }}
      >
        <Field
          label={kind === "trainer" ? "Your feedback" : "Assessor feedback"}
          value={body}
          onChange={setBody}
          area
          rows={3}
          max={2000}
          required
          hint="Say what is good, then what to improve."
        />
        {opts.length > 0 && (
          <div className="max-w-xs">
            <Pick
              label="Verdict"
              value={verdict}
              onChange={setVerdict}
              options={opts}
              none="No verdict"
            />
          </div>
        )}
        <button
          className="btn-primary disabled:opacity-50"
          disabled={act.busy || body.trim().length < 5}
        >
          Send feedback
        </button>
        <Notice msg={act.msg} err={act.err} />
      </form>
    </div>
  );
}

function LearnerTab({
  rows,
  picked,
  onPick,
}: {
  rows: Row[];
  picked: Row | null;
  onPick: (r: Row | null) => void;
}) {
  const items = useGet<Item[]>(picked ? `${B}/learners/${picked.studentId}/items` : null);
  const [itemId, setItemId] = useState("");
  const [kind, setKind] = useState<"trainer" | "assessor">("trainer");
  useEffect(() => setItemId(""), [picked?.studentId]);
  const list = items.data ?? [];
  const item = list.find((i) => i.id === itemId) ?? null;
  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <Pick
          label="Learner"
          value={picked?.studentId ?? ""}
          onChange={(v) => onPick(rows.find((r) => r.studentId === v) ?? null)}
          options={rows.map((r) => ({ id: r.studentId, label: `${r.name} (${r.overallPct}%)` }))}
          none="Choose a learner…"
        />
      </div>
      {!picked ? (
        <Empty>Choose a learner to see the portfolio items they have made visible to you.</Empty>
      ) : (
        <Loaded q={items}>
          {() =>
            list.length === 0 ? (
              <Empty>{picked.name} has not shared any items with reviewers yet.</Empty>
            ) : (
              <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
                <Card title={`${plural(list.length, "item")} you can see`}>
                  <ul className="space-y-1">
                    {list.map((i) => (
                      <li key={i.id}>
                        <button
                          type="button"
                          onClick={() => setItemId(i.id)}
                          className={`w-full border p-2 text-left text-sm ${i.id === itemId ? "border-navy bg-navy/5" : "border-line hover:border-navy"}`}
                        >
                          <span className="block font-medium">{clip(i.title, 48)}</span>
                          <span className="flex items-center gap-2 text-xs text-ink/60">
                            {label(i.category)} <StatusPill status={i.reviewStatus} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </Card>
                <Card title={item ? item.title : "Choose an item"}>
                  {!item ? (
                    <Hint>Pick an item on the left to read and write feedback.</Hint>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink/60">
                        <span>Visible to: {label(item.level ?? "reviewers")}</span>
                        <StatusPill status={item.reviewStatus} />
                      </div>
                      <Segmented
                        name="Feedback type"
                        value={kind}
                        onChange={setKind}
                        options={[
                          { id: "trainer", label: "Trainer feedback" },
                          { id: "assessor", label: "Assessor feedback" },
                        ]}
                      />
                      <FeedbackThread key={`${item.id}-${kind}`} item={item} kind={kind} />
                    </div>
                  )}
                </Card>
              </div>
            )
          }
        </Loaded>
      )}
    </div>
  );
}

/* ---------- templates ---------- */
function TemplatesTab({ courseId }: { courseId: string }) {
  const q = useGet<unknown>(`${B}/templates/course/${courseId}`);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [secs, setSecs] = useState<Section[]>([{ title: "", minItems: "1", description: "" }]);
  const act = useAction(() => {
    setName("");
    setDesc("");
    setSecs([{ title: "", minItems: "1", description: "" }]);
    q.reload();
  });
  const t = asArr<Rec>(q.data, "templates", "items");
  const one = rec(q.data);
  const list = t.length ? t : Array.isArray(one.sections) ? [one] : [];
  const valid =
    name.trim().length >= 3 &&
    secs.length > 0 &&
    secs.every((s) => s.title.trim() && Number(s.minItems) >= 0);
  const setSec = (i: number, k: keyof Section, v: string) =>
    setSecs(secs.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  return (
    <Cols>
      <Card title="Templates for this course">
        <Loaded q={q}>
          {() =>
            list.length === 0 ? (
              <Hint>No template yet. Learners use the default sections until you make one.</Hint>
            ) : (
              <ul className="space-y-3">
                {list.map((tp, i) => (
                  <li key={str(tp.id, String(i))} className="border border-line p-3 text-sm">
                    <p className="font-medium">{first(tp.name, "Template")}</p>
                    {first(tp.description) && (
                      <p className="text-ink/70">{first(tp.description)}</p>
                    )}
                    <ol className="mt-2 list-decimal space-y-0.5 pl-5">
                      {asArr<Rec>(tp.sections).map((s, j) => (
                        <li key={j}>
                          {first(s.title)}{" "}
                          <span className="text-xs text-ink/60">
                            · at least {num(s.minItems)} {num(s.minItems) === 1 ? "item" : "items"}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
      <Card title="Make a template">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run(
              `${B}/templates`,
              "POST",
              {
                name: name.trim(),
                courseId,
                description: desc.trim() || undefined,
                sections: secs.map((s) => ({
                  title: s.title.trim(),
                  minItems: Number(s.minItems),
                  description: s.description.trim() || undefined,
                })),
              },
              "Template saved.",
            );
          }}
        >
          <Field label="Template name" value={name} onChange={setName} max={80} required />
          <Field label="What is it for?" value={desc} onChange={setDesc} area rows={2} max={300} />
          <div className="space-y-2">
            <SubHead
              title="Sections"
              hint="Each section is something the learner must fill with evidence."
            />
            {secs.map((s, i) => (
              <div key={i} className="grid gap-2 border border-line p-2 sm:grid-cols-[1fr_6rem]">
                <Field
                  label={`Section ${i + 1} title`}
                  value={s.title}
                  onChange={(v) => setSec(i, "title", v)}
                  max={80}
                />
                <NumberField
                  label="Min items"
                  value={s.minItems}
                  onChange={(v) => setSec(i, "minItems", v)}
                  min={0}
                  max={20}
                />
                <div className="sm:col-span-2">
                  <Field
                    label="Guidance for learners"
                    value={s.description}
                    onChange={(v) => setSec(i, "description", v)}
                    max={200}
                  />
                </div>
                {secs.length > 1 && (
                  <button
                    type="button"
                    className="justify-self-start text-sm text-red-700 underline"
                    onClick={() => setSecs(secs.filter((_, j) => j !== i))}
                  >
                    Remove this section
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className="btn-secondary"
              disabled={secs.length >= 12}
              onClick={() => setSecs([...secs, { title: "", minItems: "1", description: "" }])}
            >
              Add a section
            </button>
          </div>
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !valid}>
            Save template
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
    </Cols>
  );
}

/* ---------- archives ---------- */
function ArchiveTab({ courseId }: { courseId: string }) {
  const q = useGet<Rec[]>(`${B}/archives`);
  const [reason, setReason] = useState("");
  const [months, setMonths] = useState("6");
  const act = useAction(() => {
    setReason("");
    q.reload();
  });
  const rows = asArr<Rec>(q.data, "archives", "items");
  return (
    <div className="space-y-4">
      <Cols>
        <Card title="Archive this course's portfolios">
          <p className="text-sm text-ink/70">
            Archiving keeps every portfolio safe and read-only. Use it when the course has finished.
          </p>
          <form
            className="mt-2 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act.run(
                `${B}/archives`,
                "POST",
                { courseId, reason: reason.trim() },
                "Portfolios archived.",
              );
            }}
          >
            <Field
              label="Reason"
              value={reason}
              onChange={setReason}
              max={200}
              required
              hint="For example: course ended, results published."
            />
            <TwoStep
              label="Archive now"
              sure="Yes, archive"
              disabled={reason.trim().length < 5 || act.busy}
              onYes={() =>
                act.run(
                  `${B}/archives`,
                  "POST",
                  { courseId, reason: reason.trim() },
                  "Portfolios archived.",
                )
              }
            />
          </form>
          <Notice msg={act.msg} err={act.err} />
        </Card>
        <Card title="Archive finished courses automatically">
          <NumberField
            label="Courses that ended more than"
            value={months}
            onChange={setMonths}
            min={1}
            max={60}
            suffix="months ago"
          />
          <div className="mt-2">
            <TwoStep
              label="Archive all of those now"
              sure="Yes, archive them"
              onYes={() =>
                act.run(
                  `${B}/archives/auto`,
                  "POST",
                  { months: Number(months) },
                  "Finished courses archived.",
                )
              }
            />
          </div>
        </Card>
      </Cols>
      <Card title="Archived portfolios">
        <Loaded q={q}>
          {() =>
            rows.length === 0 ? (
              <Hint>Nothing is archived.</Hint>
            ) : (
              <DataTable
                caption="Archived portfolios"
                rows={rows}
                rowKey={(r, i) => str(r.id, String(i))}
                columns={[
                  {
                    key: "c",
                    head: "Course",
                    cell: (r) => first(r.courseTitle, r.course, "Course"),
                  },
                  {
                    key: "w",
                    head: "Archived",
                    cell: (r) => dayOnly(first(r.archivedAt, r.createdAt)),
                    sort: (r) => first(r.archivedAt, r.createdAt),
                  },
                  { key: "r", head: "Reason", cell: (r) => clip(first(r.reason), 60) },
                  {
                    key: "s",
                    head: "Status",
                    cell: (r) => (
                      <StatusPill
                        status={first(r.status, r.restoredAt ? "restored" : "archived")}
                      />
                    ),
                  },
                  {
                    key: "a",
                    head: "",
                    cell: (r) =>
                      r.restoredAt ? null : (
                        <TwoStep
                          label="Restore"
                          sure="Yes, restore"
                          onYes={() =>
                            act.run(
                              `${B}/archives/${str(r.id)}/restore`,
                              "POST",
                              {},
                              "Portfolios restored.",
                            )
                          }
                        />
                      ),
                  },
                ]}
              />
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

/* ---------- access log ---------- */
function AccessTab() {
  const [days, setDays] = useState("30");
  const [via, setVia] = useState("");
  const sum = useGet<Rec>(`${B}/access/summary?days=${encodeURIComponent(days || "30")}`);
  const logs = useGet<Rec>(`${B}/access${via ? `?via=${encodeURIComponent(via)}` : ""}`);
  const rows = asArr<Rec>(logs.data, "rows");
  const groups = asArr<Rec>(sum.data, "groups", "byVia", "rows");
  const total = num(
    rec(sum.data).total,
    groups.reduce((s, g) => s + num(g.count, num(g._count)), 0),
  );
  return (
    <div className="space-y-4">
      <Banner tone="neutral" title="Every time someone opens a learner’s portfolio it is logged.">
        Learners can see this log for their own portfolio. Staff who are not allowed to view the log
        will see a refusal here.
      </Banner>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <NumberField
            label="Look back"
            value={days}
            onChange={setDays}
            min={1}
            max={365}
            suffix="days"
          />
        </div>
        <div className="w-56">
          <Pick
            label="How it was opened"
            value={via}
            onChange={setVia}
            options={["owner", "staff", "share", "export"].map((v) => ({ id: v, label: label(v) }))}
            none="Any way"
          />
        </div>
      </div>
      <Cols>
        <Card title={`Opens in the last ${days || 30} days`}>
          <Loaded q={sum}>
            {() =>
              groups.length === 0 ? (
                <Hint>No portfolio was opened in this time.</Hint>
              ) : (
                <>
                  <p className="mb-2 text-sm text-ink/70">{plural(total, "open")}</p>
                  <BarList
                    items={groups.map((g) => ({
                      label: `${label(first(g.via, "other"))} · ${label(first(g.viewerRole, "any"))}`,
                      value: num(g.count, num(g._count)),
                    }))}
                  />
                </>
              )
            }
          </Loaded>
        </Card>
        <Card title="Recent opens">
          <Loaded q={logs}>
            {() =>
              rows.length === 0 ? (
                <Hint>Nothing to show.</Hint>
              ) : (
                <ul className="max-h-80 divide-y divide-line overflow-y-auto text-sm">
                  {rows.slice(0, 40).map((r, i) => (
                    <li key={str(r.id, String(i))} className="py-1.5">
                      <span className="font-medium">
                        {first(r.viewerName, r.viewerRole, "Someone")}
                      </span>{" "}
                      opened {first(r.studentName, "a portfolio")}
                      <span className="block text-xs text-ink/60">
                        {label(first(r.via))} · {label(first(r.action, "view"))} ·{" "}
                        {stamp(first(r.createdAt))}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        </Card>
      </Cols>
    </div>
  );
}

/* ---------- page ---------- */
export default function TrainerPortfolioDesk() {
  const userName = useCurrentUserName();
  const courses = useTrainerCourseOptions();
  const [courseId, setCourseId] = usePersisted("a57.portdesk.course", "");
  const [tab, setTab] = usePersisted("a57.portdesk.tab", "class");
  const [picked, setPicked] = useState<Row | null>(null);
  const cls = useGet<Class>(courseId ? `${B}/completion/${courseId}/class` : null);
  const rows = useMemo(() => cls.data?.rows ?? [], [cls.data]);
  const pending = useGet<Pending[]>("/portfolio-review/pending");
  const tabs = TABS.map((t) =>
    t.id === "queue" && pending.data?.length
      ? { ...t, label: `Review queue (${pending.data.length})` }
      : t,
  );
  const needsCourse = ["class", "learner", "templates", "archive"].includes(tab);
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <PageHeader
        title="Portfolio desk"
        intro="See how far each learner has got with their portfolio, review evidence, give feedback and see who has been looking."
      />
      <div className="mt-4 space-y-4">
        <PortalSection title="Portfolios">
          <div className="mb-3 max-w-sm">
            {needsCourse && (
              <CourseSelect options={courses.options} value={courseId} onChange={setCourseId} />
            )}
          </div>
          <Tabs tabs={tabs} value={tab} onChange={setTab} label="Portfolio desk sections" />
          <TabPanel id={tab}>
            {needsCourse && !courseId ? (
              <EmptyState
                title="Choose a course"
                hint="Portfolios are shown for one course at a time."
              />
            ) : (
              <>
                {tab === "class" && (
                  <ClassTab
                    key={courseId}
                    courseId={courseId}
                    onOpen={(r) => {
                      setPicked(r);
                      setTab("learner");
                    }}
                  />
                )}
                {tab === "queue" && <QueueTab />}
                {tab === "learner" && <LearnerTab rows={rows} picked={picked} onPick={setPicked} />}
                {tab === "templates" && <TemplatesTab key={courseId} courseId={courseId} />}
                {tab === "archive" && <ArchiveTab key={courseId} courseId={courseId} />}
                {tab === "access" && <AccessTab />}
              </>
            )}
          </TabPanel>
        </PortalSection>
        <Fold title="About evidence checks" open={false}>
          <p className="text-sm text-ink/80">
            Approving an item says the work is good. Recording a check says how you know it is the
            learner’s own work. Do both for evidence that counts towards a competency.
          </p>
        </Fold>
      </div>
      <RelatedTools area="portfolio" />
    </PortalShell>
  );
}
