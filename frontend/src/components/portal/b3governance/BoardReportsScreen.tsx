// B3 BRD-011 / BRD-021 — draft institutional reports, check they carry totals only, submit, approve, withdraw.
// Routes called: GET /registry-b3-governance/reports{,/categories,/:id/versions,/:id/scans}; POST /reports, /reports/:id/{edit,new-version,submit,decide,withdraw}, /boundary/check
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, TwoStep } from "../ui56";
import { Banner, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { ActionButton, SelectField, tone } from "../b3shared";
import { apiFetch } from "../../../lib/api";

const BASE = "/registry-b3-governance";
type Cat = { id: string; label: string };
type Report = {
  id: string;
  rootId: string;
  version: number;
  title: string;
  category: string;
  categoryLabel: string;
  period: string;
  summary: string;
  fileUrl: string | null;
  hasFigures: boolean;
  status: string;
  createdBy: string;
  submittedBy: string;
  approvedBy: string;
  decisionNote: string | null;
  withdrawnReason: string | null;
  updatedAt: string;
};
type Check = {
  clean: boolean;
  textIssues: string[];
  violations: { path: string; message: string }[];
  smallCellLimit: number;
};
const FILTERS = [
  { id: "", label: "All" },
  { id: "draft", label: "Drafts" },
  { id: "submitted", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Sent back" },
];

export default function BoardReportsScreen() {
  const [tab, setTab] = useState("register");
  const [editing, setEditing] = useState<Report | null>(null);
  const cats = useGet<Cat[]>(`${BASE}/reports/categories`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Reports for the board"
        intro="Reports reach the board only after a second person approves them, and only if they carry totals, not individuals. The system checks every report for names, contact details, numbers and small groups before it can be submitted."
      />
      <Tabs
        label="Board reports"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "register", label: "Register" },
          { id: "write", label: editing ? "Edit draft" : "New report" },
        ]}
      />
      {tab === "register" && (
        <TabPanel id="register">
          <Register
            onEdit={(r) => {
              setEditing(r);
              setTab("write");
            }}
          />
        </TabPanel>
      )}
      {tab === "write" && (
        <TabPanel id="write">
          <Loaded q={cats}>
            {(c) => (
              <Editor
                key={editing?.id ?? "new"}
                cats={c}
                report={editing}
                onDone={() => {
                  setEditing(null);
                  setTab("register");
                }}
              />
            )}
          </Loaded>
        </TabPanel>
      )}
    </div>
  );
}

function Register({ onEdit }: { onEdit: (r: Report) => void }) {
  const [status, setStatus] = useState("");
  const q = useGet<Report[]>(`${BASE}/reports${status ? `?status=${status}` : ""}`, [status]);
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        {FILTERS.map((f) => (
          <Chip key={f.id} on={status === f.id} onClick={() => setStatus(f.id)}>
            {f.label}
          </Chip>
        ))}
      </div>
      <Loaded q={q} empty={<Empty>No reports here.</Empty>}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>No reports here.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.id}>
                  <Row r={r} onEdit={onEdit} onDone={q.reload} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </>
  );
}

