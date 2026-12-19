import { confirmAction } from "../lib/confirmAction"; // A30 UX003
// A17 — course reports: choose a report, see it, download it as CSV (named or anonymised), save it as a template and
// have it delivered daily, weekly or monthly. Backed by /api/course-reports and /api/reports/subscriptions.
import { useEffect, useState } from "react";
import { PortalSection, Table, Badge } from "./portal/Primitives";
import { apiFetch, downloadFrom } from "../lib/api";

type Def = { key: string; label: string; description: string; codes: string[]; personal: boolean };
type Report = {
  key: string;
  label: string;
  course: string;
  anonymised: boolean;
  truncated: boolean;
  generatedAt: string;
  classSize: number;
  summary: Record<string, string | number | null>;
  columns: string[];
  rows: Record<string, string | number | boolean | null>[];
};
type Template = {
  id: string;
  name: string;
  entity: string;
  filters: { courseId: string; anonymise: boolean; days: number | null } | null;
  subscriptions: { id: string; frequency: string; lastRunAt: string | null }[];
};

const cell = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
const label = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

export default function CourseReportsPanel({ courseId }: { courseId: string }) {
  const [defs, setDefs] = useState<Def[] | null>(null);
  const [key, setKey] = useState("");
  const [anon, setAnon] = useState(false);
  const [days, setDays] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [name, setName] = useState("");
  const [freq, setFreq] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);

  const fail = (e: unknown) =>
    setMsg({ tone: "danger", text: e instanceof Error ? e.message : "Something went wrong." });
  const query = () =>
    `courseId=${encodeURIComponent(courseId)}${anon ? "&anonymise=1" : ""}${days ? `&days=${encodeURIComponent(days)}` : ""}`;
  const loadTemplates = () =>
    apiFetch<Template[]>("/course-reports/templates")
      .then(setTemplates)
      .catch(() => undefined);

  useEffect(() => {
    apiFetch<Def[]>("/course-reports/catalogue")
      .then((d) => {
        setDefs(d);
        setKey((k) => k || d[0]?.key || "");
      })
      .catch(fail);
    loadTemplates();
  }, []);
  useEffect(() => {
    setReport(null);
    setMsg(null);
  }, [courseId, key, anon, days]);

  const def = defs?.find((d) => d.key === key);

  async function run() {
    if (!courseId || !key) return;
    setBusy("run");
    setMsg(null);
    try {
      setReport(await apiFetch<Report>(`/course-reports/${key}?${query()}`));
    } catch (e) {
      setReport(null);
      fail(e);
    } finally {
      setBusy(null);
    }
  }
  async function csv() {
    setBusy("csv");
    setMsg(null);
    try {
      await downloadFrom(`/course-reports/${key}?${query()}&format=csv`, `${key}.csv`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }
  async function save() {
    setBusy("save");
    setMsg(null);
    try {
      const t = await apiFetch<{ id: string }>("/course-reports/templates", {
        method: "POST",
        body: JSON.stringify({
          name,
          key,
          courseId,
          anonymise: anon,
          days: days ? Number(days) : undefined,
        }),
      });
      await apiFetch("/reports/subscriptions", {
        method: "POST",
        body: JSON.stringify({ reportId: t.id, frequency: freq }),
      });
      setName("");
      setMsg({ tone: "ok", text: `Saved. A notice will arrive ${freq}.` });
      await loadTemplates();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }
  async function openTemplate(t: Template) {
    setBusy(t.id);
    setMsg(null);
    try {
      setReport(await apiFetch<Report>(`/course-reports/templates/${t.id}/run`));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }
  async function removeTemplate(id: string) {
    if (
      !(await confirmAction(
        "Delete this report template? Reports already generated from it are kept.",
      ))
    )
      return;
    setBusy(id);
    try {
      await apiFetch(`/course-reports/templates/${id}`, { method: "DELETE" });
      await loadTemplates();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  if (!defs) return <p className="text-sm text-ink/50">Loading reports…</p>;
  return (
    <PortalSection title="Course reports">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto]">
        <label className="text-sm">
          Report
          <select
            className="input mt-1 w-full"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          >
            {defs.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Window (days)
          <input
            className="input mt-1 w-full"
            inputMode="numeric"
            placeholder="30"
            value={days}
            onChange={(e) => setDays(e.target.value.replace(/\D/g, "").slice(0, 3))}
          />
        </label>
        <button
          className="btn-primary self-end disabled:opacity-50"
          disabled={!courseId || busy === "run"}
          onClick={run}
        >
          {busy === "run" ? "Running…" : "Run report"}
        </button>
      </div>
      {def && <p className="mt-2 text-xs text-ink/60">{def.description}</p>}
      {def?.personal && (
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} />{" "}
          Anonymise (no names or student numbers)
        </label>
      )}
      {!courseId && <p className="mt-3 text-sm text-ink/50">Choose a course above first.</p>}
      {msg && (
        <p
          className={`mt-3 text-sm ${msg.tone === "ok" ? "text-green-700" : "text-red-700"}`}
          role="status"
        >
          {msg.text}
        </p>
      )}

      {report && (
        <div className="mt-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink/60">
            <Badge tone="neutral">{report.label}</Badge>
            <span>{report.course}</span>
            <span>· {report.classSize} learners</span>
            {report.anonymised && <Badge tone="ok">Anonymised</Badge>}
            {report.truncated && <Badge tone="warn">First 5,000 rows only</Badge>}
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            {Object.entries(report.summary).map(([k, v]) => (
              <div key={k}>
                <div className="text-xs text-ink/50">{label(k)}</div>
                <div className="font-medium">{cell(v)}</div>
              </div>
            ))}
          </div>
          {report.rows.length === 0 ? (
            <p className="text-sm text-ink/50">Nothing to report: no rows matched.</p>
          ) : (
            <Table
              columns={report.columns}
              rows={report.rows.map((r) => report.columns.map((c) => cell(r[c])))}
            />
          )}
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={busy === "csv"}
            onClick={csv}
          >
            {busy === "csv" ? "Preparing…" : "Download CSV"}
          </button>
        </div>
      )}

      <div className="mt-8 border-t border-line pt-4">
        <h3 className="text-sm font-medium">Save as a template and get it on a schedule</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-[2fr_1fr_auto]">
          <input
            aria-label="Template name"
            className="input"
            placeholder="Template name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
          />
          <select
            aria-label="Freq"
            className="input"
            value={freq}
            onChange={(e) => setFreq(e.target.value as typeof freq)}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
          <button
            className="btn-secondary disabled:opacity-50"
            disabled={!courseId || name.trim().length < 2 || busy === "save"}
            onClick={save}
          >
            Save
          </button>
        </div>
        {templates.length > 0 && (
          <ul className="mt-4 divide-y divide-line text-sm">
            {templates.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {t.name}{" "}
                  <span className="text-xs text-ink/50">
                    · {t.entity.replace("course:", "")}
                    {t.filters?.anonymise ? " · anonymised" : ""}
                    {t.subscriptions[0] ? ` · ${t.subscriptions[0].frequency}` : ""}
                  </span>
                </span>
                <span className="flex gap-2">
                  <button
                    className="text-xs underline disabled:opacity-50"
                    disabled={busy === t.id}
                    onClick={() => openTemplate(t)}
                  >
                    Open
                  </button>
                  <button
                    className="text-xs underline disabled:opacity-50"
                    disabled={busy === t.id}
                    onClick={() => removeTemplate(t.id)}
                  >
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PortalSection>
  );
}
