// A56 — the trainer's reading list desk: build a reading list for a course (required / recommended / further, by week), publish it,
// see which learners are behind on required reading and nudge them, and recommend one extra title with a reason.
// Real routes (under /registry-lib): GET|POST /course-lists, GET /course-lists/:id, POST /course-lists/:id/items, POST /course-lists/:id/items/remove, POST /course-lists/:id/publish,
// GET /course-lists/:id/completion?week=, POST /course-lists/:id/nudge, POST /recommend-to-course, GET /my-recommendations-given, GET /resources/:id/usefulness. Search uses GET /library?q=.
// Replaces generated forms for LIB021 course lists, LIB022 trainer recommendations, LIB044 completion, LIB030 usefulness.
import { useEffect, useState } from "react";
import PortalShell from "../../components/portal/PortalShell";
import { Badge, PortalSection } from "../../components/portal/Primitives";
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
  StatusPill,
  TwoStep,
  plural,
  stamp,
  useCall,
  useTrainerCourseOptions,
} from "../../components/portal/ui56";
import { Pick, type Rec } from "../../components/portal/ui52";
import { useCurrentUserName } from "../../lib/api";
import { trainerLinks as links } from "./trainerLinks";

const B = "/registry-lib";
type ListRow = { id: string; title: string; courseId: string; status: string; createdAt: string };
type Item = {
  resourceId: string;
  priority: string;
  weekNo: number | null;
  note: string | null;
  resource: { id: string; title: string; author?: string | null; type?: string } | null;
};
type ListWith = { list: ListRow; items: Item[] };
type Found = { id: string; title: string; author?: string | null; type?: string };
type CompRow = {
  studentId: string;
  name: string;
  total: number;
  done: number;
  required: number;
  requiredDone: number;
  percent: number;
  requiredPercent: number;
  behindOn: number;
};
type Completion = { listId: string; learners: number; averagePercent: number; rows: CompRow[] };
type Given = {
  id: string;
  resourceId: string;
  courseId?: string;
  reason?: string;
  priority?: string;
  weekNo?: number | null;
  createdAt?: string;
} & Rec;
type Usefulness = {
  ratings?: number;
  average?: number | null;
  helpfulPercent?: number | null;
} & Rec;

const TABS = [
  { id: "build", label: "Build a list" },
  { id: "progress", label: "Who is behind" },
  { id: "recommend", label: "Recommend a title" },
];
const PRIORITIES = [
  { id: "required", label: "Must read" },
  { id: "recommended", label: "Recommended" },
  { id: "further", label: "Further reading" },
];

