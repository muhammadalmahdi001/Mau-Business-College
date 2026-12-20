import {
  Button,
  DataTable,
  InlineAlert,
  PageHeader,
  StatusChip,
  formatDate,
  useDesign,
  type Column,
} from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import {
  BulletBar,
  ColumnChart,
  FactList,
  Funnel,
  MetricTile,
  RankList,
  SegmentedDonut,
  TileRow,
  Widget,
} from "../dash/widgets";
import type { Consistency, VerifierDashboard } from "./models";
import "./f4c.css";

const dayLabel = (iso: string, locale: string, tz: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: tz }).format(
    new Date(`${iso}T12:00:00Z`),
  );

export function VerifierDashboardPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const nav = useNavigate();
  const r = useResource<VerifierDashboard>("/dash/verifier");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const weekly = d.findings.perWeek.map((x, i, all) => ({
    label: dayLabel(x.weekStart, locale, timeZone),
    value: x.findings,
    highlight: i === all.length - 1,
  }));
  const verdictWeekly = d.findings.perWeek.map((x) => ({
    label: dayLabel(x.weekStart, locale, timeZone),
    value: x.verdicts,
  }));
  return (
    <div className="poe-page poe-f4c">
      <PageHeader
        title={t("vf.title")}
        purpose={t("vf.purpose")}
        primaryAction={
          <>
            <Button variant="secondary" onClick={() => nav("/report")}>
              {t("vr.open")}
            </Button>{" "}
            <Button variant="primary" onClick={() => nav("/")}>
              {t("vf.open_sampling")}
            </Button>
          </>
        }
      />
      <TileRow>
        <MetricTile
          label={t("vf.tile.sample")}
          value={d.sample ? `${d.sample.checked}/${d.sample.selected}` : "–"}
          icon="layers"
          caption={
            d.sample
              ? t("vf.tile.sample_caption", { date: d.sample.drawnOn })
              : t("vf.tile.no_sample")
          }
          meter={
            d.sample && d.sample.selected
              ? Math.round((d.sample.checked / d.sample.selected) * 100)
              : undefined
          }
        />
        <MetricTile
          label={t("vf.tile.findings")}
          value={d.findings.open}
          icon="flag"
          tone={d.findings.critical ? "danger" : d.findings.open ? "warning" : "success"}
          caption={t("vf.tile.findings_caption", { total: d.findings.total })}
        />
        <MetricTile
          label={t("vf.tile.approved")}
          value={d.verdicts.approvedPct === null ? "–" : `${d.verdicts.approvedPct}%`}
          icon="check-circle"
          caption={t("vf.tile.approved_caption", { count: d.verdicts.total })}
        />
        <MetricTile
          label={t("vf.tile.actions")}
          value={d.actions.open}
          icon="clipboard-check"
          tone={d.actions.overdue ? "warning" : "neutral"}
          caption={
            d.actions.overdue
              ? t("vf.tile.overdue", { count: d.actions.overdue })
              : t("vf.tile.none_overdue")
          }
        />
      </TileRow>
      {d.actions.overdue ? (
        <InlineAlert tone="warning" title={t("vf.overdue_title", { count: d.actions.overdue })}>
          {t("vf.overdue_body", { days: d.actions.oldestOverdueDays ?? 0 })}
        </InlineAlert>
      ) : null}
      <div className="poe-grid poe-grid--two">
        <Widget title={t("vf.weeks.title")} id="vf-weeks" kicker={t("vf.weeks.kicker")}>
          <ColumnChart
            data={weekly}
            title={t("vf.weeks.chart")}
            valueLabel={t("vf.tile.findings")}
            height={140}
          />
          <ColumnChart
            data={verdictWeekly}
            title={t("vf.verdicts.chart")}
            valueLabel={t("vf.verdicts")}
            height={110}
          />
        </Widget>
        <Widget
          title={t("vf.severity.title")}
          id="vf-sev"
          empty={
            d.findings.total
              ? null
              : { title: t("vf.severity.empty_title"), description: t("vf.severity.empty_body") }
          }
        >
          <SegmentedDonut
            title={t("vf.severity.chart")}
            centre={d.findings.total}
            centreCaption={t("vf.severity.caption")}
            parts={[
              { label: t("vf.sev.critical"), value: d.findings.critical, tone: "danger" },
              { label: t("vf.sev.major"), value: d.findings.major, tone: "warning" },
              { label: t("vf.sev.minor"), value: d.findings.minor, tone: "neutral" },
            ]}
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("vf.cat.title")}
          id="vf-cat"
          empty={
            d.findings.byCategory.length
              ? null
              : { title: t("vf.cat.empty_title"), description: t("vf.cat.empty_body") }
          }
        >
          <RankList
            title={t("vf.cat.title")}
            empty=""
            items={d.findings.byCategory.map((x) => ({
              id: x.category,
              label: t(`vf.category.${x.category}` as Key),
              value: x.count,
            }))}
          />
        </Widget>
        <Widget
          title={t("vf.sample.title")}
          id="vf-sample"
          empty={
            d.sample
              ? null
              : { title: t("vf.sample.empty_title"), description: t("vf.sample.empty_body") }
          }
        >
          {d.sample ? (
            <>
              <Funnel
                title={t("vf.sample.chart")}
                stages={[
                  { id: "sel", label: t("vf.sample.selected"), value: d.sample.selected },
                  { id: "chk", label: t("vf.sample.checked"), value: d.sample.checked },
                ]}
              />
              <FactList
                items={[
                  { label: t("vf.sample.drawn"), value: d.sample.drawnOn },
                  { label: t("vf.sample.standard"), value: `${d.sample.standardPct}%` },
                  { label: t("vf.sample.new"), value: `${d.sample.newAssessorPct}%` },
                  { label: t("vf.sample.seed"), value: d.sample.seed },
                ]}
              />
            </>
          ) : null}
        </Widget>
      </div>
      <Widget
        title={t("vf.per.title")}
        id="vf-per"
        empty={
          d.perAssessor.length
            ? null
            : { title: t("vf.per.empty_title"), description: t("vf.per.empty_body") }
        }
      >
        {d.perAssessor.map((a) => (
          <BulletBar
            key={a.assessorId}
            label={a.assessorId}
            value={a.selected}
            target={Math.max(1, a.population)}
            unit=""
            caption={t("vf.per.caption", { selected: a.selected, population: a.population })}
            tone="brand"
          />
        ))}
      </Widget>
      <Widget title={t("vf.actions.title")} id="vf-actions">
        <FactList
          items={[
            { label: t("vf.actions.open"), value: d.actions.open },
            { label: t("vf.actions.overdue"), value: d.actions.overdue },
            { label: t("vf.actions.closed"), value: d.actions.closed },
            {
              label: t("vf.actions.mean"),
              value:
                d.actions.meanDaysToClose === null
                  ? "–"
                  : t("as.days", { count: d.actions.meanDaysToClose }),
            },
          ]}
        />
        <Button variant="secondary" onClick={() => nav("/actions")}>
          {t("vf.actions.open_list")}
        </Button>
      </Widget>
    </div>
  );
}

