// A65 OVR — Institutional oversight. Real routes: GET /admin-overview/audit, GET /admin-overview/admin-actions, GET /admin-overview/admin-actions.csv,
// GET /analytics-compare/cohorts, /analytics-compare/courses, /analytics-compare/thresholds, GET|POST /governance/meetings, PATCH /governance/agenda-items/:id,
// GET /governance/examination-board/ratifications/:courseId, GET /governance/academic-board/ratifications/:studentId.
import { useState } from "react";
import { Loaded, useAction, useGet } from "../ui51";
import { Field, StatusPill, TwoStep, dayOnly, downloadFrom, stamp } from "../ui56";
import { Banner, Empty, Segmented, asArr, num, rec, str, type Rec } from "../ui57";
import { Go, Tally } from "../ui59";
import { FormCard, Select } from "../ui60";
import { AutoTable, Choose1, FactList, nice, useCourseList } from "../ui61";
import { Section } from "../ui62";
import { StudentFinder } from "../enr64/enrShared";
import type { StudentRow } from "../enr64/enrShared";
import { useProgrammes } from "../cmp64/MapPanels";
import { AO } from "./admin-overviewRoutes";
import { AC } from "./analytics-compareRoutes";
import { GV } from "./governanceRoutes";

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

export function AuditSearchPanel() {
  const [adminOnly, setAdminOnly] = useState("all");
  const [f, setF] = useState({ q: "", action: "", entityType: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const bad = f.from && f.to && f.to < f.from ? "The end date is before the start date." : "";
  const qs = new URLSearchParams({
    ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)),
    page: String(page),
    pageSize: "50",
  }).toString();
  const base = adminOnly === "admin" ? AO.getAdminActions : AO.getAudit;
  const q = useGet<unknown>(bad ? null : `${base}?${qs}`, [qs, adminOnly, bad]);
  const d = rec(q.data);
  const rows = rowsOf(d.rows);
  const pages = Math.max(1, Math.ceil(num(d.total) / 50));
  const set = (k: keyof typeof f) => (v: string) => {
    setF({ ...f, [k]: v });
    setPage(1);
  };
  return (
    <div className="space-y-3">
      <Segmented
        name="ovr-audit"
        value={adminOnly}
        onChange={(v) => {
          setAdminOnly(v);
          setPage(1);
        }}
        options={[
          { id: "all", label: "Everything" },
          { id: "admin", label: "Administrator actions only" },
        ]}
      />
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Search" value={f.q} onChange={set("q")} />
        <Field label="Action" value={f.action} onChange={set("action")} />
        <Field label="Kind of record" value={f.entityType} onChange={set("entityType")} />
        <Field label="From" type="date" value={f.from} onChange={set("from")} />
        <Field label="To" type="date" value={f.to} onChange={set("to")} />
      </div>
      {bad && (
        <p role="alert" className="text-xs text-red-700">
          {bad}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink/70">{num(d.total)} entries</span>
        {adminOnly === "admin" && (
          <Go
            quiet
            onClick={() =>
              void downloadFrom(`${AO.getAdminActionsCsv}?${qs}`, "administrator-actions")
            }
          >
            Download as a spreadsheet
          </Go>
        )}
      </div>
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No entry matches.</Empty>
          ) : (
            <ul className="space-y-1 text-xs">
              {rows.map((r) => (
                <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                  <span className="font-medium">{nice(str(r.action))}</span> ·{" "}
                  {str(r.userEmail ?? rec(r.user).email ?? r.userId)} · {str(r.entityType)}{" "}
                  {str(r.entityId).slice(0, 8)} · {stamp(str(r.createdAt))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <div className="flex items-center gap-2">
        <Go quiet disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </Go>
        <span className="text-sm">
          Page {page} of {pages}
        </span>
        <Go quiet disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </Go>
      </div>
    </div>
  );
}

export function CompareGroupsPanel() {
  const progs = useProgrammes();
  const [view, setView] = useState("cohorts");
  const [prog, setProg] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const thr = useGet<unknown>(AC.getThresholds);
  const bad = from && to && to < from ? "The end date is before the start date." : "";
  const qs = [prog && `programmeId=${prog}`, from && `from=${from}`, to && `to=${to}`]
    .filter(Boolean)
    .join("&");
  const q = useGet<unknown>(
    bad ? null : `${view === "cohorts" ? AC.getCohorts : AC.getCourses}${qs ? `?${qs}` : ""}`,
    [view, qs, bad],
  );
  const d = rec(q.data);
  const groups = rowsOf(d.groups);
  const t = rec(thr.data);
  return (
    <div className="space-y-3">
      <Banner>
        Groups with too few learners are hidden so no one can be identified
        {num(t.minGroupSize) ? ` (fewer than ${num(t.minGroupSize)})` : ""}. Comparing groups is for
        finding where to help, not for ranking people.
      </Banner>
      <Segmented
        name="ovr-cmp"
        value={view}
        onChange={setView}
        options={[
          { id: "cohorts", label: "Intakes" },
          { id: "courses", label: "Courses" },
        ]}
      />
      <div className="grid gap-2 sm:grid-cols-3">
        <Choose1
          label="Programme"
          value={prog}
          onChange={setProg}
          options={progs.options}
          none="All programmes"
        />
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
      </div>
      {bad && (
        <p role="alert" className="text-xs text-red-700">
          {bad}
        </p>
      )}
      <Loaded q={q}>
        {() => (
          <div className="space-y-2">
            <Tally
              items={[
                { k: "Groups shown", v: groups.length },
                {
                  k: "Hidden (too small)",
                  v: Array.isArray(d.hiddenSmallGroups)
                    ? d.hiddenSmallGroups.length
                    : num(d.hiddenSmallGroups),
                },
              ]}
            />
            {groups.length === 0 ? (
              <Empty>Nothing to compare for this period.</Empty>
            ) : (
              <AutoTable rows={groups} caption="Comparison" skip={["id"]} />
            )}
            {d.spread != null && <FactList data={d.spread} title="How far apart the groups are" />}
          </div>
        )}
      </Loaded>
    </div>
  );
}

const COMMITTEES = ["Board", "Academic Board", "QA Committee", "Examination Board"].map((c) => ({
  id: c,
  label: c,
}));
const RES = [
  { id: "resolved", label: "Resolved" },
  { id: "deferred", label: "Deferred" },
  { id: "open", label: "Keep open" },
];
export function MeetingsPanel() {
  const [n, setN] = useState(0);
  const q = useGet<unknown>(GV.getMeetings, [n]);
  const act = useAction(() => setN((x) => x + 1));
  const [f, setF] = useState({ committee: "Academic Board", title: "", when: "" });
  const [items, setItems] = useState<string[]>([""]);
  const [open, setOpen] = useState("");
  const [r, setR] = useState({ resolution: "", status: "resolved", owner: "", due: "" });
  const rows = rowsOf(q.data, "items", "meetings");
  const agenda = items.map((s) => s.trim()).filter(Boolean);
  const problem =
    f.title.trim().length < 2
      ? "Give the meeting a title."
      : !f.when
        ? "Choose the date and time."
        : "";
  const rBad = r.resolution.trim().length < 2 ? "Write the resolution." : "";
  return (
    <div className="space-y-4">
      <Status act={act} />
      <Loaded q={q}>
        {() =>
          rows.length === 0 ? (
            <Empty>No meeting yet.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((m) => (
                <li key={str(m.id)} className="rounded border border-line bg-white p-3 text-sm">
                  <div className="font-medium">
                    {str(m.title)}{" "}
                    <span className="text-xs font-normal text-ink/60">
                      {str(m.committee)} · {stamp(str(m.scheduledAt))}
                    </span>
                  </div>
                  <ul className="mt-2 space-y-1">
                    {rowsOf(m.agendaItems).map((a) => (
                      <li key={str(a.id)} className="rounded bg-cream p-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>{str(a.title ?? a.topic)}</span>
                          <span className="flex items-center gap-2">
                            <StatusPill status={str(a.status) || "open"} />
                            {open !== str(a.id) && (
                              <Go
                                quiet
                                onClick={() => {
                                  setOpen(str(a.id));
                                  setR({
                                    resolution: str(a.resolution),
                                    status: "resolved",
                                    owner: "",
                                    due: "",
                                  });
                                }}
                              >
                                Record the outcome
                              </Go>
                            )}
                          </span>
                        </div>
                        {str(a.resolution) && (
                          <p className="text-xs">Resolution: {str(a.resolution)}</p>
                        )}
                        {open === str(a.id) && (
                          <div className="mt-2 space-y-2">
                            <Field
                              label="Resolution"
                              value={r.resolution}
                              onChange={(v) => setR({ ...r, resolution: v })}
                              area
                            />
                            <Select
                              label="Status"
                              value={r.status}
                              onChange={(v) => setR({ ...r, status: v })}
                              options={RES}
                            />
                            <Field
                              label="Who must act (optional)"
                              value={r.owner}
                              onChange={(v) => setR({ ...r, owner: v })}
                            />
                            <Field
                              label="Action due (optional)"
                              type="date"
                              value={r.due}
                              onChange={(v) => setR({ ...r, due: v })}
                            />
                            {rBad && (
                              <p className="text-xs text-ink/60">Saving is off because: {rBad}</p>
                            )}
                            <div className="flex gap-2">
                              <Go
                                busy={act.busy}
                                disabled={!!rBad}
                                onClick={async () => {
                                  if (
                                    await act.run(
                                      GV.patchAgendaItems(str(a.id)),
                                      "PATCH",
                                      {
                                        resolution: r.resolution.trim(),
                                        status: r.status,
                                        actionOwner: r.owner.trim() || undefined,
                                        actionDueDate: r.due
                                          ? new Date(`${r.due}T00:00:00`).toISOString()
                                          : undefined,
                                      },
                                      "Outcome recorded.",
                                    )
                                  )
                                    setOpen("");
                                }}
                              >
                                Save
                              </Go>
                              <Go quiet onClick={() => setOpen("")}>
                                Cancel
                              </Go>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <FormCard
        title="Schedule a meeting"
        submit="Schedule it"
        busy={act.busy}
        disabled={!!problem}
        onSubmit={async () => {
          if (
            await act.run(
              GV.postMeetings,
              "POST",
              {
                committee: f.committee,
                title: f.title.trim(),
                scheduledAt: new Date(f.when).toISOString(),
                agendaItems: agenda,
              },
              "Meeting scheduled.",
            )
          ) {
            setF({ committee: "Academic Board", title: "", when: "" });
            setItems([""]);
          }
        }}
      >
        {problem && <p className="text-xs text-ink/60">Scheduling is off because: {problem}</p>}
        <Select
          label="Committee"
          value={f.committee}
          onChange={(v) => setF({ ...f, committee: v })}
          options={COMMITTEES}
        />
        <Field label="Title" value={f.title} onChange={(v) => setF({ ...f, title: v })} max={200} />
        <Field
          label="Date and time"
          type="datetime-local"
          value={f.when}
          onChange={(v) => setF({ ...f, when: v })}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Agenda</legend>
          {items.map((it, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex-1">
                <Field
                  label={`Item ${i + 1}`}
                  value={it}
                  onChange={(v) => setItems(items.map((x, j) => (j === i ? v : x)))}
                />
              </div>
              {items.length > 1 && (
                <TwoStep
                  label="Remove"
                  sure="Yes"
                  danger
                  onYes={() => setItems(items.filter((_, j) => j !== i))}
                />
              )}
            </div>
          ))}
          <Go quiet onClick={() => setItems([...items, ""])}>
            Add an agenda item
          </Go>
        </fieldset>
      </FormCard>
    </div>
  );
}

export function RatificationsPanel() {
  const courses = useCourseList();
  const [course, setCourse] = useState("");
  const [stu, setStu] = useState<StudentRow | null>(null);
  const exam = useGet<unknown>(course ? GV.getExaminationBoardRatifications(course) : null, [
    course,
  ]);
  const acad = useGet<unknown>(stu ? GV.getAcademicBoardRatifications(stu.id) : null, [stu?.id]);
  const er = rowsOf(exam.data),
    ar = rowsOf(acad.data);
  return (
    <div className="space-y-5">
      <Section title="Examination board: results ratified for a course">
        <Choose1
          label="Course"
          value={course}
          onChange={setCourse}
          options={courses.options}
          none="Choose a course…"
          wide
        />
        {course && (
          <Loaded q={exam}>
            {() =>
              er.length === 0 ? (
                <Empty>No ratification for this course.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {er.map((r) => (
                    <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                      {str(rec(r.meeting).title)} · {dayOnly(str(r.ratifiedAt))}{" "}
                      <StatusPill status={str(r.decision ?? r.status) || "Ratified"} />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </Section>
      <Section title="Academic board: graduation decisions for a learner">
        <StudentFinder value={stu} onChange={setStu} />
        {stu && (
          <Loaded q={acad}>
            {() =>
              ar.length === 0 ? (
                <Empty>No ratification for this learner.</Empty>
              ) : (
                <ul className="space-y-1 text-sm">
                  {ar.map((r) => (
                    <li key={str(r.id)} className="rounded border border-line bg-white p-2">
                      {str(rec(r.meeting).title)} · {dayOnly(str(r.ratifiedAt))}{" "}
                      <StatusPill status={str(r.decision ?? r.status) || "Ratified"} />
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </Section>
    </div>
  );
}
