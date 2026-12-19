// B3 DIR-017 — department appraisal aggregates (small groups hidden) and the staff training plan.
// Routes called: GET /registry-b3-executive/staff-performance{,/options}, /training, /training/mine, /people; POST /training, /training/:id/move
import { useState } from "react";
import { Loaded, Notice, Tabs, TabPanel, useAction, useGet, when, words } from "../ui51";
import { Card, Chip, Field, Figure, FigureRow } from "../ui56";
import { Banner, DataTable, Empty, Hint, PageHeader, ToneBadge } from "../ui57";
import { StaffPicker, type Person } from "../b2hr/hrShared";
import { ActionButton, DateBox, SelectField } from "../b3shared";

const BASE = "/registry-b3-executive";
type Opt = { themes: { id: string; label: string }[]; sources: { id: string; label: string }[] };
type Agg = {
  cycles: { id: string; name: string; status: string }[];
  cycle: { id: string; name: string } | null;
  departments: {
    department: string;
    appraised: number | string;
    meanScore: number | string;
    strongPct: number | string;
    weakPct: number | string;
    hidden: boolean;
  }[];
  spread: { rating: string; count: number | string }[] | null;
  coverage: { eligible: number; finalised: number };
};
type Plan = {
  themes: { theme: string; label: string; open: number; done: number }[];
  rows: {
    id: string;
    staff: string;
    department: string | null;
    title: string;
    theme: string;
    source: string;
    owner: string;
    status: string;
    dueDate: string;
    overdue: boolean;
    note: string | null;
  }[];
};

