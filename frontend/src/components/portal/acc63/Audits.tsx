// A63 ACC — checking the site itself: thirteen source audits, the colour-contrast checker, chart-to-text and message shaping.
// Real routes (under /registry-acc42): GET /audit/keyboard, /audit/screen-reader, /audit/structure, /audit/alt-text, /audit/form-labels, /audit/focus,
// /audit/contrast, /audit/motion, /audit/authentication, /audit/mobile, /audit/media, /audit/tables, /audit/notifications (each also as csv/xlsx/pdf with ?format=),
// GET /contrast/check, POST /chart-description, POST /notification/shape, GET /report.
import { useMemo, useState } from "react";
import { downloadFrom } from "../../../lib/api";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, Meter } from "../ui56";
import { Banner, asArr, label as words, num, rec, str, type Rec } from "../ui57";
import { Go } from "../ui59";
import { RowGrid, Select } from "../ui60";
import { AutoTable, FactList } from "../ui61";
import { NumBox, ResultView, Section, Stat, Stats, real, useResult } from "../ui62";
import { A, AUDITS, type AuditInfo } from "./accRoutes";

const FORMATS = [
  { id: "csv", label: "Spreadsheet (CSV)" },
  { id: "xlsx", label: "Excel" },
  { id: "pdf", label: "PDF" },
];

/** How many problems an audit answer holds, whatever its exact shape. */
export function problemsIn(d: unknown): Rec[] {
  const o = rec(d);
  const list = asArr<Rec>(o.findings ?? o.issues ?? o.problems ?? o.failures ?? o.items ?? o.rows);
  return list;
}

function AuditCard({ info }: { info: AuditInfo }) {
  const [page, setPage] = useState("");
  const [limit, setLimit] = useState("50");
  const [fmt, setFmt] = useState("csv");
  const r = useResult<unknown>();
  const [dlErr, setDlErr] = useState("");
  const query = () => {
    const q: string[] = [];
    if (info.pages && page.trim()) q.push(`page=${encodeURIComponent(page.trim())}`);
    if (info.pages && num(limit) > 0) q.push(`limit=${Math.round(num(limit))}`);
    return q.join("&");
  };
  const found = r.data ? problemsIn(r.data) : [];
  const o = rec(r.data);
  const score =
    typeof o.score === "number"
      ? (o.score as number)
      : typeof o.passPct === "number"
        ? (o.passPct as number)
        : null;
  return (
    <div className="border border-line bg-white p-3">
      <h4 className="text-sm font-medium">{info.title}</h4>
      <p className="text-xs text-ink/60">{info.asks}</p>
      {info.pages && (
        <div className="mt-2 flex flex-wrap gap-3">
          <Field
            label="Only this page (optional)"
            value={page}
            onChange={setPage}
            max={120}
            hint="Part of a file name, for example Sign in."
          />
          <NumBox
            label="At most"
            value={limit}
            onChange={setLimit}
            min={1}
            max={500}
            suffix="findings"
          />
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Go busy={r.busy} onClick={() => void r.run(`${info.path}${query() ? `?${query()}` : ""}`)}>
          Run this check
        </Go>
        {r.data !== null && (
          <Select label="Download as" value={fmt} onChange={setFmt} options={FORMATS} />
        )}
        {r.data !== null && (
          <Go
            quiet
            onClick={() =>
              void downloadFrom(
                `${info.path}?${query() ? `${query()}&` : ""}format=${fmt}`,
                `${info.id}-audit.${fmt}`,
              ).catch((e) => setDlErr((e as Error).message))
            }
          >
            Download
          </Go>
        )}
      </div>
      {dlErr && (
        <p role="alert" className="text-sm text-red-700">
          {dlErr}
        </p>
      )}
      {r.err && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <div className="mt-3 space-y-2 border-t border-line pt-2">
          {score !== null && (
            <Meter
              value={score}
              label={`${info.title}: ${Math.round(score)}% fine`}
              tone={score < 60 ? "danger" : score < 85 ? "warn" : "ok"}
            />
          )}
          <p className="text-sm">
            {found.length === 0
              ? "No problems were found by this check."
              : `${found.length} thing${found.length === 1 ? "" : "s"} to look at.`}
          </p>
          {found.length > 0 && (
            <AutoTable rows={found} caption={`${info.title} findings`} max={10} />
          )}
          <FactList
            data={o}
            skip={["findings", "issues", "problems", "failures", "items", "rows"]}
          />
        </div>
      )}
    </div>
  );
}

export function AuditsPanel() {
  const [show, setShow] = useState("all");
  const list = useMemo(
    () => (show === "all" ? AUDITS : AUDITS.filter((a) => a.id === show)),
    [show],
  );
  return (
    <div className="space-y-4">
      <Banner>
        These checks read the actual screens of the system and report where they fall short. Run one
        at a time; none of them changes anything.
      </Banner>
      <Select
        label="Show"
        value={show}
        onChange={setShow}
        options={[
          { id: "all", label: "All thirteen checks" },
          ...AUDITS.map((a) => ({ id: a.id, label: a.title })),
        ]}
      />
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((a) => (
          <AuditCard key={a.id} info={a} />
        ))}
      </div>
    </div>
  );
}

