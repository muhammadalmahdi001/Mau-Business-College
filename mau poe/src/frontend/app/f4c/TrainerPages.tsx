import { DataTable, PageHeader, StatusChip, formatDate, useDesign, type Column } from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import {
  ActivityGrid,
  ColumnChart,
  Funnel,
  Gauge,
  MetricTile,
  RankList,
  SegmentedDonut,
  TileRow,
  Widget,
} from "../dash/widgets";
import type { TrainerCohort, TrainerDashboard } from "./models";
import "./f4c.css";

export function TrainerDashboardPage() {
  const t = useT();
  const nav = useNavigate();
  const { locale, timeZone } = useDesign();
  const r = useResource<TrainerDashboard>("/dash/trainer");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const engagement = [
    { label: t("td.eng.active"), value: d.engagement.active, tone: "success" as const },
    { label: t("td.eng.quiet"), value: d.engagement.quiet, tone: "warning" as const },
    { label: t("td.eng.idle"), value: d.engagement.idle, tone: "danger" as const },
  ];
  return (
    <div className="poe-page poe-f4c">
      <PageHeader title={t("td.title")} purpose={t("td.purpose")} />
      <TileRow>
        <MetricTile
          label={t("td.tile.learners")}
          value={d.learners}
          icon="users"
          caption={t("td.tile.learners_caption")}
        />
        <MetricTile
          label={t("td.tile.coverage")}
          value={`${d.coverage.meanPct}%`}
          icon="check-circle"
          meter={d.coverage.meanPct}
          caption={t("td.tile.coverage_caption", {
            covered: d.coverage.covered,
            total: d.coverage.total,
          })}
        />
        <MetricTile
          label={t("td.tile.active")}
          value={`${d.activity.activeLearners7}/${d.learners}`}
          icon="chart-bars"
          caption={t("td.tile.active_caption", { count: d.activity.last7 })}
        />
        <MetricTile
          label={t("td.tile.returned")}
          value={d.returned.items}
          icon="flag"
          tone={d.returned.items ? "warning" : "success"}
          caption={t("td.tile.returned_caption", { count: d.returned.learners })}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget title={t("td.activity.title")} id="td-activity" kicker={t("td.activity.kicker")}>
          <ActivityGrid
            days={Object.fromEntries(d.activity.perDay.map((x) => [x.day, x.count]))}
            end={d.activity.perDay[d.activity.perDay.length - 1]?.day ?? ""}
            weeks={4}
            weekdayLabels={["M", "T", "W", "T", "F", "S", "S"]}
            title={t("td.activity.chart")}
            cellLabel={(day, count) =>
              t("td.activity.cell", {
                count,
                date: formatDate(`${day}T12:00:00Z`, locale, timeZone),
              })
            }
            lessLabel={t("ld.activity.less")}
            moreLabel={t("ld.activity.more")}
          />
        </Widget>
        <Widget title={t("td.eng.title")} id="td-eng">
          <SegmentedDonut
            title={t("td.eng.chart")}
            centre={d.learners}
            centreCaption={t("td.tile.learners_caption")}
            parts={engagement}
          />
          <p className="poe-muted">{t("td.eng.rule")}</p>
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("td.nudge.title")}
          id="td-nudge"
          action={null}
          empty={
            d.needsNudge.length
              ? null
              : { title: t("td.nudge.empty_title"), description: t("td.nudge.empty_body") }
          }
        >
          <ul className="poe-f4c-rows">
            {d.needsNudge.map((n) => (
              <li key={n.portfolioId} className="poe-f4c-row">
                <div className="poe-f4c-row__main">
                  <strong>{n.name}</strong>
                  <span className="poe-muted">{t("td.nudge.covered", { pct: n.coveredPct })}</span>
                </div>
                <StatusChip
                  type={(n.idleDays ?? 0) >= 14 ? "missing" : "waiting"}
                  label={t("td.nudge.idle", { count: n.idleDays ?? 0 })}
                />
              </li>
            ))}
          </ul>
        </Widget>
        <Widget
          title={t("td.movers.title")}
          id="td-movers"
          empty={
            d.topMovers.length
              ? null
              : { title: t("td.movers.empty_title"), description: t("td.movers.empty_body") }
          }
        >
          <RankList
            title={t("td.movers.title")}
            empty=""
            items={d.topMovers.map((m) => ({
              id: m.portfolioId,
              label: m.name,
              value: m.added,
              caption: t("td.movers.caption"),
            }))}
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget title={t("td.dist.title")} id="td-dist">
          <ColumnChart
            data={d.distribution}
            title={t("td.dist.chart")}
            valueLabel={t("td.tile.learners")}
            height={150}
          />
        </Widget>
        <Widget title={t("td.stage.title")} id="td-stage">
          <Funnel
            title={t("td.stage.chart")}
            stages={d.states.map((s) => ({
              id: s.state,
              label: t(`ld.state.${s.state}` as Key),
              value: s.count,
            }))}
          />
        </Widget>
      </div>
      <Widget title={t("td.kinds.title")} id="td-kinds">
        <ColumnChart
          data={d.evidenceKinds.map((k) => ({
            label: t(`ld.kind.${k.kind}` as Key),
            value: k.count,
          }))}
          title={t("td.kinds.chart")}
          valueLabel={t("td.kinds.series")}
          height={130}
        />
        <div className="poe-f4c-gauge">
          <Gauge
            value={d.coverage.meanPct}
            title={t("td.gauge.chart")}
            caption={`${d.coverage.meanPct}% ${t("td.tile.coverage")}`}
          />
        </div>
      </Widget>
      <p>
        <button className="poe-link" onClick={() => nav("/dash/cohort")}>
          {t("td.open_cohort")}
        </button>
      </p>
    </div>
  );
}