/** Consistency across assessors. Shown as a share against the group average, and only compared when there are enough decisions. */
export function ConsistencyPage() {
  const t = useT();
  const r = useResource<Consistency>("/dash/verifier/consistency");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  type Row = Consistency["assessors"][number];
  const pctCell = (v: number | null) => (v === null ? "–" : `${v}%`);
  const cols: Column<Row>[] = [
    {
      id: "name",
      header: t("cs.col.assessor"),
      primary: true,
      cell: (x) => x.name,
      sortValue: (x) => x.name,
    },
    {
      id: "dec",
      header: t("cs.col.decisions"),
      showOnPhone: true,
      align: "end",
      cell: (x) => x.decisions,
      sortValue: (x) => x.decisions,
    },
    {
      id: "ny",
      header: t("cs.col.not_yet"),
      showOnPhone: true,
      align: "end",
      cell: (x) => pctCell(x.notYetPct),
      sortValue: (x) => x.notYetPct ?? -1,
    },
    {
      id: "dev",
      header: t("cs.col.deviation"),
      align: "end",
      cell: (x) =>
        x.deviation === null || !x.enoughToCompare ? (
          <span className="poe-muted">{t("cs.too_few")}</span>
        ) : (
          <StatusChip
            type={Math.abs(x.deviation) >= 20 ? "waiting" : "covered"}
            label={`${x.deviation > 0 ? "+" : ""}${x.deviation}`}
          />
        ),
      sortValue: (x) => (x.enoughToCompare ? (x.deviation ?? 0) : -999),
    },
    {
      id: "cor",
      header: t("cs.col.corrected"),
      align: "end",
      cell: (x) => pctCell(x.correctedPct),
      sortValue: (x) => x.correctedPct ?? -1,
    },
    {
      id: "rat",
      header: t("cs.col.rationale"),
      align: "end",
      cell: (x) => pctCell(x.rationalePct),
      sortValue: (x) => x.rationalePct ?? -1,
    },
    {
      id: "fin",
      header: t("cs.col.findings"),
      align: "end",
      cell: (x) => (x.openFindings ? `${x.findings} (${x.openFindings})` : x.findings),
      sortValue: (x) => x.findings,
    },
  ];
  return (
    <div className="poe-page poe-f4c">
      <PageHeader title={t("cs.title")} purpose={t("cs.purpose")} />
      <InlineAlert tone="info" title={t("cs.note_title")}>
        {t("cs.note", { min: d.note.minDecisions })}
      </InlineAlert>
      <TileRow>
        <MetricTile
          label={t("cs.tile.group")}
          value={`${d.groupNotYetPct}%`}
          icon="layers"
          caption={t("cs.tile.group_caption")}
        />
        <MetricTile
          label={t("cs.tile.assessors")}
          value={d.assessors.length}
          icon="users"
          caption={t("cs.tile.assessors_caption")}
        />
        <MetricTile
          label={t("cs.tile.far")}
          value={
            d.assessors.filter(
              (a) => a.enoughToCompare && a.deviation !== null && Math.abs(a.deviation) >= 20,
            ).length
          }
          icon="flag"
          caption={t("cs.tile.far_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("cs.table")}
          id="cs-table"
          empty={
            d.assessors.length
              ? null
              : { title: t("cs.empty_title"), description: t("cs.empty_body") }
          }
        >
          <DataTable
            caption={t("cs.table")}
            columns={cols}
            rows={d.assessors}
            rowId={(x) => x.assessorId}
          />
        </Widget>
        <Widget
          title={t("cs.chart.title")}
          id="cs-chart"
          kicker={t("cs.chart.kicker", { group: d.groupNotYetPct })}
        >
          <ColumnChart
            data={d.assessors
              .filter((a) => a.notYetPct !== null)
              .map((a) => ({
                label: a.name.split(" ")[0],
                value: a.notYetPct ?? 0,
                highlight: a.enoughToCompare && Math.abs(a.deviation ?? 0) >= 20,
              }))}
            title={t("cs.chart.alt")}
            valueLabel={t("cs.col.not_yet")}
            unit="%"
            height={160}
          />
        </Widget>
      </div>
    </div>
  );
}