/* ---------- colour contrast ---------- */

const hexOk = (s: string) =>
  /^#?[0-9a-fA-F]{6}$/.test(s.trim()) || /^#?[0-9a-fA-F]{3}$/.test(s.trim());
const withHash = (s: string) => (s.trim().startsWith("#") ? s.trim() : `#${s.trim()}`);

export function ContrastBlock() {
  const [fg, setFg] = useState("#1f2937");
  const [bg, setBg] = useState("#ffffff");
  const [large, setLarge] = useState(false);
  const r = useResult<unknown>();
  const ok = hexOk(fg) && hexOk(bg);
  const o = rec(r.data);
  const ratio = num(o.ratio);
  return (
    <Section
      title="Is this text colour readable?"
      note="Type two colours as web codes (for example #1f2937). Normal text needs a ratio of at least 4.5; large text needs 3."
    >
      <div className="flex flex-wrap gap-3">
        <Field
          label="Text colour"
          value={fg}
          onChange={setFg}
          max={7}
          hint={hexOk(fg) ? "" : "Use 3 or 6 letters and numbers, like #fff or #1f2937."}
        />
        <Field
          label="Background colour"
          value={bg}
          onChange={setBg}
          max={7}
          hint={hexOk(bg) ? "" : "Use 3 or 6 letters and numbers."}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={large} onChange={(e) => setLarge(e.target.checked)} /> The
        text is large (18 pt, or 14 pt bold)
      </label>
      {ok && (
        <p
          className="border border-line p-3 text-lg"
          style={{ color: withHash(fg), background: withHash(bg) }}
        >
          This is how the words will look.
        </p>
      )}
      <Go
        busy={r.busy}
        disabled={!ok}
        onClick={() =>
          void r.run(
            `${A.contrastCheck}?fg=${encodeURIComponent(withHash(fg))}&bg=${encodeURIComponent(withHash(bg))}&large=${large}`,
          )
        }
      >
        Check it
      </Go>
      {!ok && (
        <span className="ml-2 text-xs text-ink/60">Check is off until both colours are valid.</span>
      )}
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <>
          <Stats>
            <Stat label="Ratio" value={ratio ? `${Math.round(ratio * 100) / 100} : 1` : "—"} />
            <Stat
              label="Everyday reading (AA)"
              value={o.passesAA === true || o.aa === true ? "Pass" : "Fail"}
              tone={o.passesAA === true || o.aa === true ? "ok" : "danger"}
            />
            <Stat
              label="Best (AAA)"
              value={o.passesAAA === true || o.aaa === true ? "Pass" : "Not met"}
              tone={o.passesAAA === true || o.aaa === true ? "ok" : "warn"}
            />
          </Stats>
          <FactList data={o} skip={["ratio", "passesAA", "passesAAA", "aa", "aaa"]} />
        </>
      )}
    </Section>
  );
}

/* ---------- chart to text ---------- */

type Pt = { label: string; value: string };

export function ChartTextBlock() {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [rows, setRows] = useState<Pt[]>([
    { label: "", value: "" },
    { label: "", value: "" },
  ]);
  const r = useResult<unknown>();
  const pts = rows.filter((p) => p.label.trim() && p.value.trim() !== "" && real(p.value) !== null);
  const problem = !name.trim()
    ? "Name the series."
    : pts.length < 2
      ? "Add at least two points with a label and a number."
      : "";
  return (
    <Section
      title="Describe a chart in words"
      note="Screen-reader users cannot see a chart. Enter its numbers and the server writes a plain-language description to place beside it."
    >
      <Field
        label="What the numbers show"
        value={name}
        onChange={setName}
        max={60}
        placeholder="Pass rate by term"
        required
      />
      <Field label="Unit (optional)" value={unit} onChange={setUnit} max={20} placeholder="%" />
      <RowGrid
        label="Points"
        rows={rows as unknown as Record<string, string>[]}
        onChange={(v) => setRows(v as unknown as Pt[])}
        columns={[
          { key: "label", head: "Label", placeholder: "Term 1" },
          { key: "value", head: "Number", type: "number", placeholder: "0" },
        ]}
        blank={{ label: "", value: "" }}
        addLabel="Add a point"
        max={500}
      />
      {problem && <p className="text-xs text-ink/60">The button is off because: {problem}</p>}
      <Go
        busy={r.busy}
        disabled={!!problem}
        onClick={() =>
          void r.run(A.chartText, "POST", {
            series: [
              {
                name: name.trim(),
                points: pts.map((p) => ({ label: p.label.trim(), value: real(p.value) })),
              },
            ],
            ...(unit.trim() ? { unit: unit.trim() } : {}),
          })
        }
      >
        Write the description
      </Go>
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && (
        <div className="border border-line bg-white p-3 text-sm">
          {typeof r.data === "string" ? <p>{r.data}</p> : <ResultView data={r.data} />}
        </div>
      )}
    </Section>
  );
}