export function TrainerCohortPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const nav = useNavigate();
  const r = useResource<TrainerCohort>("/dash/trainer/cohort");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  type Row = TrainerCohort["learners"][number];
  const cols: Column<Row>[] = [
    {
      id: "name",
      header: t("tc.col.learner"),
      primary: true,
      cell: (x) => x.name,
      sortValue: (x) => x.name,
    },
    {
      id: "cov",
      header: t("tc.col.coverage"),
      showOnPhone: true,
      cell: (x) => `${x.covered}/${x.total} (${x.coveredPct}%)`,
      sortValue: (x) => x.coveredPct,
    },
    {
      id: "wait",
      header: t("tc.col.waiting"),
      align: "end",
      cell: (x) => x.waiting,
      sortValue: (x) => x.waiting,
    },
    {
      id: "ret",
      header: t("tc.col.returned"),
      align: "end",
      cell: (x) => (x.returned ? <StatusChip type="waiting" label={String(x.returned)} /> : 0),
      sortValue: (x) => x.returned,
    },
    {
      id: "idle",
      header: t("tc.col.idle"),
      align: "end",
      cell: (x) => (x.idleDays === null ? "–" : t("as.days", { count: x.idleDays })),
      sortValue: (x) => x.idleDays ?? -1,
    },
    {
      id: "due",
      header: t("tc.col.due"),
      showOnPhone: true,
      cell: (x) => (x.dueAt ? formatDate(x.dueAt, locale, timeZone) : "–"),
      sortValue: (x) => x.dueAt ?? "",
    },
    { id: "state", header: t("tc.col.state"), cell: (x) => t(`ld.state.${x.state}` as Key) },
  ];
  return (
    <div className="poe-page poe-f4c">
      <PageHeader title={t("tc.title")} purpose={t("tc.purpose")} />
      <TileRow>
        <MetricTile
          label={t("tc.tile.learners")}
          value={d.totals.learners}
          icon="users"
          caption={t("td.tile.learners_caption")}
        />
        <MetricTile
          label={t("tc.tile.evidence")}
          value={d.totals.evidence}
          icon="file"
          caption={t("tc.tile.evidence_caption")}
        />
        <MetricTile
          label={t("tc.tile.returned")}
          value={d.totals.returned}
          icon="flag"
          tone={d.totals.returned ? "warning" : "success"}
          caption={t("tc.tile.returned_caption")}
        />
        <MetricTile
          label={t("tc.tile.due")}
          value={d.totals.dueSoon}
          icon="calendar"
          caption={t("tc.tile.due_caption")}
        />
      </TileRow>
      <Widget
        title={t("tc.table")}
        id="tc-table"
        empty={
          d.learners.length ? null : { title: t("tc.empty_title"), description: t("tc.empty_body") }
        }
      >
        <DataTable
          caption={t("tc.table")}
          columns={cols}
          rows={d.learners}
          rowId={(x) => x.portfolioId}
          onRowOpen={(x) => nav(`/learners?open=${x.portfolioId}`)}
          pageSize={20}
        />
      </Widget>
    </div>
  );
}