function Row({
  r,
  onEdit,
  onDone,
}: {
  r: Report;
  onEdit: (r: Report) => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState("");
  const [show, setShow] = useState(false);
  const act = useAction(() => {
    setNote("");
    onDone();
  });
  const post = (path: string, body: unknown, ok: string) =>
    void act.run(`${BASE}/reports/${r.id}/${path}`, "POST", body, ok);
  return (
    <Card title={`${r.title} · version ${r.version}`}>
      <p className="text-sm">
        <ToneBadge text={words(r.status)} tone={tone(r.status)} /> {r.categoryLabel} · {r.period} ·
        updated {when(r.updatedAt)}
      </p>
      <p className="mt-1 text-sm">{r.summary}</p>
      <p className="text-xs text-ink/65">
        Prepared by {r.createdBy}
        {r.submittedBy ? ` · submitted by ${r.submittedBy}` : ""}
        {r.approvedBy ? ` · approved by ${r.approvedBy}` : ""}
        {r.fileUrl ? "" : r.hasFigures ? " · figures entered" : ""}
      </p>
      {r.decisionNote && <p className="text-sm">Decision note: {r.decisionNote}</p>}
      {r.withdrawnReason && (
        <Banner tone="warn" title="Withdrawn from the board">
          {r.withdrawnReason}
        </Banner>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {(r.status === "draft" || r.status === "rejected") && (
          <>
            <ActionButton kind="plain" onClick={() => onEdit(r)}>
              Edit
            </ActionButton>
            <ActionButton
              busy={act.busy}
              onClick={() => post("submit", undefined, "Submitted for approval.")}
            >
              Check and submit
            </ActionButton>
          </>
        )}
        {r.status === "approved" && (
          <ActionButton
            kind="plain"
            busy={act.busy}
            onClick={() => post("new-version", undefined, "A new draft version was created.")}
          >
            Start a new version
          </ActionButton>
        )}
        <ActionButton kind="plain" onClick={() => setShow(!show)}>
          {show ? "Hide history" : "History and checks"}
        </ActionButton>
      </div>
      {(r.status === "submitted" || r.status === "approved") && (
        <div className="mt-3 space-y-2 border-t pt-3">
          <Field
            label={r.status === "submitted" ? "Decision note" : "Why withdraw it from the board?"}
            value={note}
            onChange={setNote}
            area
            rows={2}
            max={500}
            hint="At least 10 characters when rejecting or withdrawing."
          />
          {r.status === "submitted" ? (
            <div className="flex flex-wrap gap-2">
              <ActionButton
                busy={act.busy}
                onClick={() =>
                  post(
                    "decide",
                    { decision: "approve", note },
                    "Approved. The board can now read it.",
                  )
                }
              >
                Approve
              </ActionButton>
              <ActionButton
                kind="warn"
                busy={act.busy}
                disabled={note.trim().length < 10}
                why="Say why, in 10 characters or more."
                onClick={() => post("decide", { decision: "reject", note }, "Sent back.")}
              >
                Reject
              </ActionButton>
            </div>
          ) : (
            <TwoStep
              label="Withdraw from the board"
              sure="Yes, withdraw"
              danger
              disabled={note.trim().length < 10}
              onYes={() => post("withdraw", { reason: note }, "Withdrawn.")}
            />
          )}
          <Hint>You cannot decide a report you submitted yourself.</Hint>
        </div>
      )}
      <Notice msg={act.msg} err={act.err} />
      {show && <History id={r.id} rootId={r.rootId} />}
    </Card>
  );
}

function History({ id, rootId }: { id: string; rootId: string }) {
  const v = useGet<Report[]>(`${BASE}/reports/${rootId}/versions`, [rootId]);
  const s = useGet<{ id: string; clean: boolean; at: string; summary: { total: number } }[]>(
    `${BASE}/reports/${id}/scans`,
    [id],
  );
  return (
    <div className="mt-3 grid gap-3 border-t pt-3 md:grid-cols-2">
      <div>
        <p className="text-sm font-medium">Versions</p>
        <Loaded q={v}>
          {(rows) => (
            <ul className="text-sm">
              {rows.map((x) => (
                <li key={x.id}>
                  Version {x.version}: {words(x.status)}
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </div>
      <div>
        <p className="text-sm font-medium">Boundary checks on this version</p>
        <Loaded q={s} empty={<Empty>Not checked yet.</Empty>}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty>Not checked yet.</Empty>
            ) : (
              <ul className="text-sm">
                {rows.map((x) => (
                  <li key={x.id}>
                    {when(x.at)}:{" "}
                    {x.clean
                      ? "clean"
                      : `${x.summary.total} problem${x.summary.total === 1 ? "" : "s"}`}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </div>
    </div>
  );
}

type Table = { name: string; columns: string; rows: string };
function Editor({
  cats,
  report,
  onDone,
}: {
  cats: Cat[];
  report: Report | null;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(report?.title ?? "");
  const [category, setCategory] = useState(report?.category ?? "");
  const [period, setPeriod] = useState(report?.period ?? "");
  const [summary, setSummary] = useState(report?.summary ?? "");
  const [fileUrl, setFileUrl] = useState(report?.fileUrl ?? "");
  const [metrics, setMetrics] = useState<{ name: string; value: string }[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [err, setErr] = useState("");
  const content =
    metrics.length || tables.length
      ? {
          metrics: Object.fromEntries(
            metrics
              .filter((m) => m.name.trim())
              .map((m) => [
                m.name.trim(),
                Number.isNaN(Number(m.value)) || !m.value.trim() ? m.value : Number(m.value),
              ]),
          ),
          tables: tables
            .filter((t) => t.name.trim())
            .map((t) => ({
              name: t.name.trim(),
              columns: t.columns
                .split(",")
                .map((c) => c.trim())
                .filter(Boolean),
              rows: t.rows
                .split("\n")
                .map((l) => l.split(",").map((c) => c.trim()))
                .filter((l) => l.some(Boolean)),
            })),
        }
      : null;
  const body = { title, category, period, summary, fileUrl: fileUrl.trim() || null, content };
  const save = useAction(onDone);
  const runCheck = async () => {
    setErr("");
    try {
      setCheck(
        await apiFetch<Check>(`${BASE}/boundary/check`, {
          method: "POST",
          body: JSON.stringify({ title, summary, content }),
        }),
      );
    } catch (e) {
      setErr((e as Error).message || "Could not check the report.");
    }
  };
  const why =
    title.trim().length < 5
      ? "Add a title of at least 5 characters."
      : !category
        ? "Choose a category."
        : !period.trim()
          ? "Say which period it covers."
          : summary.trim().length < 30
            ? "Write a summary of at least 30 characters."
            : "";
  return (
    <Card title={report ? `Edit version ${report.version}` : "New report"}>
      <div className="space-y-3">
        <Field label="Title" value={title} onChange={setTitle} max={160} />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Category"
            value={category}
            onChange={setCategory}
            blank="Choose…"
            options={cats}
          />
          <Field
            label="Period covered"
            value={period}
            onChange={setPeriod}
            max={60}
            hint="For example Term 2 2026"
          />
        </div>
        <Field
          label="Summary for board members"
          value={summary}
          onChange={setSummary}
          area
          rows={4}
          max={1500}
          hint="Totals and findings only. No names, e-mail addresses, phone numbers or admission numbers."
        />
        <Field
          label="Link to the full report file (optional)"
          value={fileUrl}
          onChange={setFileUrl}
          max={400}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Key figures (optional)</legend>
          {metrics.map((m, n) => (
            <div key={n} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
              <Field
                label="Figure"
                value={m.name}
                onChange={(v) =>
                  setMetrics((a) => a.map((x, i) => (i === n ? { ...x, name: v } : x)))
                }
                max={60}
              />
              <Field
                label="Value"
                value={m.value}
                onChange={(v) =>
                  setMetrics((a) => a.map((x, i) => (i === n ? { ...x, value: v } : x)))
                }
                max={40}
              />
              <TwoStep
                label="Remove"
                danger
                onYes={() => setMetrics((a) => a.filter((_, i) => i !== n))}
              />
            </div>
          ))}
          {metrics.length < 20 && (
            <ActionButton
              kind="plain"
              onClick={() => setMetrics((a) => [...a, { name: "", value: "" }])}
            >
              Add a figure
            </ActionButton>
          )}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Tables (optional)</legend>
          {tables.map((t, n) => (
            <div key={n} className="space-y-2 border p-3">
              <Field
                label="Table name"
                value={t.name}
                onChange={(v) =>
                  setTables((a) => a.map((x, i) => (i === n ? { ...x, name: v } : x)))
                }
                max={80}
              />
              <Field
                label="Column names"
                value={t.columns}
                onChange={(v) =>
                  setTables((a) => a.map((x, i) => (i === n ? { ...x, columns: v } : x)))
                }
                hint="Separate with commas"
              />
              <Field
                label="Rows"
                value={t.rows}
                onChange={(v) =>
                  setTables((a) => a.map((x, i) => (i === n ? { ...x, rows: v } : x)))
                }
                area
                rows={4}
                hint="One row per line, values separated by commas"
              />
              <TwoStep
                label="Remove table"
                danger
                onYes={() => setTables((a) => a.filter((_, i) => i !== n))}
              />
            </div>
          ))}
          {tables.length < 6 && (
            <ActionButton
              kind="plain"
              onClick={() => setTables((a) => [...a, { name: "", columns: "", rows: "" }])}
            >
              Add a table
            </ActionButton>
          )}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <ActionButton
            kind="plain"
            disabled={!summary.trim() && !content}
            why="Add a summary or figures first."
            onClick={() => void runCheck()}
          >
            Check for individuals
          </ActionButton>
          <ActionButton
            busy={save.busy}
            disabled={!!why}
            why={why}
            onClick={() =>
              void save.run(
                report ? `${BASE}/reports/${report.id}/edit` : `${BASE}/reports`,
                "POST",
                body,
                report ? "Draft saved." : "Draft created.",
              )
            }
          >
            Save draft
          </ActionButton>
        </div>
        {check &&
          (check.clean ? (
            <Banner tone="ok" title="Totals only">
              Nothing in this report points at an individual.
            </Banner>
          ) : (
            <Banner tone="danger" title="This report is not aggregate-only">
              <ul className="list-disc pl-5">
                {[...check.textIssues, ...check.violations.map((v) => v.message)]
                  .slice(0, 8)
                  .map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
              </ul>
              <p className="mt-1 text-xs">
                Groups smaller than {check.smallCellLimit} are also refused, because one person
                could be picked out.
              </p>
            </Banner>
          ))}
        <Notice msg={save.msg} err={save.err || err} />
      </div>
    </Card>
  );
}