function Search({ onPick, picked }: { onPick: (r: Found) => void; picked?: Found | null }) {
  const [text, setText] = useState("");
  const call = useCall<Found[]>();
  return (
    <div className="space-y-2">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void call.call(`/library?q=${encodeURIComponent(text.trim())}`, "GET");
        }}
      >
        <div className="min-w-[14rem] flex-1">
          <Field label="Find in the library" value={text} onChange={setText} max={200} />
        </div>
        <button className="btn-secondary disabled:opacity-50" disabled={call.busy || !text.trim()}>
          Search
        </button>
      </form>
      <Notice err={call.err} />
      {picked && (
        <p className="text-sm">
          Chosen: <strong>{picked.title}</strong>
        </p>
      )}
      {call.data &&
        (call.data.length === 0 ? (
          <p className="text-sm text-ink/70">Nothing found.</p>
        ) : (
          <ul className="max-h-56 divide-y divide-line overflow-y-auto border border-line bg-white text-sm">
            {call.data.slice(0, 30).map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="w-full px-3 py-1.5 text-left hover:bg-cream"
                  onClick={() => onPick(r)}
                >
                  {r.title}
                  {r.author ? <span className="text-xs text-ink/60"> · {r.author}</span> : null}
                  {r.type ? <span className="text-xs text-ink/50"> · {r.type}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function Rating({ resourceId }: { resourceId: string }) {
  const q = useGet<Usefulness>(`${B}/resources/${resourceId}/usefulness`, [resourceId]);
  if (!q.data || !q.data.ratings) return null;
  return (
    <span className="text-xs text-ink/60">
      Learners rate it {q.data.average ?? "—"} out of 5 ({plural(q.data.ratings, "rating")})
    </span>
  );
}

/* ---------- build ---------- */
function ListEditor({ listId, onChanged }: { listId: string; onChanged: () => void }) {
  const q = useGet<ListWith>(`${B}/course-lists/${listId}`, [listId]);
  const [res, setRes] = useState<Found | null>(null);
  const [priority, setPriority] = useState("recommended");
  const [week, setWeek] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    q.reload();
    onChanged();
  });
  const weekNo = week === "" ? null : Number(week);
  const weekBad = weekNo !== null && (!Number.isInteger(weekNo) || weekNo < 1 || weekNo > 52);
  return (
    <Loaded q={q}>
      {(d) => {
        const required = d.items.filter((i) => i.priority === "required").length;
        const published = d.list.status === "published";
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg">{d.list.title}</h2>
                <StatusPill status={published ? "ok published" : "draft"} />
              </div>
              {published ? (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={act.busy}
                  onClick={() =>
                    act.run(
                      `${B}/course-lists/${listId}/publish`,
                      "POST",
                      { publish: false },
                      "Back to draft. Learners no longer see it.",
                    )
                  }
                >
                  Take back to draft
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary disabled:opacity-50"
                  disabled={act.busy || required === 0}
                  onClick={() =>
                    act.run(
                      `${B}/course-lists/${listId}/publish`,
                      "POST",
                      { publish: true },
                      "Published. Learners were told.",
                    )
                  }
                >
                  Publish to learners
                </button>
              )}
            </div>
            {!published && required === 0 && (
              <p className="text-sm text-amber-800">
                Add at least one “must read” item before you publish.
              </p>
            )}
            <FigureRow>
              <Figure label="Items" value={d.items.length} />
              <Figure label="Must read" value={required} />
              <Figure
                label="Weeks covered"
                value={new Set(d.items.map((i) => i.weekNo).filter(Boolean)).size}
              />
            </FigureRow>
            <Card title="Add a title">
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (
                    res &&
                    (await act.run(
                      `${B}/course-lists/${listId}/items`,
                      "POST",
                      { resourceId: res.id, priority, weekNo, note: note.trim() || null },
                      published ? "Added. Learners were told." : "Added.",
                    ))
                  ) {
                    setRes(null);
                    setNote("");
                    setWeek("");
                  }
                }}
              >
                <Search picked={res} onPick={setRes} />
                <div className="grid gap-3 md:grid-cols-3">
                  <Pick
                    label="How important"
                    value={priority}
                    onChange={(v) => setPriority(v || "recommended")}
                    options={PRIORITIES}
                    none="Choose…"
                  />
                  <Field
                    label="For week (optional)"
                    type="number"
                    value={week}
                    onChange={setWeek}
                    hint="1 to 52"
                  />
                  <Field
                    label="Note to learners (optional)"
                    value={note}
                    onChange={setNote}
                    max={300}
                  />
                </div>
                <button
                  className="btn-primary disabled:opacity-50"
                  disabled={act.busy || !res || weekBad}
                >
                  Add to the list
                </button>
                <Notice msg={act.msg} err={act.err} />
              </form>
            </Card>
            {d.items.length === 0 ? (
              <EmptyState title="This list is empty" />
            ) : (
              <ul className="divide-y divide-line border border-line bg-white">
                {d.items.map((i) => (
                  <li
                    key={i.resourceId}
                    className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {i.resource?.title ?? "Removed resource"}
                        </span>
                        <Badge tone={i.priority === "required" ? "danger" : "neutral"}>
                          {PRIORITIES.find((p) => p.id === i.priority)?.label ?? i.priority}
                        </Badge>
                        {i.weekNo ? (
                          <span className="text-xs text-ink/60">Week {i.weekNo}</span>
                        ) : null}
                      </div>
                      {i.resource?.author && (
                        <p className="text-xs text-ink/60">{i.resource.author}</p>
                      )}
                      {i.note && <p className="text-xs italic text-ink/70">{i.note}</p>}
                      <Rating resourceId={i.resourceId} />
                    </div>
                    <TwoStep
                      label="Remove"
                      sure="Yes, remove"
                      onYes={() =>
                        void act.run(
                          `${B}/course-lists/${listId}/items/remove`,
                          "POST",
                          { resourceId: i.resourceId },
                          "Removed.",
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

function Build({ courseId }: { courseId: string }) {
  const lists = useGet<ListRow[]>(courseId ? `${B}/course-lists?courseId=${courseId}` : null, [
    courseId,
  ]);
  const [pick, setPick] = useState("");
  const [title, setTitle] = useState("");
  const create = useCall<ListRow>();
  useEffect(() => {
    setPick("");
  }, [courseId]);
  useEffect(() => {
    if (!pick && lists.data?.length) setPick(lists.data[0].id);
  }, [lists.data, pick]);
  return (
    <div className="space-y-4">
      <Card title="Reading lists for this course">
        <Loaded q={lists}>
          {(rows) => (
            <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
              {rows.length > 0 ? (
                <Pick
                  label="Open a list"
                  value={pick}
                  onChange={setPick}
                  options={rows.map((r) => ({ id: r.id, label: `${r.title} (${r.status})` }))}
                  none="Choose…"
                />
              ) : (
                <p className="text-sm text-ink/70">No list yet for this course.</p>
              )}
            </div>
          )}
        </Loaded>
        <form
          className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const made = await create.call(`${B}/course-lists`, "POST", {
              courseId,
              title: title.trim(),
            });
            if (made) {
              setTitle("");
              lists.reload();
              setPick(made.id);
            }
          }}
        >
          <div className="min-w-[14rem] flex-1">
            <Field
              label="Start a new list"
              value={title}
              onChange={setTitle}
              max={120}
              placeholder="e.g. Term 1 reading"
            />
          </div>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={create.busy || !title.trim()}
          >
            Create list
          </button>
        </form>
        <Notice err={create.err} />
      </Card>
      {pick && <ListEditor key={pick} listId={pick} onChanged={lists.reload} />}
    </div>
  );
}

/* ---------- who is behind ---------- */
function Progress({ courseId }: { courseId: string }) {
  const lists = useGet<ListRow[]>(courseId ? `${B}/course-lists?courseId=${courseId}` : null, [
    courseId,
  ]);
  const [pick, setPick] = useState("");
  const [week, setWeek] = useState("1");
  const published = (lists.data ?? []).filter((l) => l.status === "published");
  useEffect(() => {
    setPick(published[0]?.id ?? "");
  }, [lists.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const w = Number(week);
  const comp = useGet<Completion>(
    pick ? `${B}/course-lists/${pick}/completion?week=${w > 0 ? w : 0}` : null,
    [pick, w],
  );
  const act = useAction(comp.reload);
  return (
    <div className="space-y-4">
      <Loaded q={lists}>
        {() =>
          published.length === 0 ? (
            <EmptyState
              title="No published list"
              hint="Publish a list first. Learners only see published lists."
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              <Pick
                label="List"
                value={pick}
                onChange={setPick}
                options={published.map((l) => ({ id: l.id, label: l.title }))}
                none="Choose…"
              />
              <Field
                label="Which week of the course is it now?"
                type="number"
                value={week}
                onChange={setWeek}
                hint="Learners are behind if required items from earlier weeks are not finished."
              />
            </div>
          )
        }
      </Loaded>
      {pick && (
        <Loaded q={comp}>
          {(c) => {
            const behind = c.rows.filter((r) => r.behindOn > 0);
            return (
              <>
                <FigureRow>
                  <Figure label="Learners" value={c.learners} />
                  <Figure label="Average finished" value={`${c.averagePercent}%`} />
                  <Figure
                    label="Behind on required"
                    value={behind.length}
                    tone={behind.length ? "warn" : "ok"}
                  />
                </FigureRow>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className="btn-primary disabled:opacity-50"
                    disabled={act.busy || behind.length === 0 || !(w >= 1 && w <= 52)}
                    onClick={() =>
                      act.run(
                        `${B}/course-lists/${pick}/nudge`,
                        "POST",
                        { week: w },
                        `Reminder sent to ${plural(behind.length, "learner")}.`,
                      )
                    }
                  >
                    Remind {plural(behind.length, "learner")} who are behind
                  </button>
                  <Notice msg={act.msg} err={act.err} />
                </div>
                {c.rows.length === 0 ? (
                  <EmptyState
                    title="No learners enrolled"
                    hint="Enrolled learners will appear here before you share a reading list."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-line text-xs text-ink/60">
                          <th className="pb-2 pr-3">Learner</th>
                          <th className="pb-2 pr-3">Must read</th>
                          <th className="pb-2 pr-3">All items</th>
                          <th className="pb-2">Behind</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {c.rows.map((r) => (
                          <tr key={r.studentId}>
                            <td className="py-1.5 pr-3">{r.name}</td>
                            <td className="py-1.5 pr-3">
                              <div className="flex items-center gap-2">
                                <div className="w-24">
                                  <Meter
                                    value={r.requiredPercent}
                                    label={`${r.name} required: ${r.requiredPercent}%`}
                                    tone={r.requiredPercent < 50 ? "warn" : "ok"}
                                  />
                                </div>
                                {r.requiredDone}/{r.required}
                              </div>
                            </td>
                            <td className="py-1.5 pr-3">
                              {r.done}/{r.total}
                            </td>
                            <td className="py-1.5">
                              {r.behindOn > 0 ? (
                                <Badge tone="warn">{r.behindOn} overdue</Badge>
                              ) : (
                                <span className="text-xs text-ink/50">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <Card title="How far the class has got">
                  <BarList
                    items={c.rows.map((r) => ({ label: r.name, value: r.percent }))}
                    total={100}
                  />
                </Card>
              </>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}

/* ---------- recommend ---------- */
function Recommend({ courseId }: { courseId: string }) {
  const given = useGet<Given[]>(`${B}/my-recommendations-given?courseId=${courseId}`, [courseId]);
  const [res, setRes] = useState<Found | null>(null);
  const [reason, setReason] = useState("");
  const [priority, setPriority] = useState("recommended");
  const [week, setWeek] = useState("");
  const act = useAction(given.reload);
  const weekNo = week === "" ? null : Number(week);
  const weekBad = weekNo !== null && (!Number.isInteger(weekNo) || weekNo < 1 || weekNo > 52);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Recommend a title to this course">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              res &&
              (await act.run(
                `${B}/recommend-to-course`,
                "POST",
                { courseId, resourceId: res.id, reason: reason.trim(), priority, weekNo },
                "Recommended. It is on the course's list.",
              ))
            ) {
              setRes(null);
              setReason("");
              setWeek("");
            }
          }}
        >
          <Search picked={res} onPick={setRes} />
          <Field
            label="Why should learners read it?"
            value={reason}
            onChange={setReason}
            area
            rows={2}
            max={300}
            required
          />
          <div className="grid gap-3 md:grid-cols-2">
            <Pick
              label="How important"
              value={priority}
              onChange={(v) => setPriority(v || "recommended")}
              options={PRIORITIES}
              none="Choose…"
            />
            <Field label="For week (optional)" type="number" value={week} onChange={setWeek} />
          </div>
          <button
            className="btn-primary disabled:opacity-50"
            disabled={act.busy || !res || reason.trim().length < 3 || weekBad}
          >
            Recommend
          </button>
          <Notice msg={act.msg} err={act.err} />
        </form>
      </Card>
      <Card title="What you have recommended">
        <Loaded q={given}>
          {(rows) =>
            rows.length === 0 ? (
              <p className="text-sm text-ink/70">Nothing yet for this course.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {rows.map((r) => (
                  <li key={r.id} className="py-2">
                    <p>{r.reason ?? "Recommended"}</p>
                    <p className="text-xs text-ink/60">
                      {r.priority ? `${r.priority} · ` : ""}
                      {r.weekNo ? `week ${r.weekNo} · ` : ""}
                      {stamp(r.createdAt)}
                    </p>
                    <Rating resourceId={r.resourceId} />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Card>
    </div>
  );
}

export default function TrainerReadingLists() {
  const userName = useCurrentUserName();
  const { options, busy } = useTrainerCourseOptions();
  const [courseId, setCourseId] = useState("");
  const [tab, setTab] = useState("build");
  useEffect(() => {
    if (!courseId && options.length) setCourseId(options[0].id);
  }, [options, courseId]);
  return (
    <PortalShell role="Trainer portal" links={links} userName={userName}>
      <h1 className="font-display text-2xl">Reading lists</h1>
      <p className="mt-1 max-w-2xl text-sm text-ink/70">
        Choose what your learners read, week by week. See who is falling behind on the must-read
        items and send a reminder.
      </p>
      <div className="mt-4">
        <PortalSection title="Course">
          {busy ? (
            <p className="text-sm text-ink/70">Loading your courses…</p>
          ) : options.length === 0 ? (
            <EmptyState title="You are not teaching any course yet" />
          ) : (
            <div className="space-y-4">
              <div className="max-w-md">
                <CourseSelect options={options} value={courseId} onChange={setCourseId} />
              </div>
              {courseId && (
                <>
                  <Tabs tabs={TABS} value={tab} onChange={setTab} label="Reading list sections" />
                  <TabPanel id={tab}>
                    {tab === "build" && <Build key={courseId} courseId={courseId} />}
                    {tab === "progress" && <Progress key={courseId} courseId={courseId} />}
                    {tab === "recommend" && <Recommend key={courseId} courseId={courseId} />}
                  </TabPanel>
                </>
              )}
            </div>
          )}
        </PortalSection>
      </div>
      <RelatedTools area="trainerReadingLists" />
    </PortalShell>
  );
}
