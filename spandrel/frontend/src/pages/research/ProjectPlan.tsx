import { useState } from "react";
import { api } from "../../api/client";
import { useAction, useAsync } from "../../lib/hooks";
import { fmtDate, saveBlob, titleCase } from "../../lib/format";
import { useToast } from "../../state/toast";
import {
  Alert,
  AsyncView,
  Badge,
  Button,
  Card,
  Check,
  Empty,
  Modal,
  NumberInput,
  Progress,
  Segmented,
  Select,
  Stat,
  Table,
  TextArea,
  TextInput,
  useConfirm,
} from "../../ui/kit";
import { ResultView } from "../../ui/ResultView";

const ST = ["todo", "doing", "done", "blocked"];
const STL: Record<string, string> = { todo: "To do", doing: "In progress", done: "Done", blocked: "Blocked" };

function Gantt({ g }: { g: any }) {
  const bars: any[] = g.bars || [];
  if (!bars.length) return <Empty title="Nothing to draw yet">Add tasks with durations to see the schedule.</Empty>;
  const total = Math.max(1, ...bars.map((b) => b.offset_days + b.length_days));
  const ticks = Array.from({ length: Math.min(total, 12) + 1 }, (_, i) =>
    Math.round((i * total) / Math.min(total, 12)),
  );
  return (
    <div className="gantt" style={{ minWidth: 640 }}>
      <div style={{ position: "relative", height: 22, marginLeft: 210 }}>
        {ticks.map((t) => (
          <span
            key={t}
            className="muted small"
            style={{ position: "absolute", left: `${(t / total) * 100}%`, transform: "translateX(-50%)" }}
          >
            {t}d
          </span>
        ))}
      </div>
      {bars.map((b) => (
        <div key={b.id} className="row-g">
          <div className="lbl" title={b.title}>
            {b.milestone ? "◆ " : ""}
            {b.title}
          </div>
          <div style={{ position: "absolute", left: 210, right: 0, top: 4 }}>
            <div
              className={`bar ${b.critical ? "crit" : ""}`}
              title={`${fmtDate(b.start)} to ${fmtDate(b.end)}`}
              style={{
                left: `${(b.offset_days / total) * 100}%`,
                width: `max(${(Math.max(b.length_days, 0.4) / total) * 100}%, 18px)`,
              }}
            >
              {b.progress ? `${Math.round(b.progress * (b.progress <= 1 ? 100 : 1))}%` : ""}
            </div>
          </div>
        </div>
      ))}
      <div className="row gap mt small muted">
        <span>
          <span
            className="bar"
            style={{ position: "static", display: "inline-block", width: 24, height: 10, verticalAlign: "middle" }}
          />{" "}
          Task
        </span>
        <span>
          <span
            className="bar crit"
            style={{ position: "static", display: "inline-block", width: 24, height: 10, verticalAlign: "middle" }}
          />{" "}
          On the critical path
        </span>
        <span>◆ Milestone</span>
      </div>
    </div>
  );
}

