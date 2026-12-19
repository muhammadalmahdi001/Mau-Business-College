// A58 FIL — file governance: how much space the college uses and who is near their limit, space limits for the college, a person or a course, files held back by the virus scan, deletion approvals,
// retention rules and the bin, file integrity checks, duplicate files, exam files, and who has opened what.
// Real routes (under /registry-fil): GET /usage/college|/usage/course/:id, GET|POST /quota/global, POST /quota/global/clear, GET|POST /quota/user, POST /quota/user/clear, GET /quota/user/status,
// GET|POST /quota/course/:id, POST /quota/course/:id/clear, GET /quarantine, POST /scan/:id|/scan-pending, GET /deletion/pending, POST /deletion/:id/decide, POST /bin/purge,
// GET|POST /retention/policies, POST /retention/policies/:id/remove|/retention/sweep, GET /integrity/failures, POST /integrity-run|/integrity/:id, GET /duplicates, GET /exam/files, POST /exam/:id/restrict,
// GET /access-log. The server decides who may act. Replaces generated forms for FIL001–FIL040 (the governance side).
import { useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import {
  Loaded,
  Notice,
  TabPanel,
  Tabs,
  useAction,
  useGet,
  when,
} from "../../components/portal/ui51";
import {
  BarList,
  Card,
  Field,
  Figure,
  FigureRow,
  Meter,
  SearchBox,
  SubHead,
  TwoStep,
  plural,
  useCall,
  useFilter,
} from "../../components/portal/ui56";
import {
  Banner,
  Cols,
  DataTable,
  Empty,
  Fold,
  Hint,
  KeyValue,
  NumberField,
  PageHeader,
  Toggle,
  ToneBadge,
  asArr,
  bool,
  first,
  label,
  num,
  rec,
  str,
  usePersisted,
  type Rec,
} from "../../components/portal/ui57";
import {
  Choose,
  Dot,
  Explain,
  PersonPicker,
  nameOf,
  useDirectory,
  type Person,
} from "../../components/portal/ui58";
import { bytes } from "../../components/portal/FileManager";
import { useCurrentUserName } from "../../lib/api";
import { adminLinks as links } from "./adminLinks";

const B = "/registry-fil";
const TABS = [
  { id: "over", label: "Overview" },
  { id: "quota", label: "Space limits" },
  { id: "scan", label: "Virus scan" },
  { id: "delete", label: "Deletion approvals" },
  { id: "retain", label: "Retention" },
  { id: "integrity", label: "Integrity and copies" },
  { id: "exam", label: "Exam files" },
  { id: "log", label: "Access log" },
];
type Dir = { people: Person[]; ok: boolean | null };
const fid = (r: Rec) => str(first(r.id, r.assetId));
const fname = (r: Rec) => str(first(r.originalName, r.name, r.title, r.assetId, "file"));

/* ---------- overview ---------- */
function OverTab({ go }: { go: (t: string) => void }) {
  const use = useGet<Rec>(`${B}/usage/college`);
  const gq = useGet<Rec>(`${B}/quota/global`);
  const qu = useGet<unknown>(`${B}/quarantine`);
  const del = useGet<unknown>(`${B}/deletion/pending`);
  const fail = useGet<unknown>(`${B}/integrity/failures`);
  const u = rec(use.data);
  const g = rec(gq.data);
  const used = num(first(g.usedMb, g.used));
  const max = g.maxMb === null || g.maxMb === undefined ? null : num(first(g.maxMb, g.limitMb));
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const byKind = asArr<Rec>(u, "byKind", "byCategory", "kinds");
  const top = asArr<Rec>(u, "topUsers", "heaviestUsers", "users");
  const items = [
    { id: "q", t: "Files held by the virus scan", n: asArr(qu.data).length, tab: "scan" },
    { id: "d", t: "Deletion requests waiting", n: asArr(del.data).length, tab: "delete" },
    {
      id: "i",
      t: "Files that failed their integrity check",
      n: asArr(fail.data).length,
      tab: "integrity",
    },
  ];
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Space used" value={bytes(num(first(u.totalBytes, used * 1048576)))} />
        <Figure label="College limit" value={max === null ? "None set" : `${max} MB`} />
        <Figure label="Files" value={num(first(u.files, u.count, u.total))} />
        <Figure
          label="Needing action"
          value={items.reduce((s, i) => s + i.n, 0)}
          tone={items.some((i) => i.n) ? "warn" : "ok"}
        />
      </FigureRow>
      {max !== null && (
        <Meter
          value={pct}
          label="College space used"
          tone={pct >= 90 ? "danger" : pct >= 75 ? "warn" : "ok"}
        />
      )}
      <Card title="Needs attention">
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <Dot tone={i.n ? "warn" : "ok"} text={`${i.t}: ${i.n}`} />
              {i.n > 0 && (
                <button type="button" className="text-navy underline" onClick={() => go(i.tab)}>
                  Open
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Loaded q={use}>
        {() => (
          <Cols>
            {byKind.length > 0 && (
              <Card title="What takes the space">
                <BarList
                  items={byKind.map((k) => ({
                    label: label(str(first(k.kind, k.category))),
                    value: num(first(k.sizeMb, k.mb, k.bytes ? num(k.bytes) / 1048576 : 0)),
                  }))}
                />
              </Card>
            )}
            {top.length > 0 && (
              <Card title="Who uses the most">
                <BarList
                  items={top
                    .slice(0, 8)
                    .map((t) => ({
                      label: str(first(t.email, t.userId)),
                      value: num(first(t.sizeMb, t.mb, t.bytes ? num(t.bytes) / 1048576 : 0)),
                    }))}
                />
              </Card>
            )}
          </Cols>
        )}
      </Loaded>
    </div>
  );
}

/* ---------- quotas ---------- */
function QuotaTab({ dir }: { dir: Dir }) {
  const gq = useGet<Rec>(`${B}/quota/global`);
  const uq = useGet<unknown>(`${B}/quota/user`);
  const act = useAction(() => {
    gq.reload();
    uq.reload();
    cq.reload();
  });
  const [gMb, setGMb] = useState("");
  const [who, setWho] = useState("");
  const [uMb, setUMb] = useState("");
  const [course, setCourse] = useState("");
  const [cMb, setCMb] = useState("");
  const cq = useGet<Rec>(course ? `${B}/quota/course/${encodeURIComponent(course)}` : null, [
    course,
  ]);
  const g = rec(gq.data);
  const users = asArr<Rec>(uq.data);
  const c = rec(cq.data);
  const status = (r: Rec) => {
    const used = num(first(r.usedMb, r.used));
    const max = r.maxMb === null || r.maxMb === undefined ? null : num(first(r.maxMb, r.limitMb));
    return { used, max, pct: max ? Math.round((used / max) * 100) : 0 };
  };
  const gs = status(g);
  return (
    <div className="space-y-4">
      <Explain title="Three kinds of limit">
        A college limit caps everything. A person limit overrides the college default for one
        account. A course limit caps files attached to one course. The tightest applicable limit
        wins.
      </Explain>
      <Notice msg={act.msg} err={act.err} />
      <Cols>
        <Card title="College-wide limit">
          <Loaded q={gq}>
            {() => (
              <div className="space-y-3">
                <p className="text-sm">
                  {gs.max === null
                    ? "No limit set."
                    : `${gs.used.toFixed(0)} MB of ${gs.max} MB used (${gs.pct}%).`}
                </p>
                {gs.max !== null && (
                  <Meter
                    value={gs.pct}
                    label="Used"
                    tone={gs.pct >= 90 ? "danger" : gs.pct >= 75 ? "warn" : "ok"}
                  />
                )}
                <NumberField
                  label="Limit"
                  value={gMb}
                  onChange={setGMb}
                  min={1}
                  suffix="MB"
                  hint={gMb ? `${(Number(gMb) / 1024).toFixed(1)} GB` : undefined}
                />
                <div className="flex flex-wrap gap-3">
                  <button
                    className="btn-primary disabled:opacity-50"
                    disabled={act.busy || !gMb}
                    onClick={async () => {
                      if (
                        await act.run(
                          `${B}/quota/global`,
                          "POST",
                          { maxMb: Number(gMb) },
                          "Limit set.",
                        )
                      )
                        setGMb("");
                    }}
                  >
                    Set limit
                  </button>
                  <TwoStep
                    label="Remove the limit"
                    sure="Yes, remove"
                    disabled={act.busy}
                    onYes={() =>
                      act.run(`${B}/quota/global/clear`, "POST", undefined, "Limit removed.")
                    }
                  />
                </div>
              </div>
            )}
          </Loaded>
        </Card>
        <Card title="Limit for one person">
          <div className="space-y-3">
            <PersonPicker
              labelText="Person"
              value={who}
              onChange={setWho}
              people={dir.people}
              ok={dir.ok}
            />
            <NumberField label="Limit" value={uMb} onChange={setUMb} min={1} suffix="MB" />
            <div className="flex flex-wrap gap-3">
              <button
                className="btn-primary disabled:opacity-50"
                disabled={act.busy || !who || !uMb}
                onClick={async () => {
                  if (
                    await act.run(
                      `${B}/quota/user`,
                      "POST",
                      { userId: who, maxMb: Number(uMb) },
                      "Limit set.",
                    )
                  )
                    setUMb("");
                }}
              >
                Set limit
              </button>
              <TwoStep
                label="Remove their limit"
                sure="Yes, remove"
                disabled={act.busy || !who}
                onYes={() =>
                  act.run(`${B}/quota/user/clear`, "POST", { userId: who }, "Limit removed.")
                }
              />
            </div>
          </div>
        </Card>
      </Cols>
      <Card title="Limit for a course">
        <div className="space-y-3">
          <Field
            label="Course id"
            value={course}
            onChange={setCourse}
            hint="Find it on the course page."
          />
          {course && (
            <Loaded q={cq}>
              {() => (
                <>
                  <p className="text-sm">
                    {status(c).max === null
                      ? "No limit set for this course."
                      : `${status(c).used.toFixed(0)} MB of ${status(c).max} MB used.`}
                  </p>
                  <div className="flex flex-wrap items-end gap-3">
                    <NumberField label="Limit" value={cMb} onChange={setCMb} min={1} suffix="MB" />
                    <button
                      className="btn-primary disabled:opacity-50"
                      disabled={act.busy || !cMb}
                      onClick={async () => {
                        if (
                          await act.run(
                            `${B}/quota/course/${encodeURIComponent(course)}`,
                            "POST",
                            { maxMb: Number(cMb) },
                            "Limit set.",
                          )
                        )
                          setCMb("");
                      }}
                    >
                      Set limit
                    </button>
                    <TwoStep
                      label="Remove it"
                      sure="Yes, remove"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/quota/course/${encodeURIComponent(course)}/clear`,
                          "POST",
                          undefined,
                          "Limit removed.",
                        )
                      }
                    />
                  </div>
                </>
              )}
            </Loaded>
          )}
        </div>
      </Card>
      <SubHead title="People with their own limit" />
      <Loaded q={uq}>
        {() =>
          users.length === 0 ? (
            <Empty>No one has a personal limit.</Empty>
          ) : (
            <DataTable
              caption="Personal limits"
              rows={users}
              rowKey={(r, i) => str(first(r.userId, r.id), String(i))}
              pageSize={10}
              columns={[
                {
                  key: "u",
                  head: "Person",
                  cell: (r) =>
                    r.userId ? nameOf(dir.people, str(r.userId)) : "Everyone else (default)",
                },
                {
                  key: "m",
                  head: "Limit",
                  align: "right",
                  cell: (r) => `${num(r.maxMb)} MB`,
                  sort: (r) => num(r.maxMb),
                },
              ]}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- scan ---------- */
function ScanTab() {
  const q = useGet<unknown>(`${B}/quarantine`);
  const act = useAction(() => q.reload());
  const sweep = useCall<Rec>();
  const rows = asArr<Rec>(q.data);
  const infected = rows.filter((r) => str(r.scanStatus) === "infected").length;
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Held back" value={rows.length} tone={rows.length ? "warn" : "ok"} />
        <Figure label="Infected" value={infected} tone={infected ? "danger" : "ok"} />
        <Figure
          label="Suspicious"
          value={rows.length - infected}
          tone={rows.length - infected ? "warn" : "ok"}
        />
      </FigureRow>
      <Card title="Scan files that have not been scanned">
        <p className="text-sm">
          New files are scanned as they arrive. Use this to catch up after the scanner was off.
        </p>
        <div className="mt-2">
          <button
            className="btn-primary disabled:opacity-50"
            disabled={sweep.busy}
            onClick={() => sweep.call(`${B}/scan-pending`, "POST", { limit: 100 })}
          >
            {sweep.busy ? "Scanning…" : "Scan up to 100 files"}
          </button>
        </div>
        {sweep.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        {sweep.data && (
          <p
            role="status"
            className="mt-2 text-sm"
          >{`Scanned ${num(first(rec(sweep.data).scanned, rec(sweep.data).count))} files. ${num(first(rec(sweep.data).infected, 0))} infected.`}</p>
        )}
      </Card>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No files are held back.</Empty>
          ) : (
            <DataTable
              caption="Files held back by the virus scan"
              rows={rows}
              rowKey={(r) => fid(r)}
              pageSize={10}
              columns={[
                { key: "f", head: "File", cell: (r) => fname(r) },
                {
                  key: "s",
                  head: "Result",
                  cell: (r) => (
                    <ToneBadge
                      text={str(r.scanStatus)}
                      tone={str(r.scanStatus) === "infected" ? "danger" : "warn"}
                    />
                  ),
                },
                {
                  key: "d",
                  head: "Found",
                  cell: (r) => when(str(first(r.updatedAt, r.scannedAt))),
                },
                {
                  key: "x",
                  head: "",
                  cell: (r) => (
                    <TwoStep
                      label="Scan again"
                      sure="Yes, scan"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/scan/${encodeURIComponent(fid(r))}`,
                          "POST",
                          undefined,
                          "Scanned again.",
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
    </div>
  );
}

/* ---------- deletion ---------- */
function DeleteTab({ dir }: { dir: Dir }) {
  const q = useGet<unknown>(`${B}/deletion/pending`);
  const act = useAction(() => q.reload());
  const purge = useCall<Rec>();
  const [note, setNote] = useState<Record<string, string>>({});
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <Explain title="Why deletions need approval">
        Files used in courses, exams or records are not deleted on one person's say-so. A second
        person looks at the reason and decides. You cannot approve your own request.
      </Explain>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No deletion requests are waiting.</Empty>
          ) : (
            <ul className="space-y-2">
              {rows.map((r) => {
                const id = str(r.id);
                const n = note[id] ?? "";
                return (
                  <li key={id} className="border border-line bg-white p-3 text-sm">
                    <p className="font-medium">{str(first(r.fileName, r.assetId)).slice(0, 60)}</p>
                    <p className="text-xs text-ink/60">
                      Asked by {nameOf(dir.people, str(r.requestedById))} · {when(str(r.createdAt))}
                    </p>
                    <p className="mt-1">{str(r.reason)}</p>
                    <div className="mt-2 space-y-2">
                      <Field
                        label="Note (optional)"
                        value={n}
                        onChange={(v) => setNote((x) => ({ ...x, [id]: v }))}
                        max={300}
                      />
                      <div className="flex gap-4">
                        <TwoStep
                          label="Approve and delete"
                          sure="Yes, delete"
                          disabled={act.busy}
                          onYes={() =>
                            act.run(
                              `${B}/deletion/${encodeURIComponent(id)}/decide`,
                              "POST",
                              { approve: true, note: n || undefined },
                              "Approved. The file is in the bin.",
                            )
                          }
                        />
                        <TwoStep
                          danger
                          label="Reject"
                          sure="Yes, reject"
                          disabled={act.busy}
                          onYes={() =>
                            act.run(
                              `${B}/deletion/${encodeURIComponent(id)}/decide`,
                              "POST",
                              { approve: false, note: n || undefined },
                              "Rejected.",
                            )
                          }
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Loaded>
      <Card title="Empty the bin for good" tone="danger">
        <p className="text-sm">
          Removes deleted files whose days in the bin have run out. This cannot be undone.
        </p>
        <div className="mt-2">
          <TwoStep
            danger
            label="Purge expired files"
            sure="Yes, purge"
            disabled={purge.busy}
            onYes={() => purge.call(`${B}/bin/purge`, "POST")}
          />
        </div>
        {purge.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {purge.err}
          </p>
        )}
        {purge.data && (
          <p
            role="status"
            className="mt-2 text-sm"
          >{`Removed ${num(first(rec(purge.data).purged, rec(purge.data).removed, rec(purge.data).count))} files.`}</p>
        )}
      </Card>
    </div>
  );
}

/* ---------- retention ---------- */
function RetainTab() {
  const q = useGet<unknown>(`${B}/retention/policies`);
  const act = useAction(() => q.reload());
  const sweep = useCall<Rec>();
  const [f, setF] = useState({ key: "", label: "", category: "", days: "365", action: "archive" });
  const [active, setActive] = useState(true);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <Explain title="How retention works">
        A rule says how long files of a category are kept and then what to do: archive them out of
        view, or move them to the bin. Rules run daily; you can also run them now.
      </Explain>
      <Card title="Add or change a rule">
        <form
          className="space-y-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/retention/policies`,
                "POST",
                {
                  key: f.key.trim(),
                  label: f.label.trim(),
                  category: f.category || null,
                  retainDays: Number(f.days),
                  action: f.action,
                  active,
                },
                "Rule saved.",
              )
            )
              setF({ key: "", label: "", category: "", days: "365", action: "archive" });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Key"
              value={f.key}
              onChange={set("key")}
              required
              hint="Letters and dashes, for example old-assignments."
            />
            <Field label="Name people see" value={f.label} onChange={set("label")} required />
            <Choose
              labelText="Applies to"
              value={f.category}
              onChange={set("category")}
              none="Every file"
              options={[
                "lecture",
                "assignment",
                "reading",
                "media",
                "assessment",
                "admin",
                "other",
              ].map((c) => ({ id: c, label: label(c) }))}
            />
            <NumberField
              label="Keep for"
              value={f.days}
              onChange={set("days")}
              min={1}
              suffix="days"
              hint={f.days ? `About ${(Number(f.days) / 365).toFixed(1)} years` : undefined}
            />
            <Choose
              labelText="Then"
              value={f.action}
              onChange={set("action")}
              options={[
                { id: "archive", label: "Archive it" },
                { id: "bin", label: "Move it to the bin" },
              ]}
            />
          </div>
          <Toggle label="Rule is on" on={active} onChange={setActive} />
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !f.key.trim() || !f.label.trim()}
          >
            Save rule
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No rules yet. Files are kept until someone deletes them.</Empty>
          ) : (
            <DataTable
              caption="Retention rules"
              rows={rows}
              rowKey={(r) => str(r.id)}
              columns={[
                { key: "l", head: "Rule", cell: (r) => str(r.label) },
                {
                  key: "c",
                  head: "Applies to",
                  cell: (r) => (r.category ? label(str(r.category)) : "Every file"),
                },
                {
                  key: "d",
                  head: "Keep for",
                  align: "right",
                  cell: (r) => `${num(r.retainDays)} days`,
                  sort: (r) => num(r.retainDays),
                },
                { key: "a", head: "Then", cell: (r) => label(str(r.action)) },
                {
                  key: "s",
                  head: "State",
                  cell: (r) => (
                    <Dot
                      tone={bool(r.active) ? "ok" : "neutral"}
                      text={bool(r.active) ? "On" : "Off"}
                    />
                  ),
                },
                {
                  key: "x",
                  head: "",
                  cell: (r) => (
                    <TwoStep
                      danger
                      label="Remove"
                      sure="Yes, remove"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/retention/policies/${encodeURIComponent(str(r.id))}/remove`,
                          "POST",
                          undefined,
                          "Removed.",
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
      <Card title="Apply the rules now">
        <TwoStep
          label="Run retention now"
          sure="Yes, apply the rules"
          disabled={sweep.busy}
          onYes={() => sweep.call(`${B}/retention/sweep`, "POST")}
        />
        {sweep.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {sweep.err}
          </p>
        )}
        {sweep.data && (
          <KeyValue
            items={Object.entries(rec(sweep.data))
              .filter(([, v]) => typeof v !== "object")
              .map(([k, v]) => ({ k: label(k), v: String(v) }))}
          />
        )}
      </Card>
    </div>
  );
}

/* ---------- integrity and copies ---------- */
function IntegrityTab() {
  const fail = useGet<unknown>(`${B}/integrity/failures`);
  const dup = useGet<unknown>(`${B}/duplicates`);
  const run = useCall<Rec>();
  const act = useAction(() => fail.reload());
  const f = asArr<Rec>(fail.data);
  const d = asArr<Rec>(dup.data, "groups", "items", "duplicates");
  const g = useFilter(d, (r) => `${str(first(r.name, r.originalName))}`);
  const wasted = d.reduce(
    (s, r) =>
      s +
      num(first(r.wastedBytes, r.sizeBytes)) *
        Math.max(0, num(first(r.copies, asArr(r.files).length)) - 1),
    0,
  );
  return (
    <div className="space-y-4">
      <FigureRow>
        <Figure label="Failed their check" value={f.length} tone={f.length ? "danger" : "ok"} />
        <Figure label="Groups of identical files" value={d.length} />
        <Figure
          label="Space wasted on copies"
          value={bytes(wasted)}
          tone={wasted ? "warn" : "ok"}
        />
      </FigureRow>
      <Card title="Check that files are not damaged">
        <p className="text-sm">
          Compares each file with the fingerprint taken when it arrived. Runs by itself every six
          hours.
        </p>
        <div className="mt-2">
          <button
            className="btn-primary disabled:opacity-50"
            disabled={run.busy}
            onClick={async () => {
              const r = await run.call(`${B}/integrity-run`, "POST", { limit: 100 });
              if (r) fail.reload();
            }}
          >
            {run.busy ? "Checking…" : "Check up to 100 files now"}
          </button>
        </div>
        {run.err && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {run.err}
          </p>
        )}
        {run.data && (
          <p
            role="status"
            className="mt-2 text-sm"
          >{`Checked ${num(first(rec(run.data).checked, rec(run.data).count))} files; ${num(first(rec(run.data).failed, rec(run.data).bad, 0))} damaged.`}</p>
        )}
      </Card>
      <Notice msg={act.msg} err={act.err} />
      <SubHead title="Files that failed" />
      <Loaded q={fail}>
        {() =>
          f.length === 0 ? (
            <Empty>No damaged files.</Empty>
          ) : (
            <DataTable
              caption="Files that failed their integrity check"
              rows={f}
              rowKey={(r, i) => str(first(r.id, r.assetId), String(i))}
              pageSize={10}
              columns={[
                { key: "f", head: "File", cell: (r) => str(r.assetId).slice(0, 12) },
                { key: "w", head: "Checked", cell: (r) => when(str(r.checkedAt)) },
                {
                  key: "e",
                  head: "Problem",
                  cell: (r) => str(first(r.detail, r.problem, "Does not match its fingerprint")),
                },
                {
                  key: "x",
                  head: "",
                  cell: (r) => (
                    <TwoStep
                      label="Check again"
                      sure="Yes, check"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/integrity/${encodeURIComponent(str(r.assetId))}`,
                          "POST",
                          undefined,
                          "Checked again.",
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
      <SubHead
        title="Identical files"
        action={<SearchBox label="Find" value={g.query} onChange={g.setQuery} />}
      />
      <Loaded q={dup}>
        {() =>
          g.shown.length === 0 ? (
            <Empty>No identical files found.</Empty>
          ) : (
            <ul className="space-y-2">
              {g.shown.map((r, i) => (
                <li key={i} className="border border-line bg-white p-3 text-sm">
                  <p className="font-medium">
                    {str(first(r.name, r.originalName, "Identical files"))} ·{" "}
                    {plural(num(first(r.copies, asArr(r.files).length)), "copy", "copies")}
                  </p>
                  <p className="text-xs text-ink/60">
                    {bytes(num(first(r.sizeBytes, r.wastedBytes)))} each
                  </p>
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {asArr<Rec>(r.files).map((x) => (
                      <li key={fid(x)}>{fname(x)}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}

/* ---------- exam files ---------- */
function ExamTab() {
  const q = useGet<unknown>(`${B}/exam/files`);
  const act = useAction(() => q.reload());
  const [id, setId] = useState("");
  const rows = asArr<Rec>(q.data);
  return (
    <div className="space-y-4">
      <Explain title="Exam files">
        A file marked as an exam file is hidden from learners until the exam office releases it, and
        every opening is logged.
      </Explain>
      <Card title="Mark a file as an exam file">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (
              await act.run(
                `${B}/exam/${encodeURIComponent(id.trim())}/restrict`,
                "POST",
                { restrict: true },
                "Marked as an exam file.",
              )
            )
              setId("");
          }}
        >
          <Field
            label="File id"
            value={id}
            onChange={setId}
            required
            hint="Open the file in My files to find its id."
          />
          <button className="btn-primary disabled:opacity-50" disabled={act.busy || !id.trim()}>
            Restrict it
          </button>
        </form>
        <Notice msg={act.msg} err={act.err} />
      </Card>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No exam files.</Empty>
          ) : (
            <DataTable
              caption="Exam files"
              rows={rows}
              rowKey={(r) => fid(r)}
              columns={[
                { key: "f", head: "File", cell: (r) => fname(r) },
                { key: "s", head: "Size", align: "right", cell: (r) => bytes(num(r.sizeBytes)) },
                {
                  key: "x",
                  head: "",
                  cell: (r) => (
                    <TwoStep
                      label="Lift the restriction"
                      sure="Yes, lift"
                      disabled={act.busy}
                      onYes={() =>
                        act.run(
                          `${B}/exam/${encodeURIComponent(fid(r))}/restrict`,
                          "POST",
                          { restrict: false },
                          "Restriction lifted.",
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
    </div>
  );
}

/* ---------- access log ---------- */
function LogTab({ dir }: { dir: Dir }) {
  const [who, setWho] = useState("");
  const [action, setAction] = useState("");
  const [blocked, setBlocked] = useState(false);
  const qs = [
    who ? `userId=${encodeURIComponent(who)}` : "",
    action ? `action=${encodeURIComponent(action)}` : "",
    blocked ? "allowed=false" : "",
  ]
    .filter(Boolean)
    .join("&");
  const q = useGet<unknown>(`${B}/access-log${qs ? `?${qs}` : ""}`, [who, action, blocked]);
  const rows = asArr<Rec>(q.data);
  const f = useFilter(
    rows,
    (r) => `${str(r.assetId)} ${nameOf(dir.people, str(r.userId))} ${str(r.action)}`,
  );
  const denied = rows.filter((r) => r.allowed === false).length;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <PersonPicker
          labelText="By"
          value={who}
          onChange={setWho}
          people={dir.people}
          ok={dir.ok}
        />
        <Choose
          labelText="Action"
          value={action}
          onChange={setAction}
          none="Any"
          options={["view", "download", "preview", "upload", "delete", "share"].map((a) => ({
            id: a,
            label: label(a),
          }))}
        />
      </div>
      <Toggle label="Only blocked attempts" on={blocked} onChange={setBlocked} />
      <FigureRow>
        <Figure label="Events shown" value={rows.length} />
        <Figure label="Blocked" value={denied} tone={denied ? "warn" : "ok"} />
      </FigureRow>
      <SearchBox label="Find in the list" value={f.query} onChange={f.setQuery} />
      <Loaded q={q}>
        {() =>
          f.shown.length === 0 ? (
            <Empty>No events match.</Empty>
          ) : (
            <DataTable
              caption="File access log"
              rows={f.shown}
              rowKey={(r, i) => str(r.id, String(i))}
              pageSize={15}
              initialSort={{ key: "at", dir: -1 }}
              columns={[
                {
                  key: "at",
                  head: "When",
                  cell: (r) => when(str(first(r.createdAt, r.at))),
                  sort: (r) => str(first(r.createdAt, r.at)),
                },
                { key: "u", head: "Who", cell: (r) => nameOf(dir.people, str(r.userId)) },
                { key: "a", head: "Action", cell: (r) => label(str(r.action)) },
                {
                  key: "f",
                  head: "File",
                  cell: (r) => str(first(r.fileName, r.assetId)).slice(0, 40),
                },
                {
                  key: "r",
                  head: "Result",
                  cell: (r) => (
                    <Dot
                      tone={r.allowed === false ? "danger" : "ok"}
                      text={r.allowed === false ? "Blocked" : "Allowed"}
                    />
                  ),
                },
              ]}
            />
          )
        }
      </Loaded>
      <Hint>The log keeps the most recent 500 events that match.</Hint>
      <Banner tone="neutral">
        Opening someone's private file is always recorded here, with who and when.
      </Banner>
      <Fold title="What the actions mean">
        <ul className="list-disc pl-5 text-sm">
          <li>View and preview: opened in the browser.</li>
          <li>Download: a copy was saved to a device.</li>
          <li>Blocked: the person did not have permission.</li>
        </ul>
      </Fold>
    </div>
  );
}

export default function AdminFileGovernance() {
  const userName = useCurrentUserName();
  const [tab, setTab] = usePersisted("a58.filegov.tab", "over");
  const dir = useDirectory();
  return (
    <PortalShell role="Admin portal" links={links} userName={userName}>
      <PageHeader
        title="File governance"
        intro="Keep the college's files safe and tidy: space and limits, virus scans, deletion approvals, retention rules, integrity checks, exam files and the access log."
      />
      <div className="mt-4">
        <PortalSection title="Files">
          <Tabs tabs={TABS} value={tab} onChange={setTab} label="File governance sections" />
          <TabPanel id={tab}>
            {tab === "over" && <OverTab go={setTab} />}
            {tab === "quota" && <QuotaTab dir={dir} />}
            {tab === "scan" && <ScanTab />}
            {tab === "delete" && <DeleteTab dir={dir} />}
            {tab === "retain" && <RetainTab />}
            {tab === "integrity" && <IntegrityTab />}
            {tab === "exam" && <ExamTab />}
            {tab === "log" && <LogTab dir={dir} />}
          </TabPanel>
        </PortalSection>
      </div>
    </PortalShell>
  );
}