/* ---------- messages that are announced properly ---------- */

export function ShapeBlock() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sev, setSev] = useState("info");
  const r = useResult<unknown>();
  return (
    <Section
      title="How a message will be announced"
      note="Shows the way a message is shaped for people using a screen reader, so urgent notices interrupt and routine ones wait."
    >
      <Field label="Title" value={title} onChange={setTitle} max={200} required />
      <Field label="Message" value={body} onChange={setBody} max={1000} area rows={3} required />
      <Select
        label="Kind"
        value={sev}
        onChange={setSev}
        options={[
          { id: "info", label: "Information" },
          { id: "success", label: "It worked" },
          { id: "warning", label: "Warning" },
          { id: "error", label: "Something failed" },
        ]}
      />
      <Go
        busy={r.busy}
        disabled={!title.trim() || !body.trim()}
        onClick={() =>
          void r.run(A.shape, "POST", { title: title.trim(), body: body.trim(), severity: sev })
        }
      >
        Show me
      </Go>
      {(!title.trim() || !body.trim()) && (
        <span className="ml-2 text-xs text-ink/60">Fill the title and the message first.</span>
      )}
      {r.err && (
        <p role="alert" className="text-sm text-red-700">
          {r.err}
        </p>
      )}
      {r.data !== null && <ResultView data={r.data} />}
    </Section>
  );
}

export function ToolsPanel() {
  return (
    <div className="space-y-4">
      <ContrastBlock />
      <ChartTextBlock />
      <ShapeBlock />
    </div>
  );
}

/* ---------- the audit report ---------- */

export function ReportPanel() {
  const q = useGet<unknown>(A.report);
  const [fmt, setFmt] = useState("pdf");
  const [err, setErr] = useState("");
  const act = useAction();
  const o = rec(q.data);
  const areas = asArr<Rec>(o.areas ?? o.sections ?? o.audits);
  return (
    <div className="space-y-4">
      <Section
        title="Accessibility report"
        note="All the checks in one report for the principal, the quality office or an inspector."
        action={
          <div className="flex items-end gap-2">
            <Select label="Download as" value={fmt} onChange={setFmt} options={FORMATS} />
            <Go
              quiet
              onClick={() =>
                void downloadFrom(`${A.report}?format=${fmt}`, `accessibility-report.${fmt}`).catch(
                  (e) => setErr((e as Error).message),
                )
              }
            >
              Download
            </Go>
          </div>
        }
      >
        {err && (
          <p role="alert" className="text-sm text-red-700">
            {err}
          </p>
        )}
        {act.err && (
          <p role="alert" className="text-sm text-red-700">
            {act.err}
          </p>
        )}
        <Loaded q={q}>
          {() => (
            <div className="space-y-3">
              {areas.length > 0 ? (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {areas.map((a, i) => {
                    const s =
                      typeof a.score === "number"
                        ? (a.score as number)
                        : typeof a.passPct === "number"
                          ? (a.passPct as number)
                          : null;
                    return (
                      <li
                        key={str(a.key ?? a.name ?? a.title) || i}
                        className="border border-line bg-white p-3 text-sm"
                      >
                        <p className="font-medium">{words(str(a.title ?? a.name ?? a.key))}</p>
                        {s !== null && (
                          <Meter
                            value={s}
                            label={`${str(a.title ?? a.name)} score`}
                            tone={s < 60 ? "danger" : s < 85 ? "warn" : "ok"}
                          />
                        )}
                        <p className="text-xs text-ink/60">
                          {num(a.problems ?? a.findings ?? a.count)} to fix
                        </p>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <ResultView data={o} skip={["areas", "sections", "audits"]} />
            </div>
          )}
        </Loaded>
      </Section>
    </div>
  );
}
