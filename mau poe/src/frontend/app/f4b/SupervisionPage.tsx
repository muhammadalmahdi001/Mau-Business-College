import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  Dialog,
  InlineAlert,
  PageHeader,
  StatusChip,
  TextArea,
  formatDate,
  useDesign,
  useToast,
  type Column,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import { ColumnChart, FactList, MetricTile, RankList, TileRow, Widget } from "../dash/widgets";
import type { SupervisionLearner, SupervisionOverview } from "./models";
import "./f4b.css";

type Row = SupervisionOverview["learners"][number];

/** The supervisor's view of every placement they look after: what to sign, confirm and report. */
export function SupervisionPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const nav = useNavigate();
  const r = useResource<SupervisionOverview>("/supervision/overview");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const cols: Column<Row>[] = [
    {
      id: "name",
      header: t("sup.col.learner"),
      primary: true,
      cell: (x) => x.name,
      sortValue: (x) => x.name,
    },
    {
      id: "employer",
      header: t("sup.col.employer"),
      cell: (x) => x.employer,
      sortValue: (x) => x.employer,
    },
    {
      id: "hours",
      header: t("sup.col.hours"),
      showOnPhone: true,
      cell: (x) => `${x.hours.signed}/${x.hours.required}h (${x.hours.pct}%)`,
      sortValue: (x) => x.hours.pct,
    },
    {
      id: "unsigned",
      header: t("sup.col.unsigned"),
      showOnPhone: true,
      align: "end",
      cell: (x) =>
        x.overdueSigns ? (
          <StatusChip type="missing" label={t("sup.overdue", { count: x.overdueSigns })} />
        ) : (
          x.unsignedLogs
        ),
      sortValue: (x) => x.overdueSigns * 100 + x.unsignedLogs,
    },
    {
      id: "tasks",
      header: t("sup.col.tasks"),
      align: "end",
      cell: (x) => x.waitingTasks,
      sortValue: (x) => x.waitingTasks,
    },
    {
      id: "end",
      header: t("sup.col.end"),
      cell: (x) => formatDate(`${x.end}T12:00:00Z`, locale, timeZone),
      sortValue: (x) => x.end,
    },
    {
      id: "state",
      header: t("sup.col.state"),
      cell: (x) => (
        <StatusChip
          type={x.completable ? "covered" : "waiting"}
          label={x.completable ? t("sup.ready") : t("sup.blockers", { count: x.blockers })}
        />
      ),
    },
  ];
  const chart = d.learners.map((x) => ({
    label: x.name.split(" ")[0],
    value: x.unsignedLogs,
    highlight: x.overdueSigns > 0,
  }));
  return (
    <div className="poe-page poe-f4b">
      <PageHeader title={t("sup.title")} purpose={t("sup.purpose")} />
      <TileRow>
        <MetricTile
          label={t("sup.tile.learners")}
          value={d.totals.learners}
          icon="users"
          caption={t("sup.tile.learners_caption")}
        />
        <MetricTile
          label={t("sup.tile.unsigned")}
          value={d.totals.unsignedLogs}
          icon="clock"
          tone={d.totals.overdueSigns ? "warning" : "neutral"}
          caption={
            d.totals.overdueSigns
              ? t("sup.tile.overdue", { count: d.totals.overdueSigns })
              : t("sup.tile.none_overdue")
          }
        />
        <MetricTile
          label={t("sup.tile.tasks")}
          value={d.totals.waitingTasks}
          icon="clipboard-check"
          caption={t("sup.tile.tasks_caption")}
        />
        <MetricTile
          label={t("sup.tile.ready")}
          value={d.totals.readyToComplete}
          icon="check-circle"
          tone={d.totals.readyToComplete ? "success" : "neutral"}
          caption={t("sup.tile.ready_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("sup.learners")}
          id="sup-learners"
          empty={
            d.learners.length
              ? null
              : { title: t("sup.empty_title"), description: t("sup.empty_body") }
          }
        >
          <DataTable
            caption={t("sup.learners")}
            columns={cols}
            rows={d.learners}
            rowId={(x) => x.learnerId}
            onRowOpen={(x) => nav(`/supervision/${x.learnerId}`)}
            pageSize={15}
          />
        </Widget>
        <div className="poe-stack-v">
          <Widget title={t("sup.chart.title")} id="sup-chart" kicker={t("sup.chart.kicker")}>
            <ColumnChart
              data={chart}
              title={t("sup.chart.alt")}
              valueLabel={t("sup.col.unsigned")}
              height={150}
            />
          </Widget>
          <Widget title={t("sup.oldest.title")} id="sup-oldest">
            <RankList
              title={t("sup.oldest.title")}
              empty={t("sup.oldest.empty")}
              items={d.learners
                .filter((x) => x.oldestUnsigned)
                .sort((a, b) => (a.oldestUnsigned! < b.oldestUnsigned! ? -1 : 1))
                .slice(0, 5)
                .map((x) => ({
                  id: x.learnerId,
                  label: x.name,
                  value: x.unsignedLogs,
                  caption: x.oldestUnsigned!,
                }))}
            />
          </Widget>
        </div>
      </div>
    </div>
  );
}

/** One learner's logbook and tasks, with the actions a supervisor may take: sign, query, confirm, and record the final report. */
export function SupervisionLearnerPage({ id }: { id: string }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const toast = useToast();
  const nav = useNavigate();
  const r = useResource<SupervisionLearner>(`/supervision/learners/${id}`);
  const [query, setQuery] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const sign = useAction(async (logId: string) => post(`/supervision/logs/${logId}/sign`));
  const confirm = useAction(async (taskId: string) => post(`/supervision/tasks/${taskId}/confirm`));
  const dispute = useAction(async () => post(`/supervision/logs/${query}/dispute`, { reason }));
  const report = useAction(async () => post(`/supervision/learners/${id}/final-report`));
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone }).format(
      new Date(`${iso}T12:00:00Z`),
    );
  const done = (key: Key) => {
    toast.toast({ title: t(key), tone: "success" });
    r.reload();
  };
  const err = sign.error ?? confirm.error ?? report.error;
  return (
    <div className="poe-page poe-f4b">
      <PageHeader
        title={d.name}
        purpose={t("sup.learner.purpose", { employer: d.placement.employer })}
        secondaryActions={
          <Button variant="tertiary" leadingIcon="arrow-left" onClick={() => nav("/supervision")}>
            {t("sup.back")}
          </Button>
        }
      />
      <TileRow>
        <MetricTile
          label={t("sup.learner.signed")}
          value={`${d.completion.signedHours}h`}
          icon="check-circle"
          caption={t("wp.tile.of_hours", { required: d.placement.requiredHours })}
          meter={Math.min(
            100,
            Math.round((d.completion.signedHours / d.placement.requiredHours) * 100),
          )}
        />
        <MetricTile
          label={t("sup.learner.entries")}
          value={d.logs.filter((l) => !l.signedOn).length}
          icon="clock"
          caption={t("sup.learner.entries_caption")}
        />
        <MetricTile
          label={t("sup.learner.tasks")}
          value={d.tasks.filter((x) => !x.confirmedOn).length}
          icon="clipboard-check"
          caption={t("sup.learner.tasks_caption")}
        />
      </TileRow>
      {err ? (
        <InlineAlert tone="danger" title={err.title} live>
          {err.why} {err.next}
        </InlineAlert>
      ) : null}
      <div className="poe-grid poe-grid--main-rev">
        <div className="poe-stack-v">
          <Widget
            title={t("sup.logs")}
            id="sup-logs"
            empty={d.logs.length ? null : { title: t("sup.logs_empty") }}
          >
            <ul className="poe-f4b-logs">
              {d.logs.map((l) => (
                <li key={l.id} className={`poe-f4b-log${l.disputed ? " is-disputed" : ""}`}>
                  <div className="poe-f4b-log__date">
                    <strong>{day(l.date)}</strong>
                    <span>{t("wp.log.hours", { count: l.hours })}</span>
                  </div>
                  <div className="poe-f4b-log__body">
                    <p>{l.note}</p>
                    <p className="poe-muted">
                      {l.taskCodes.map((c) => t(`wp.task.${c}` as Key)).join(", ")}
                    </p>
                    {l.disputed ? (
                      <p className="poe-f4b-log__dispute">
                        {t("sup.queried", { reason: l.disputed })}
                      </p>
                    ) : null}
                  </div>
                  <div className="poe-f4b-log__side">
                    {l.signedOn ? (
                      <StatusChip type="covered" label={t("wp.log.signed")} />
                    ) : (
                      <>
                        <Button
                          size="S"
                          variant="secondary"
                          loading={sign.busy}
                          onClick={async () => {
                            if (await sign.run(l.id)) done("sup.signed_toast");
                          }}
                        >
                          {t("sup.sign")}
                        </Button>
                        <Button
                          size="S"
                          variant="tertiary"
                          onClick={() => {
                            setReason("");
                            setQuery(l.id);
                          }}
                        >
                          {t("sup.query")}
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Widget>
          <Widget
            title={t("sup.tasks")}
            id="sup-tasks"
            empty={d.tasks.length ? null : { title: t("sup.tasks_empty") }}
          >
            <ul className="poe-f4b-logs">
              {d.tasks.map((x) => (
                <li key={x.id} className="poe-f4b-log">
                  <div className="poe-f4b-log__date">
                    <strong>{day(x.completedOn)}</strong>
                  </div>
                  <div className="poe-f4b-log__body">
                    <p>{t(`wp.task.${x.code}` as Key)}</p>
                  </div>
                  <div className="poe-f4b-log__side">
                    {x.confirmedOn ? (
                      <StatusChip type="covered" label={t("wp.tasks.confirmed")} />
                    ) : (
                      <Button
                        size="S"
                        variant="secondary"
                        loading={confirm.busy}
                        onClick={async () => {
                          if (await confirm.run(x.id)) done("sup.confirmed_toast");
                        }}
                      >
                        {t("sup.confirm")}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Widget>
        </div>
        <div className="poe-stack-v">
          <Widget title={t("sup.weeks")} id="sup-weeks">
            <ColumnChart
              data={d.weeks.map((w) => ({ label: day(w.weekStart), value: w.hours }))}
              title={t("wp.weeks.chart")}
              valueLabel={t("wp.weeks.series")}
              unit="h"
              height={140}
            />
          </Widget>
          <Card>
            <CardHeader title={t("sup.completion")} />
            <CardBody>
              {d.completion.blockers.length ? (
                <ul className="poe-f4b-list">
                  {d.completion.blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              ) : (
                <p>{t("sup.nothing_blocking")}</p>
              )}
              <Button
                variant="secondary"
                loading={report.busy}
                onClick={async () => {
                  if (await report.run()) done("sup.report_toast");
                }}
              >
                {t("sup.final_report")}
              </Button>
              <p className="poe-muted">{t("sup.final_report_help")}</p>
            </CardBody>
          </Card>
          <Widget title={t("sup.rule.title")} id="sup-rule">
            <FactList
              items={[
                { label: t("sup.rule.you_confirm"), value: t("sup.rule.you_confirm_value") },
                { label: t("sup.rule.assessor"), value: t("sup.rule.assessor_value") },
              ]}
            />
          </Widget>
        </div>
      </div>
      <Dialog
        open={!!query}
        onClose={() => setQuery(null)}
        title={t("sup.query_title")}
        description={t("sup.query_help")}
        footer={
          <>
            <Button variant="tertiary" onClick={() => setQuery(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              loading={dispute.busy}
              onClick={async () => {
                if (await dispute.run()) {
                  setQuery(null);
                  done("sup.queried_toast");
                }
              }}
            >
              {t("sup.query_send")}
            </Button>
          </>
        }
      >
        <TextArea
          label={t("sup.query_reason")}
          value={reason}
          onChange={setReason}
          rows={3}
          maxLength={400}
        />
        {dispute.error ? (
          <InlineAlert tone="danger" title={dispute.error.title} live>
            {dispute.error.why} {dispute.error.next}
          </InlineAlert>
        ) : null}
      </Dialog>
    </div>
  );
}
