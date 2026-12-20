import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DateField,
  Dialog,
  EmptyState,
  InlineAlert,
  PageHeader,
  ProgressBar,
  Select,
  StatusChip,
  Tabs,
  TextArea,
  TextField,
  formatDate,
  useDesign,
  useToast,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton } from "../ui";
import {
  BulletBar,
  ColumnChart,
  FactList,
  MetricTile,
  Pip,
  SegmentedDonut,
  TileRow,
  Widget,
} from "../dash/widgets";
import type { CompletionModel, LogbookModel, TasksModel, WorkplaceOverview } from "./models";
import "./f4b.css";
import { DatesCard } from "../f6/DatesCard";

const taskName = (t: ReturnType<typeof useT>, code: string) => t(`wp.task.${code}` as Key);
const shortDay = (iso: string, locale: string, timeZone: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone }).format(
    new Date(`${iso}T12:00:00Z`),
  );

/** The learner's workplace: placement, logbook, tasks done at work and what is left before it can be completed. */
export function WorkplacePage() {
  const t = useT();
  const o = useResource<WorkplaceOverview>("/workplace/overview");
  const [tab, setTab] = useState("overview");
  if (o.error && !o.data) return <LoadError error={o.error} onRetry={o.reload} />;
  if (!o.data) return <PageSkeleton />;
  if (!o.data.placement) return <PlacementSetup onDone={o.reload} />;
  return (
    <div className="poe-page poe-f4b">
      <PageHeader
        title={t("wp.title")}
        purpose={t("wp.purpose", { employer: o.data.placement.employer })}
      />
      <Tabs
        label={t("wp.tabs")}
        value={tab}
        onChange={setTab}
        tabs={[
          {
            id: "overview",
            label: t("wp.tab.overview"),
            content: <OverviewTab o={o.data} go={setTab} />,
          },
          {
            id: "logbook",
            label: t("wp.tab.logbook"),
            count: o.data.unsigned?.count || undefined,
            content: <LogbookTab onChanged={o.reload} />,
          },
          {
            id: "tasks",
            label: t("wp.tab.tasks"),
            content: <TasksTab taskTypes={o.data.taskTypes} onChanged={o.reload} />,
          },
          {
            id: "completion",
            label: t("wp.tab.completion"),
            content: <CompletionTab onChanged={o.reload} />,
          },
        ]}
      />
    </div>
  );
}

/* ---------------------------------------------------------------- first visit */