export default function ExecStaffPerformanceScreen() {
  const [tab, setTab] = useState("agg");
  const opts = useGet<Opt>(`${BASE}/staff-performance/options`);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff performance and training"
        intro="Appraisal results are shown by department only, and departments with fewer than 5 finalised appraisals are hidden so no individual can be picked out. The training plan names people, because it is the follow-up."
      />
      <Tabs
        label="Staff performance"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "agg", label: "By department" },
          { id: "plan", label: "Training plan" },
          { id: "add", label: "Plan training" },
          { id: "mine", label: "My training" },
        ]}
      />
      <Loaded q={opts}>
        {(o) => (
          <>
            {tab === "agg" && (
              <TabPanel id="agg">
                <Aggregates />
              </TabPanel>
            )}
            {tab === "plan" && (
              <TabPanel id="plan">
                <PlanView opts={o} />
              </TabPanel>
            )}
            {tab === "add" && (
              <TabPanel id="add">
                <AddPlan opts={o} />
              </TabPanel>
            )}
            {tab === "mine" && (
              <TabPanel id="mine">
                <Mine />
              </TabPanel>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

function Aggregates() {
  const [cycle, setCycle] = useState("");
  const q = useGet<Agg>(`${BASE}/staff-performance${cycle ? `?cycleId=${cycle}` : ""}`, [cycle]);
  return (
    <Loaded q={q} empty={<Empty>No appraisal cycle exists.</Empty>}>
      {(a) =>
        !a.cycle ? (
          <Empty>No appraisal cycle exists yet.</Empty>
        ) : (
          <>
            <SelectField
              label="Appraisal cycle"
              value={cycle || a.cycle.id}
              onChange={setCycle}
              options={a.cycles.map((c) => ({ id: c.id, label: `${c.name} (${c.status})` }))}
            />
            <FigureRow>
              <Figure label="Appraisals in the cycle" value={a.coverage.eligible} />
              <Figure label="Finalised" value={a.coverage.finalised} />
            </FigureRow>
            {a.spread ? (
              <Card title="Ratings across the institution">
                <ul className="grid gap-2 sm:grid-cols-5">
                  {a.spread.map((s) => (
                    <li key={s.rating} className="border p-2 text-center">
                      <span className="block text-xs text-ink/65">{words(s.rating)}</span>
                      <span className="text-lg font-semibold">{s.count}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : (
              <Banner tone="neutral" title="Too few finalised appraisals">
                Ratings are shown once at least 5 are finalised.
              </Banner>
            )}
            <DataTable
              caption="Appraisals by department"
              rows={a.departments}
              rowKey={(d) => d.department}
              empty="No finalised appraisals."
              columns={[
                {
                  key: "d",
                  head: "Department",
                  cell: (d) => d.department,
                  sort: (d) => d.department,
                },
                { key: "a", head: "Appraised", cell: (d) => d.appraised, align: "right" },
                { key: "m", head: "Mean score", cell: (d) => d.meanScore, align: "right" },
                {
                  key: "s",
                  head: "Strong",
                  cell: (d) => (typeof d.strongPct === "number" ? `${d.strongPct}%` : d.strongPct),
                  align: "right",
                },
                {
                  key: "w",
                  head: "Needs support",
                  cell: (d) => (typeof d.weakPct === "number" ? `${d.weakPct}%` : d.weakPct),
                  align: "right",
                },
              ]}
            />
            <Hint>
              Strong means outstanding or exceeds expectations. Needs support means needs
              improvement or unsatisfactory.
            </Hint>
          </>
        )
      }
    </Loaded>
  );
}

function PlanView({ opts }: { opts: Opt }) {
  const [status, setStatus] = useState("open");
  const q = useGet<Plan>(`${BASE}/training?status=${status}`, [status]);
  const act = useAction(q.reload);
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {[
          ["open", "Open"],
          ["done", "Done"],
          ["cancelled", "Cancelled"],
          ["all", "All"],
        ].map(([id, l]) => (
          <Chip key={id} on={status === id} onClick={() => setStatus(id)}>
            {l}
          </Chip>
        ))}
      </div>
      <Notice msg={act.msg} err={act.err} />
      <Loaded q={q} empty={<Empty>Nothing planned.</Empty>}>
        {(p) => (
          <>
            <Card title="Where effort is going">
              <ul className="grid gap-2 sm:grid-cols-4">
                {p.themes
                  .filter((t) => t.open || t.done)
                  .map((t) => (
                    <li key={t.theme} className="border p-2 text-sm">
                      <strong>{t.label}</strong>
                      <br />
                      {t.open} open · {t.done} done
                    </li>
                  ))}
              </ul>
            </Card>
            <DataTable
              caption="Training plan"
              rows={p.rows}
              rowKey={(r) => r.id}
              empty="Nothing planned."
              columns={[
                {
                  key: "s",
                  head: "Staff member",
                  cell: (r) => `${r.staff}${r.department ? ` (${r.department})` : ""}`,
                  sort: (r) => r.staff,
                },
                {
                  key: "t",
                  head: "Training",
                  cell: (r) => (
                    <span>
                      {r.title}
                      <span className="block text-xs text-ink/65">
                        {opts.themes.find((x) => x.id === r.theme)?.label} ·{" "}
                        {opts.sources.find((x) => x.id === r.source)?.label}
                      </span>
                    </span>
                  ),
                },
                {
                  key: "d",
                  head: "Due",
                  cell: (r) => (
                    <span>
                      {when(r.dueDate)} {r.overdue && <ToneBadge text="Overdue" tone="danger" />}
                    </span>
                  ),
                  sort: (r) => r.dueDate,
                },
                { key: "st", head: "Status", cell: (r) => words(r.status) },
                {
                  key: "m",
                  head: "",
                  cell: (r) =>
                    r.status === "planned" || r.status === "in_progress" ? (
                      <span className="flex gap-2">
                        {r.status === "planned" && (
                          <ActionButton
                            kind="plain"
                            onClick={() =>
                              void act.run(
                                `${BASE}/training/${r.id}/move`,
                                "POST",
                                { to: "in_progress" },
                                "Started.",
                              )
                            }
                          >
                            Start
                          </ActionButton>
                        )}
                        <ActionButton
                          kind="plain"
                          onClick={() =>
                            void act.run(
                              `${BASE}/training/${r.id}/move`,
                              "POST",
                              { to: "done" },
                              "Marked done.",
                            )
                          }
                        >
                          Done
                        </ActionButton>
                      </span>
                    ) : null,
                },
              ]}
            />
          </>
        )}
      </Loaded>
    </>
  );
}

function AddPlan({ opts }: { opts: Opt }) {
  const [who, setWho] = useState<Person | null>(null);
  const [owner, setOwner] = useState<Person | null>(null);
  const [title, setTitle] = useState("");
  const [theme, setTheme] = useState("");
  const [source, setSource] = useState("appraisal");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const act = useAction(() => {
    setWho(null);
    setTitle("");
    setNote("");
    setDue("");
  });
  const why = !who
    ? "Choose the staff member."
    : title.trim().length < 5
      ? "Describe the training."
      : !theme
        ? "Choose a theme."
        : !owner
          ? "Choose who is responsible."
          : !due
            ? "Choose a due date."
            : "";
  return (
    <Card title="Plan training">
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium">Staff member {who ? `: ${who.name}` : ""}</p>
          <StaffPicker base={BASE} picked={who?.id} onPick={setWho} />
        </div>
        <Field label="Training" value={title} onChange={setTitle} max={200} />
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label="Theme"
            value={theme}
            onChange={setTheme}
            blank="Choose…"
            options={opts.themes}
          />
          <SelectField label="Why" value={source} onChange={setSource} options={opts.sources} />
          <DateBox label="Due on" value={due} onChange={setDue} />
        </div>
        <div>
          <p className="text-sm font-medium">
            Responsible for follow-up {owner ? `: ${owner.name}` : ""}
          </p>
          <StaffPicker base={BASE} picked={owner?.id} onPick={setOwner} />
        </div>
        <Field label="Note (optional)" value={note} onChange={setNote} max={500} />
        <ActionButton
          busy={act.busy}
          disabled={!!why}
          why={why}
          onClick={() =>
            void act.run(
              `${BASE}/training`,
              "POST",
              {
                staffUserId: who?.id,
                title,
                theme,
                source,
                ownerId: owner?.id,
                dueDate: due,
                note: note || undefined,
              },
              "Planned. The staff member and owner have been told.",
            )
          }
        >
          Add to plan
        </ActionButton>
        <Notice msg={act.msg} err={act.err} />
      </div>
    </Card>
  );
}

function Mine() {
  const q = useGet<
    {
      id: string;
      title: string;
      theme: string;
      status: string;
      dueDate: string;
      note: string | null;
    }[]
  >(`${BASE}/training/mine`);
  const act = useAction(q.reload);
  return (
    <Loaded q={q} empty={<Empty>No training is planned for you.</Empty>}>
      {(rows) => (
        <>
          {rows.length === 0 ? (
            <Empty>No training is planned for you.</Empty>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.id}>
                  <Card title={r.title}>
                    <p className="text-sm">
                      {words(r.status)} · due {when(r.dueDate)}
                    </p>
                    {r.note && <p className="text-sm text-ink/70">{r.note}</p>}
                    {r.status !== "done" && r.status !== "cancelled" && (
                      <ActionButton
                        kind="plain"
                        busy={act.busy}
                        onClick={() =>
                          void act.run(
                            `${BASE}/training/${r.id}/move`,
                            "POST",
                            { to: "done" },
                            "Marked done.",
                          )
                        }
                      >
                        I have done this
                      </ActionButton>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <Notice msg={act.msg} err={act.err} />
        </>
      )}
    </Loaded>
  );
}