function TaskDialog({
  pid,
  task,
  tasks,
  onClose,
  onDone,
}: {
  pid: string;
  task: any;
  tasks: any[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({
    title: task.title || "",
    description: task.description || "",
    duration_days: task.duration_days ?? 3,
    milestone: !!task.milestone,
    status: task.status || "todo",
    progress: Math.round((task.progress || 0) * (task.progress <= 1 ? 100 : 1)),
    start_date: task.start_date || "",
    due_date: task.due_date || "",
    depends_on: (task.depends_on || []) as string[],
  });
  const save = useAction(
    async () => {
      const b: any = {
        title: f.title,
        description: f.description,
        duration_days: f.milestone ? 0 : f.duration_days,
        depends_on: f.depends_on,
        start_date: f.start_date || undefined,
        due_date: f.due_date || undefined,
      };
      if (task.id)
        await api.patch(`/res/projects/${pid}/tasks/${task.id}`, {
          ...b,
          status: f.status,
          progress: f.progress / 100,
        });
      else await api.post(`/res/projects/${pid}/tasks`, { ...b, milestone: f.milestone });
      toast.ok("Task saved");
      onDone();
      onClose();
    },
    { onError: toast.fail },
  );
  return (
    <Modal
      title={task.id ? "Edit task" : "Add a task"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={save.busy} disabled={!f.title.trim()} onClick={() => save.run()}>
            Save
          </Button>
        </>
      }
    >
      <div className="col gap">
        <TextInput
          label="What needs doing?"
          value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
          autoFocus
        />
        <TextArea label="Details" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <div className="grid g2">
          <NumberInput
            label="Working days"
            value={f.duration_days}
            min={0}
            disabled={f.milestone}
            onChange={(v) => setF({ ...f, duration_days: Number(v) })}
          />
          {!task.id ? (
            <div style={{ paddingTop: 24 }}>
              <Check checked={f.milestone} onChange={(v) => setF({ ...f, milestone: v })}>
                This is a milestone
              </Check>
            </div>
          ) : (
            <Select
              label="Status"
              value={f.status}
              onChange={(v) => setF({ ...f, status: v })}
              options={ST.map((s) => ({ value: s, label: STL[s] }))}
            />
          )}
        </div>
        {task.id && (
          <div>
            <div className="field-label">Progress {f.progress}%</div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={f.progress}
              onChange={(e) => setF({ ...f, progress: Number(e.target.value) })}
              style={{ width: "100%" }}
            />
          </div>
        )}
        <div className="grid g2">
          <TextInput
            label="Not before"
            type="date"
            value={f.start_date}
            onChange={(e) => setF({ ...f, start_date: e.target.value })}
          />
          <TextInput
            label="Due by"
            type="date"
            value={f.due_date}
            onChange={(e) => setF({ ...f, due_date: e.target.value })}
          />
        </div>
        <div>
          <div className="field-label">Can only start after</div>
          <div className="row wrap gap-sm mt-sm">
            {tasks
              .filter((t) => t.id !== task.id)
              .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`chip ${f.depends_on.includes(t.id) ? "on" : ""}`}
                  onClick={() =>
                    setF({
                      ...f,
                      depends_on: f.depends_on.includes(t.id)
                        ? f.depends_on.filter((x) => x !== t.id)
                        : [...f.depends_on, t.id],
                    })
                  }
                >
                  {t.title}
                </button>
              ))}
            {!tasks.length && <span className="muted small">No other tasks yet.</span>}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function Timeline({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const [part, setPart] = useState("plan");
  return (
    <div className="col gap-lg">
      <Segmented
        value={part}
        onChange={setPart}
        options={[
          { value: "plan", label: "Tasks & schedule" },
          { value: "calendar", label: "Calendar" },
          { value: "whatif", label: "What if…" },
          { value: "baseline", label: "Baseline & variance" },
          { value: "remind", label: "Reminders" },
        ]}
      />
      {part === "plan" && <Plan pid={pid} canEdit={canEdit} />}
      {part === "calendar" && <Calendar pid={pid} canEdit={canEdit} />}
      {part === "whatif" && <WhatIf pid={pid} />}
      {part === "baseline" && <Baseline pid={pid} canEdit={canEdit} />}
      {part === "remind" && <Reminders pid={pid} />}
    </div>
  );
}
function Plan({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const tasks = useAsync(() => api.get<any[]>(`/res/projects/${pid}/tasks`), [pid]);
  const sched = useAsync(() => api.get<any>(`/res/projects/${pid}/schedule`), [pid]);
  const gantt = useAsync(() => api.get<any>(`/res/projects/${pid}/gantt`), [pid]);
  const prog = useAsync(() => api.get<any>(`/res/projects/${pid}/progress`), [pid]);
  const [edit, setEdit] = useState<any>(null);
  const reloadAll = () => {
    tasks.reload();
    sched.reload();
    gantt.reload();
    prog.reload();
  };
  const setStatus = useAction(
    async (t: any, status: string) => {
      await api.patch(`/res/projects/${pid}/tasks/${t.id}`, { status, progress: status === "done" ? 1 : undefined });
      reloadAll();
    },
    { onError: toast.fail },
  );
  const del = useAction(
    async (t: any) => {
      if (!(await confirm({ title: `Delete “${t.title}”?`, confirm: "Delete", danger: true }))) return;
      await api.del(`/res/projects/${pid}/tasks/${t.id}`);
      reloadAll();
    },
    { onError: toast.fail },
  );
  const ics = useAction(
    async () => {
      const r = await api.blob("GET", `/res/projects/${pid}/timeline.ics`);
      saveBlob(r.blob, "research-timeline.ics");
    },
    { onError: toast.fail },
  );
  const sm = (id: string) => (sched.data?.tasks || []).find((t: any) => t.id === id) || {};
  return (
    <div className="col gap-lg">
      <AsyncView state={sched}>
        {(s) =>
          s.tasks?.length ? (
            <div className="grid g4">
              <Stat label="Starts" value={fmtDate(s.start)} />
              <Stat label="Finishes" value={fmtDate(s.finish)} />
              <Stat label="Tasks" value={s.tasks.length} />
              <Stat
                label="On the critical path"
                value={(s.critical_path || []).length}
                detail="A delay to any of these delays the whole project"
              />
            </div>
          ) : null
        }
      </AsyncView>
      <Card
        title="Schedule"
        actions={
          <div className="row gap-sm">
            <Button size="xs" onClick={() => ics.run()}>
              Add to my calendar
            </Button>
            {canEdit && (
              <Button size="xs" variant="primary" onClick={() => setEdit({})}>
                Add task
              </Button>
            )}
          </div>
        }
      >
        <div style={{ overflowX: "auto" }}>
          <AsyncView state={gantt}>{(g) => <Gantt g={g} />}</AsyncView>
        </div>
      </Card>
      <Card title="Tasks">
        <AsyncView state={tasks}>
          {(rows) =>
            rows.length ? (
              <Table
                compact
                rows={rows}
                rowKey={(r: any) => r.id}
                cols={[
                  {
                    key: "t",
                    head: "Task",
                    render: (r: any) => (
                      <>
                        <b>
                          {r.milestone ? "◆ " : ""}
                          {r.title}
                        </b>
                        {r.description && <div className="muted small">{r.description}</div>}
                      </>
                    ),
                  },
                  {
                    key: "d",
                    head: "Dates",
                    render: (r: any) => (sm(r.id).es ? `${fmtDate(sm(r.id).es)} – ${fmtDate(sm(r.id).ef)}` : "—"),
                  },
                  {
                    key: "k",
                    head: "Slack",
                    render: (r: any) =>
                      sm(r.id).critical ? (
                        <Badge kind="warn">Critical</Badge>
                      ) : sm(r.id).slack != null ? (
                        `${sm(r.id).slack} d`
                      ) : (
                        "—"
                      ),
                  },
                  {
                    key: "p",
                    head: "Progress",
                    render: (r: any) => (
                      <div style={{ width: 90 }}>
                        <Progress
                          value={Math.round((r.progress || 0) * ((r.progress || 0) <= 1 ? 100 : 1))}
                          kind={r.status === "done" ? "ok" : ""}
                        />
                      </div>
                    ),
                  },
                  {
                    key: "s",
                    head: "Status",
                    render: (r: any) =>
                      canEdit ? (
                        <Select
                          size="sm"
                          value={r.status}
                          onChange={(v) => setStatus.run(r, v)}
                          options={ST.map((s) => ({ value: s, label: STL[s] }))}
                        />
                      ) : (
                        STL[r.status] || r.status
                      ),
                  },
                  {
                    key: "x",
                    head: "",
                    render: (r: any) =>
                      canEdit ? (
                        <div className="row gap-sm">
                          <Button size="xs" onClick={() => setEdit(r)}>
                            Edit
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => del.run(r)}>
                            Delete
                          </Button>
                        </div>
                      ) : null,
                  },
                ]}
              />
            ) : (
              <Empty
                title="No tasks yet"
                action={
                  canEdit ? (
                    <Button variant="primary" onClick={() => setEdit({})}>
                      Add the first task
                    </Button>
                  ) : undefined
                }
              >
                Break the project into tasks and say which depend on others.
              </Empty>
            )
          }
        </AsyncView>
      </Card>
      <Card title="Overall progress">
        <AsyncView state={prog}>{(d) => <ResultView data={d} />}</AsyncView>
      </Card>
      {edit && (
        <TaskDialog pid={pid} task={edit} tasks={tasks.data || []} onClose={() => setEdit(null)} onDone={reloadAll} />
      )}
    </div>
  );
}
function Calendar({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const [f, setF] = useState({
    start_date: "",
    deadline: "",
    kenya_holidays: true,
    workdays: [0, 1, 2, 3, 4],
    days_off: "",
  });
  const year = new Date().getFullYear();
  const hol = useAsync(() => api.get<any>(`/res/holidays/${year}`), [year]);
  const save = useAction(
    async () => {
      await api.put(`/res/projects/${pid}/calendar`, {
        start_date: f.start_date || undefined,
        deadline: f.deadline || undefined,
        kenya_holidays: f.kenya_holidays,
        workdays: f.workdays,
        days_off: f.days_off.split(/[\s,]+/).filter(Boolean),
      });
      toast.ok("Calendar saved. The schedule will use it.");
    },
    { onError: toast.fail },
  );
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const hl: any[] = Array.isArray(hol.data) ? hol.data : hol.data?.holidays || [];
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="Working calendar" sub="Tells the schedule when work can happen.">
        <div className="col gap">
          <div className="grid g2">
            <TextInput
              label="Project starts"
              type="date"
              value={f.start_date}
              onChange={(e) => setF({ ...f, start_date: e.target.value })}
            />
            <TextInput
              label="Final deadline"
              type="date"
              value={f.deadline}
              onChange={(e) => setF({ ...f, deadline: e.target.value })}
            />
          </div>
          <div>
            <div className="field-label">Days I work</div>
            <div className="row wrap gap-sm mt-sm">
              {days.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  className={`chip ${f.workdays.includes(i) ? "on" : ""}`}
                  onClick={() =>
                    setF({
                      ...f,
                      workdays: f.workdays.includes(i) ? f.workdays.filter((x) => x !== i) : [...f.workdays, i].sort(),
                    })
                  }
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <Check checked={f.kenya_holidays} onChange={(v) => setF({ ...f, kenya_holidays: v })}>
            Skip Kenyan public holidays
          </Check>
          <TextArea
            label="Other days off (dates like 2026-12-24, separated by commas)"
            value={f.days_off}
            onChange={(e) => setF({ ...f, days_off: e.target.value })}
          />
          {canEdit && (
            <div>
              <Button variant="primary" loading={save.busy} onClick={() => save.run()}>
                Save calendar
              </Button>
            </div>
          )}
        </div>
      </Card>
      <Card title={`Public holidays in ${year}`}>
        <AsyncView state={hol}>
          {() =>
            hl.length ? (
              <Table
                compact
                rows={hl}
                rowKey={(r: any, i) => String(i)}
                cols={[
                  { key: "d", head: "Date", render: (r: any) => fmtDate(r.date) },
                  { key: "n", head: "Holiday", render: (r: any) => r.name },
                ]}
              />
            ) : (
              <Empty title="No holidays listed" />
            )
          }
        </AsyncView>
      </Card>
    </div>
  );
}
function WhatIf({ pid }: { pid: string }) {
  const toast = useToast();
  const tasks = useAsync(() => api.get<any[]>(`/res/projects/${pid}/tasks`), [pid]);
  const [tid, setTid] = useState("");
  const [days, setDays] = useState(5);
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () => setRes(await api.post(`/res/projects/${pid}/what-if`, { task_id: tid, delay_days: days })),
    { onError: toast.fail },
  );
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <Card title="If a task runs late…" sub="See what it does to the finish date without changing your plan.">
        <div className="col gap">
          <Select
            label="Task"
            placeholder="Choose"
            value={tid}
            onChange={setTid}
            options={(tasks.data || []).map((t) => ({ value: t.id, label: t.title }))}
          />
          <NumberInput
            label="Delay in working days"
            value={days}
            min={-60}
            max={365}
            onChange={(v) => setDays(Number(v))}
          />
          <div>
            <Button variant="primary" loading={run.busy} disabled={!tid} onClick={() => run.run()}>
              Show the effect
            </Button>
          </div>
        </div>
      </Card>
      <Card title="Effect">{res ? <ResultView data={res} /> : <Empty title="Nothing to show yet" />}</Card>
    </div>
  );
}
function Baseline({ pid, canEdit }: { pid: string; canEdit: boolean }) {
  const toast = useToast();
  const v = useAsync(() => api.get<any>(`/res/projects/${pid}/variance`), [pid]);
  const [label, setLabel] = useState("");
  const save = useAction(
    async () => {
      await api.post(`/res/projects/${pid}/baselines`, { label: label || undefined });
      toast.ok("Baseline saved");
      setLabel("");
      v.reload();
    },
    { onError: toast.fail },
  );
  return (
    <div className="col gap-lg">
      {canEdit && (
        <Card
          title="Freeze the plan"
          sub="A baseline records the schedule as it is now, so you can see later how far you have slipped."
        >
          <div className="row" style={{ alignItems: "flex-end" }}>
            <TextInput
              label="Name"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Approved by supervisor"
              style={{ flex: 1 }}
            />
            <Button variant="primary" loading={save.busy} onClick={() => save.run()}>
              Save baseline
            </Button>
          </div>
        </Card>
      )}
      <Card title="Planned against actual">
        <AsyncView state={v}>{(d) => <ResultView data={d} />}</AsyncView>
      </Card>
    </div>
  );
}
function Reminders({ pid }: { pid: string }) {
  const toast = useToast();
  const [ahead, setAhead] = useState(3);
  const [notify, setNotify] = useState(false);
  const [res, setRes] = useState<any>(null);
  const run = useAction(
    async () => setRes(await api.post(`/res/projects/${pid}/reminders`, { days_ahead: ahead, notify })),
    { onError: toast.fail },
  );
  return (
    <Card title="What is due soon?">
      <div className="col gap">
        <div className="row" style={{ alignItems: "flex-end" }}>
          <NumberInput label="Look ahead (days)" value={ahead} min={0} max={60} onChange={(v) => setAhead(Number(v))} />
          <Check checked={notify} onChange={setNotify}>
            Also send me a notification
          </Check>
          <Button variant="primary" loading={run.busy} onClick={() => run.run()}>
            Check
          </Button>
        </div>
        {res &&
          (res.due?.length || res.overdue?.length || res.items?.length ? (
            <ResultView data={res} />
          ) : (
            <Alert kind="ok" title="Nothing due">
              No tasks start or finish in this window.
            </Alert>
          ))}
      </div>
    </Card>
  );
}
export { titleCase };