function PlacementSetup({ onDone }: { onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({
    employer: "",
    supervisorName: "",
    start: "",
    end: "",
    requiredHours: "400",
  });
  const save = useAction(async () =>
    post("/workplace/placement", { ...f, requiredHours: Number(f.requiredHours) }),
  );
  const submit = async () => {
    const r = await save.run();
    if (r) {
      toast.toast({ title: t("wp.setup.saved"), tone: "success" });
      onDone();
    }
  };
  return (
    <div className="poe-page poe-f4b">
      <PageHeader title={t("wp.title")} purpose={t("wp.setup.purpose")} />
      <Card>
        <CardHeader title={t("wp.setup.title")} />
        <CardBody>
          <div className="poe-f4b-form">
            <TextField
              label={t("wp.setup.employer")}
              value={f.employer}
              onChange={(v) => setF({ ...f, employer: v })}
              required
            />
            <TextField
              label={t("wp.setup.supervisor")}
              help={t("wp.setup.supervisor_help")}
              value={f.supervisorName}
              onChange={(v) => setF({ ...f, supervisorName: v })}
              required
            />
            <div className="poe-f4b-form__row">
              <DateField
                label={t("wp.setup.start")}
                value={f.start}
                onChange={(v) => setF({ ...f, start: v })}
                required
              />
              <DateField
                label={t("wp.setup.end")}
                value={f.end}
                onChange={(v) => setF({ ...f, end: v })}
                required
              />
            </div>
            <TextField
              label={t("wp.setup.hours")}
              help={t("wp.setup.hours_help")}
              value={f.requiredHours}
              onChange={(v) => setF({ ...f, requiredHours: v })}
              width="sm"
            />
            {save.error ? (
              <InlineAlert tone="danger" title={save.error.title} live>
                {save.error.why} {save.error.next}
              </InlineAlert>
            ) : null}
            <Button variant="primary" onClick={submit} loading={save.busy}>
              {t("wp.setup.save")}
            </Button>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- overview */

function OverviewTab({ o, go }: { o: WorkplaceOverview; go: (tab: string) => void }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const p = o.placement!;
  const h = o.hours!;
  const weeks = (o.weeks ?? []).map((w, i, all) => ({
    label: shortDay(w.weekStart, locale, timeZone),
    value: w.hours,
    highlight: i === all.length - 1,
  }));
  const parts = [
    { label: t("wp.hours.signed"), value: h.signed, tone: "success" as const },
    {
      label: t("wp.hours.unsigned"),
      value: Math.max(0, h.logged - h.signed),
      tone: "warning" as const,
    },
    {
      label: t("wp.hours.remaining"),
      value: Math.max(0, h.required - h.logged),
      tone: "neutral" as const,
    },
  ];
  return (
    <div className="poe-stack-v">
      <TileRow>
        <MetricTile
          label={t("wp.tile.day")}
          value={`${p.dayNumber}/${p.totalDays}`}
          icon="calendar"
          caption={
            p.phase === "planned"
              ? t("wp.phase.planned")
              : p.phase === "ended"
                ? t("wp.phase.ended")
                : t("wp.tile.days_left", { count: p.daysLeft })
          }
          meter={Math.round((p.dayNumber / Math.max(1, p.totalDays)) * 100)}
        />
        <MetricTile
          label={t("wp.tile.signed")}
          value={`${h.signed}h`}
          icon="check-circle"
          tone={h.pctSigned >= 100 ? "success" : "neutral"}
          caption={t("wp.tile.of_hours", { required: h.required })}
          meter={h.pctSigned}
        />
        <MetricTile
          label={t("wp.tile.unsigned")}
          value={o.unsigned?.count ?? 0}
          icon="clock"
          tone={(o.unsigned?.overdue ?? 0) > 0 ? "warning" : "neutral"}
          caption={
            (o.unsigned?.overdue ?? 0) > 0
              ? t("wp.tile.overdue", { count: o.unsigned!.overdue })
              : t("wp.tile.none_overdue")
          }
          onClick={() => go("logbook")}
        />
        <MetricTile
          label={t("wp.tile.tasks")}
          value={`${o.taskPct ?? 0}%`}
          icon="clipboard-check"
          caption={t("wp.tile.tasks_caption")}
          meter={o.taskPct ?? 0}
          onClick={() => go("tasks")}
        />
      </TileRow>
      <DatesCard />
      <div className="poe-grid poe-grid--main-rev">
        <Widget title={t("wp.weeks.title")} kicker={t("wp.weeks.kicker")} id="wp-weeks">
          <ColumnChart
            data={weeks}
            title={t("wp.weeks.chart")}
            valueLabel={t("wp.weeks.series")}
            height={160}
            unit="h"
          />
        </Widget>
        <Widget title={t("wp.hours.title")} id="wp-hours">
          <SegmentedDonut
            parts={parts}
            title={t("wp.hours.chart")}
            centre={`${h.pctLogged}%`}
            centreCaption={t("wp.hours.logged_caption")}
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("wp.tasks.title")}
          id="wp-tasks"
          action={
            <Button variant="tertiary" size="S" onClick={() => go("tasks")}>
              {t("wp.tasks.open")}
            </Button>
          }
        >
          {(o.tasks ?? []).map((row) => (
            <BulletBar
              key={row.code}
              label={taskName(t, row.code)}
              value={Math.min(row.counted, row.needed)}
              target={row.needed}
              unit=""
              tone={
                row.status === "complete"
                  ? "success"
                  : row.status === "done_unconfirmed"
                    ? "warning"
                    : "brand"
              }
              caption={t(`wp.status.${row.status}` as Key)}
            />
          ))}
        </Widget>
        <Widget title={t("wp.placement.title")} id="wp-placement">
          <FactList
            items={[
              { label: t("wp.placement.employer"), value: p.employer },
              { label: t("wp.placement.supervisor"), value: p.supervisorName },
              {
                label: t("wp.placement.period"),
                value: `${formatDate(`${p.start}T12:00:00Z`, locale, timeZone)} – ${formatDate(`${p.end}T12:00:00Z`, locale, timeZone)}`,
              },
              {
                label: t("wp.placement.attendance"),
                value: `${o.completion?.attendancePct ?? 0}%`,
              },
              {
                label: t("wp.placement.visits"),
                value: t("wp.placement.visits_value", {
                  done: o.completion?.visits.done ?? 0,
                  needed: o.completion?.visits.needed ?? 0,
                }),
              },
              {
                label: t("wp.placement.completable"),
                value: (
                  <Pip tone={o.completion?.completable ? "success" : "warning"}>
                    {o.completion?.completable ? t("wp.yes") : t("wp.not_yet")}
                  </Pip>
                ),
              },
            ]}
          />
        </Widget>
      </div>
      {(o.problems ?? []).length ? (
        <InlineAlert tone="warning" title={t("wp.problems.title")}>
          <ul className="poe-f4b-list">
            {o.problems!.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </InlineAlert>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- logbook */

function LogbookTab({ onChanged }: { onChanged: () => void }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const toast = useToast();
  const [status, setStatus] = useState("");
  const r = useResource<LogbookModel>(`/workplace/logbook${status ? `?status=${status}` : ""}`, [
    status,
  ]);
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const remove = useAction(async (id: string) => post(`/workplace/logbook/${id}/remove`));
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const done = () => {
    r.reload();
    onChanged();
  };
  return (
    <div className="poe-stack-v">
      <div className="poe-f4b-bar">
        <Select
          label={t("wp.log.filter")}
          value={status}
          onChange={setStatus}
          width="sm"
          options={[
            { value: "", label: t("wp.log.filter_all", { count: d.counts.all }) },
            { value: "unsigned", label: t("wp.log.filter_unsigned", { count: d.counts.unsigned }) },
            { value: "signed", label: t("wp.log.filter_signed", { count: d.counts.signed }) },
            { value: "disputed", label: t("wp.log.filter_disputed", { count: d.counts.disputed }) },
          ]}
        />
        <Button variant="primary" leadingIcon="plus" onClick={() => setOpen(true)}>
          {t("wp.log.add")}
        </Button>
      </div>
      {d.problems.length ? (
        <InlineAlert tone="warning" title={t("wp.problems.title")}>
          <ul className="poe-f4b-list">
            {d.problems.slice(0, 5).map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </InlineAlert>
      ) : null}
      {d.entries.length === 0 ? (
        <EmptyState
          illustration="workshop"
          title={t("wp.log.empty_title")}
          description={t("wp.log.empty_body")}
          action={
            <Button variant="primary" onClick={() => setOpen(true)}>
              {t("wp.log.add")}
            </Button>
          }
        />
      ) : (
        <ul className="poe-f4b-logs">
          {d.entries.map((e) => (
            <li key={e.id} className={`poe-f4b-log${e.disputed ? " is-disputed" : ""}`}>
              <div className="poe-f4b-log__date">
                <strong>{shortDay(e.date, locale, timeZone)}</strong>
                <span>{t("wp.log.hours", { count: e.hours })}</span>
              </div>
              <div className="poe-f4b-log__body">
                <p>{e.note}</p>
                <p className="poe-muted">
                  {e.taskCodes.map((c) => taskName(t, c)).join(", ") || t("wp.log.no_tasks")}
                </p>
                {e.disputed ? (
                  <p className="poe-f4b-log__dispute">
                    {t("wp.log.disputed", { reason: e.disputed })}
                  </p>
                ) : null}
              </div>
              <div className="poe-f4b-log__side">
                {e.signedOn ? (
                  <StatusChip type="covered" label={t("wp.log.signed")} />
                ) : (
                  <StatusChip type="waiting" label={t("wp.log.unsigned")} />
                )}
                {!e.signedOn ? (
                  <Button variant="tertiary" size="S" onClick={() => setRemoving(e.id)}>
                    {t("wp.log.remove")}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Widget title={t("wp.log.weeks")} id="wp-log-weeks">
        <table className="poe-f4b-table">
          <caption className="poe-sr-only">{t("wp.log.weeks")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("wp.log.week_of")}</th>
              <th scope="col">{t("wp.log.entries")}</th>
              <th scope="col">{t("wp.log.hours_col")}</th>
            </tr>
          </thead>
          <tbody>
            {d.weeks.map((w) => (
              <tr key={w.weekStart}>
                <th scope="row">{shortDay(w.weekStart, locale, timeZone)}</th>
                <td>{w.entries}</td>
                <td>{w.hours}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Widget>
      <LogDialog
        open={open}
        onClose={() => setOpen(false)}
        d={d}
        onSaved={() => {
          setOpen(false);
          toast.toast({ title: t("wp.log.saved"), tone: "success" });
          done();
        }}
      />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t("wp.log.remove_title")}
        consequence={t("wp.log.remove_body")}
        confirmLabel={t("wp.log.remove")}
        destructive
        loading={remove.busy}
        onConfirm={async () => {
          if (removing && (await remove.run(removing))) {
            setRemoving(null);
            done();
          }
        }}
      />
    </div>
  );
}

function LogDialog({
  open,
  onClose,
  d,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  d: LogbookModel;
  onSaved: () => void;
}) {
  const t = useT();
  const [f, setF] = useState({ date: "", hours: "8", note: "", taskCodes: [] as string[] });
  const save = useAction(async () =>
    post("/workplace/logbook", {
      date: f.date,
      hours: Number(f.hours),
      note: f.note || undefined,
      taskCodes: f.taskCodes,
    }),
  );
  const toggle = (c: string) =>
    setF({
      ...f,
      taskCodes: f.taskCodes.includes(c) ? f.taskCodes.filter((x) => x !== c) : [...f.taskCodes, c],
    });
  const submit = async () => {
    if (await save.run()) {
      setF({ date: "", hours: "8", note: "", taskCodes: [] });
      onSaved();
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("wp.log.add")}
      description={
        d.placement
          ? t("wp.log.add_help", {
              start: d.placement.start,
              end: d.placement.end,
              max: d.placement.maxHoursPerDay,
            })
          : undefined
      }
      footer={
        <>
          <Button variant="tertiary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={save.busy}>
            {t("wp.log.save")}
          </Button>
        </>
      }
    >
      <div className="poe-f4b-form">
        <div className="poe-f4b-form__row">
          <DateField
            label={t("wp.log.date")}
            value={f.date}
            onChange={(v) => setF({ ...f, date: v })}
            required
          />
          <TextField
            label={t("wp.log.hours_field")}
            value={f.hours}
            onChange={(v) => setF({ ...f, hours: v })}
            width="sm"
            required
          />
        </div>
        <fieldset className="poe-f4b-checks">
          <legend>{t("wp.log.tasks_field")}</legend>
          {d.taskTypes.map((c) => (
            <label key={c}>
              <input type="checkbox" checked={f.taskCodes.includes(c)} onChange={() => toggle(c)} />{" "}
              {taskName(t, c)}
            </label>
          ))}
        </fieldset>
        <TextArea
          label={t("wp.log.note")}
          value={f.note}
          onChange={(v) => setF({ ...f, note: v })}
          rows={3}
          maxLength={500}
          optional
        />
        {save.error ? (
          <InlineAlert tone="danger" title={save.error.title} live>
            {save.error.why} {save.error.next}
          </InlineAlert>
        ) : null}
      </div>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- tasks */

function TasksTab({ taskTypes, onChanged }: { taskTypes: string[]; onChanged: () => void }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const toast = useToast();
  const r = useResource<TasksModel>("/workplace/tasks");
  const [f, setF] = useState({ code: taskTypes[0] ?? "", completedOn: "" });
  const add = useAction(async () => post("/workplace/tasks", f));
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const submit = async () => {
    if (await add.run()) {
      toast.toast({ title: t("wp.tasks.saved"), tone: "success" });
      setF({ ...f, completedOn: "" });
      r.reload();
      onChanged();
    }
  };
  return (
    <div className="poe-stack-v">
      <TileRow>
        <MetricTile
          label={t("wp.tasks.tile_pct")}
          value={`${d.completePct}%`}
          icon="clipboard-check"
          meter={d.completePct}
          caption={t("wp.tile.tasks_caption")}
        />
        <MetricTile
          label={t("wp.tasks.tile_done")}
          value={d.done.length}
          icon="check"
          caption={t("wp.tasks.tile_done_caption")}
        />
        <MetricTile
          label={t("wp.tasks.tile_waiting")}
          value={d.done.filter((x) => !x.confirmedOn).length}
          icon="clock"
          tone={d.done.some((x) => !x.confirmedOn) ? "warning" : "neutral"}
          caption={t("wp.tasks.tile_waiting_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget title={t("wp.tasks.required")} id="wp-required">
          <ul className="poe-f4b-reqs">
            {d.perTask.map((x) => (
              <li key={x.code}>
                <div className="poe-f4b-reqs__top">
                  <strong>{taskName(t, x.code)}</strong>
                  <StatusChip
                    type={
                      x.status === "complete"
                        ? "covered"
                        : x.status === "not_done"
                          ? "missing"
                          : "waiting"
                    }
                    label={t(`wp.status.${x.status}` as Key)}
                  />
                </div>
                <ProgressBar
                  value={Math.round((Math.min(x.counted, x.needed) / Math.max(1, x.needed)) * 100)}
                  label={t("wp.tasks.counted", { counted: x.counted, needed: x.needed })}
                />
                {x.waiting ? (
                  <p className="poe-muted">{t("wp.tasks.waiting", { count: x.waiting })}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </Widget>
        <Card>
          <CardHeader title={t("wp.tasks.add")} />
          <CardBody>
            <div className="poe-f4b-form">
              <Select
                label={t("wp.tasks.which")}
                value={f.code}
                onChange={(v) => setF({ ...f, code: v })}
                options={taskTypes.map((c) => ({ value: c, label: taskName(t, c) }))}
              />
              <DateField
                label={t("wp.tasks.when")}
                value={f.completedOn}
                onChange={(v) => setF({ ...f, completedOn: v })}
                required
              />
              <p className="poe-muted">{t("wp.tasks.hint")}</p>
              {add.error ? (
                <InlineAlert tone="danger" title={add.error.title} live>
                  {add.error.why} {add.error.next}
                </InlineAlert>
              ) : null}
              <Button variant="primary" onClick={submit} loading={add.busy}>
                {t("wp.tasks.save")}
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
      <Widget
        title={t("wp.tasks.history")}
        id="wp-task-history"
        empty={
          d.done.length
            ? null
            : { title: t("wp.tasks.empty_title"), description: t("wp.tasks.empty_body") }
        }
      >
        <ul className="poe-f4b-logs">
          {d.done.map((x) => (
            <li key={x.id} className="poe-f4b-log">
              <div className="poe-f4b-log__date">
                <strong>{shortDay(x.completedOn, locale, timeZone)}</strong>
              </div>
              <div className="poe-f4b-log__body">
                <p>{taskName(t, x.code)}</p>
              </div>
              <div className="poe-f4b-log__side">
                {x.confirmedOn ? (
                  <StatusChip type="covered" label={t("wp.tasks.confirmed")} />
                ) : (
                  <StatusChip type="waiting" label={t("wp.tasks.unconfirmed")} />
                )}
              </div>
            </li>
          ))}
        </ul>
      </Widget>
    </div>
  );
}

/* ---------------------------------------------------------------- completion */

function CompletionTab({ onChanged }: { onChanged: () => void }) {
  const t = useT();
  const toast = useToast();
  const r = useResource<CompletionModel>("/workplace/completion");
  const [text, setText] = useState("");
  const reflect = useAction(async () => post("/workplace/reflection", { text }));
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const reflectionDone = d.steps.find((s) => s.id === "reflection")?.done;
  const submit = async () => {
    if (await reflect.run()) {
      toast.toast({ title: t("wp.done.reflection_saved"), tone: "success" });
      setText("");
      r.reload();
      onChanged();
    }
  };
  return (
    <div className="poe-stack-v">
      <InlineAlert
        tone={d.completable ? "success" : "info"}
        title={
          d.completable
            ? t("wp.done.ready")
            : t("wp.done.not_ready", { done: d.doneCount, total: d.total })
        }
      >
        {d.completable ? t("wp.done.ready_body") : t("wp.done.not_ready_body")}
      </InlineAlert>
      <Widget title={t("wp.done.steps")} id="wp-steps">
        <ol className="poe-f4b-steps">
          {d.steps.map((s) => (
            <li key={s.id} className={s.done ? "is-done" : ""}>
              <StatusChip
                type={s.done ? "covered" : "waiting"}
                label={s.done ? t("wp.done.done") : t("wp.done.todo")}
              />
              <div>
                <strong>{t(`wp.done.step.${s.id}` as Key)}</strong>
                <p className="poe-muted">
                  {t(`wp.done.step.${s.id}_body` as Key, { have: s.have, need: s.need })}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </Widget>
      {d.blockers.length ? (
        <Widget title={t("wp.done.blockers")} id="wp-blockers">
          <ul className="poe-f4b-list">
            {d.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </Widget>
      ) : null}
      {!reflectionDone ? (
        <Card>
          <CardHeader title={t("wp.done.reflection")} />
          <CardBody>
            <TextArea
              label={t("wp.done.reflection_label")}
              help={t("wp.done.reflection_help")}
              value={text}
              onChange={setText}
              rows={6}
              maxLength={4000}
            />
            {reflect.error ? (
              <InlineAlert tone="danger" title={reflect.error.title} live>
                {reflect.error.why} {reflect.error.next}
              </InlineAlert>
            ) : null}
            <Button variant="primary" onClick={submit} loading={reflect.busy}>
              {t("wp.done.reflection_save")}
            </Button>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
