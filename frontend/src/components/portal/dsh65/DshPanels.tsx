// A65 DSH — Role dashboards and the layout editor. Real routes (under /registry-dash40): GET /academic-coordinator, /course-manager, /examination-officer, /assessor, /external-examiner,
// /learning-support, /guardian-summary, GET /layout, POST /layout, POST /layout/reset, POST /layout/role-default.
import { useEffect, useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, TwoStep } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { Select } from "../ui60";
import { AutoTable, nice } from "../ui61";
import { Section } from "../ui62";
import { D5 } from "./dshRoutes";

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
const isObj = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
const scalar = (v: unknown) =>
  typeof v === "boolean"
    ? v
      ? "Yes"
      : "No"
    : v == null
      ? "—"
      : typeof v === "number"
        ? v.toLocaleString()
        : /^\d{4}-\d{2}-\d{2}T/.test(String(v))
          ? new Date(String(v)).toLocaleDateString()
          : String(v);

/** Shows whatever a dashboard service returns: numbers as figures, lists as tables, nested groups as sections. */
export function SummaryView({ data, depth = 0 }: { data: unknown; depth?: number }) {
  if (Array.isArray(data))
    return data.length === 0 ? (
      <Empty>Nothing to show.</Empty>
    ) : data.every(isObj) ? (
      <AutoTable rows={data as Rec[]} caption="List" max={8} />
    ) : (
      <ul className="list-disc pl-5 text-sm">
        {data.map((x, i) => (
          <li key={i}>{scalar(x)}</li>
        ))}
      </ul>
    );
  if (!isObj(data)) return <p className="text-sm">{scalar(data)}</p>;
  const keys = Object.keys(data);
  const facts = keys.filter((k) => !isObj(data[k]) && !Array.isArray(data[k]));
  const groups = keys.filter((k) => isObj(data[k]) || Array.isArray(data[k]));
  return (
    <div className="space-y-3">
      {facts.length > 0 && <Tally items={facts.map((k) => ({ k: nice(k), v: scalar(data[k]) }))} />}
      {groups.map((k) =>
        Array.isArray(data[k]) && (data[k] as unknown[]).length === 0 ? null : depth >= 2 ? (
          <pre key={k} className="overflow-x-auto rounded bg-cream p-2 text-xs">
            {JSON.stringify(data[k], null, 1)}
          </pre>
        ) : (
          <Section key={k} title={nice(k)}>
            <SummaryView data={data[k]} depth={depth + 1} />
          </Section>
        ),
      )}
    </div>
  );
}

const VIEWS = [
  { id: "coord", label: "Academic coordinator", path: D5.getAcademicCoordinator },
  { id: "manager", label: "Course manager", path: D5.getCourseManager },
  { id: "exam", label: "Examination officer", path: D5.getExaminationOfficer },
  { id: "assessor", label: "Assessor", path: D5.getAssessor },
  { id: "external", label: "External examiner", path: D5.getExternalExaminer },
  { id: "support", label: "Learning support", path: D5.getLearningSupport },
  { id: "guardian", label: "Guardian or sponsor", path: D5.getGuardianSummary },
];
export function RoleDashboardPanel({ only }: { only?: string[] }) {
  const list = only ? VIEWS.filter((v) => only.includes(v.id)) : VIEWS;
  const [v, setV] = useState(list[0].id);
  const cur = list.find((x) => x.id === v) ?? list[0];
  const q = useGet<unknown>(cur.path, [cur.id]);
  return (
    <div className="space-y-3">
      {list.length > 1 && (
        <Segmented
          name="dsh-role"
          value={v}
          onChange={setV}
          options={list.map((x) => ({ id: x.id, label: x.label }))}
        />
      )}
      <Banner>
        This page shows what your role is allowed to see. If a view is empty or refused, your role
        does not use it.
      </Banner>
      <Loaded q={q}>{() => <SummaryView data={q.data} />}</Loaded>
    </div>
  );
}

type Place = { widget: string; col: number; row: number; w: number; h: number; hidden?: boolean };
const WIDGETS: Record<string, string> = {
  agenda: "Agenda",
  deadlines: "Deadlines",
  progress: "Progress",
  grades: "Grades",
  announcements: "Announcements",
  live_class: "Live class",
  support: "Support",
  queues: "Queues",
  alerts: "Alerts",
  kpis: "Key figures",
  recent_activity: "Recent activity",
  quick_links: "Quick links",
};
const ROLES = [
  "STUDENT",
  "TRAINER",
  "ASSESSOR",
  "COURSE_MANAGER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "REGISTRAR",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "COUNSELLOR",
  "EXAMINATION_OFFICER",
  "EXTERNAL_EXAMINER",
].map((r) => ({ id: r, label: nice(r) }));

/** Returns the first problem with a layout, using the same rules as the server. */
export function layoutProblem(l: Place[]): string {
  const vis = l.filter((p) => !p.hidden);
  if (vis.length === 0) return "Show at least one widget.";
  for (const p of l)
    if (
      ![p.col, p.row, p.w, p.h].every(Number.isInteger) ||
      p.col < 0 ||
      p.col > 11 ||
      p.row < 0 ||
      p.w < 1 ||
      p.h < 1 ||
      p.col + p.w > 12 ||
      p.h > 8
    )
      return `${WIDGETS[p.widget] ?? p.widget} does not fit: columns 0 to 11, width up to the right edge, height up to 8.`;
  for (let i = 0; i < vis.length; i++)
    for (let j = i + 1; j < vis.length; j++) {
      const a = vis[i],
        b = vis[j];
      if (a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h)
        return `${WIDGETS[a.widget]} and ${WIDGETS[b.widget]} overlap.`;
    }
  return "";
}

export function LayoutPanel({ canSetDefault = false }: { canSetDefault?: boolean }) {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(D5.getLayout, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [rows, setRows] = useState<Place[]>([]);
  const [name, setName] = useState("My layout");
  const [role, setRole] = useState("STUDENT");
  useEffect(() => {
    const d = q.data as Rec | undefined;
    if (!d) return;
    const have = asArr<Place>(d.layout);
    const all = asArr<string>(d.widgets).length ? asArr<string>(d.widgets) : Object.keys(WIDGETS);
    const bottom = Math.max(0, ...have.map((p) => num(p.row) + num(p.h)));
    setRows([
      ...have.map((p) => ({
        widget: str(p.widget),
        col: num(p.col),
        row: num(p.row),
        w: num(p.w),
        h: num(p.h),
        hidden: !!p.hidden,
      })),
      ...all
        .filter((w) => !have.some((p) => p.widget === w))
        .map((w, i) => ({ widget: w, col: 0, row: bottom + i * 2, w: 12, h: 2, hidden: true })),
    ]);
  }, [q.data]);
  const upd = (w: string, patch: Partial<Place>) =>
    setRows((r) => r.map((p) => (p.widget === w ? { ...p, ...patch } : p)));
  const problem = layoutProblem(rows);
  const body = rows
    .filter((p) => !p.hidden || true)
    .map((p) => ({
      widget: p.widget,
      col: p.col,
      row: p.row,
      w: p.w,
      h: p.h,
      hidden: p.hidden || undefined,
    }));
  const src = str((q.data as Rec | undefined)?.source);
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Banner>
        {src === "personal"
          ? "You are using your own layout."
          : src === "role_default"
            ? "You are using the default layout for your role. Saving makes your own copy."
            : "No layout is saved yet."}
      </Banner>
      <Loaded q={q}>
        {() => (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Dashboard widgets</caption>
                <thead>
                  <tr className="border-b border-line text-xs uppercase text-ink/60">
                    <th className="p-2">Show</th>
                    <th className="p-2">Widget</th>
                    <th className="p-2">Column (0–11)</th>
                    <th className="p-2">Row</th>
                    <th className="p-2">Width</th>
                    <th className="p-2">Height</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.widget} className="border-b border-line">
                      <td className="p-2">
                        <input
                          type="checkbox"
                          className="h-5 w-5"
                          aria-label={`Show ${WIDGETS[p.widget] ?? p.widget}`}
                          checked={!p.hidden}
                          onChange={(e) => upd(p.widget, { hidden: !e.target.checked })}
                        />
                      </td>
                      <td className="p-2 font-medium">{WIDGETS[p.widget] ?? nice(p.widget)}</td>
                      {(["col", "row", "w", "h"] as const).map((k) => (
                        <td key={k} className="p-2">
                          <input
                            type="number"
                            aria-label={`${WIDGETS[p.widget]} ${k}`}
                            className="min-h-[44px] w-20 rounded border border-line px-2"
                            value={p[k]}
                            onChange={(e) =>
                              upd(p.widget, {
                                [k]: Math.trunc(Number(e.target.value)),
                              } as Partial<Place>)
                            }
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Section title="Preview of the grid">
              <div
                className="grid gap-1 rounded border border-line bg-cream p-2"
                style={{ gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gridAutoRows: "28px" }}
                aria-hidden
              >
                {rows
                  .filter(
                    (p) =>
                      !p.hidden && p.col >= 0 && p.col < 12 && p.w >= 1 && p.row >= 0 && p.h >= 1,
                  )
                  .map((p) => (
                    <div
                      key={p.widget}
                      className="overflow-hidden rounded bg-forest/80 px-1 text-xs text-white"
                      style={{
                        gridColumn: `${p.col + 1} / span ${Math.min(p.w, 12 - p.col)}`,
                        gridRow: `${p.row + 1} / span ${p.h}`,
                      }}
                    >
                      {WIDGETS[p.widget]}
                    </div>
                  ))}
              </div>
            </Section>
            {problem && (
              <p role="alert" className="text-sm text-red-700">
                Saving is off because: {problem}
              </p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Name of this layout" value={name} onChange={setName} max={60} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Go
                busy={act.busy}
                disabled={!!problem}
                onClick={() =>
                  void act.run(
                    D5.postLayout,
                    "POST",
                    { layout: body, name: name.trim() || undefined },
                    "Layout saved.",
                  )
                }
              >
                Save my layout
              </Go>
              <TwoStep
                label="Go back to the default"
                sure="Yes, remove my layout"
                danger
                onYes={() =>
                  void act.run(D5.postLayoutReset, "POST", {}, "Back to the default layout.")
                }
              />
            </div>
            {canSetDefault && (
              <Section title="Set this as the default for a whole role">
                <Select label="Role" value={role} onChange={setRole} options={ROLES} />
                <TwoStep
                  label="Use this layout as the role default"
                  sure={`Yes, change the default for ${nice(role)}`}
                  disabled={!!problem}
                  onYes={() =>
                    void act.run(
                      D5.postLayoutRoleDefault,
                      "POST",
                      { role, layout: body },
                      "Role default saved.",
                    )
                  }
                />
                {problem && <p className="text-xs text-ink/60">Off because: {problem}</p>}
              </Section>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}
