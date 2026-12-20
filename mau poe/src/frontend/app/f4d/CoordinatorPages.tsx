import { useState } from "react";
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
import { get } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import {
  BulletBar,
  ColumnChart,
  FactList,
  Funnel,
  Gauge,
  MetricTile,
  RankList,
  SegmentedDonut,
  TileRow,
  Widget,
} from "../dash/widgets";
import type {
  CapacityPlan,
  CoordinatorDashboard,
  ExportResult,
  ReportsIndex,
  SlaReport,
} from "./models";
import "./f4d.css";

const day = (iso: string, locale: string, tz: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: tz }).format(
    new Date(`${iso}T12:00:00Z`),
  );

export function CoordinatorDashboardPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const nav = useNavigate();
  const r = useResource<CoordinatorDashboard>("/dash/coordinator");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const flow = d.flow.map((w, i, all) => ({
    label: day(w.weekStart, locale, timeZone),
    value: w.decided,
    highlight: i === all.length - 1,
  }));
  const sub = d.flow.map((w) => ({
    label: day(w.weekStart, locale, timeZone),
    value: w.submitted,
  }));
  return (
    <div className="poe-page poe-f4d">
      <PageHeader title={t("co.title")} purpose={t("co.purpose")} />
      <TileRow className="is-5">
        <MetricTile
          label={t("co.tile.learners")}
          value={d.learners}
          icon="users"
          caption={t("co.tile.learners_caption")}
        />
        <MetricTile
          label={t("co.tile.coverage")}
          value={`${d.coverage.pct}%`}
          icon="check-circle"
          meter={d.coverage.pct}
          caption={t("co.tile.coverage_caption", {
            covered: d.coverage.covered,
            total: d.coverage.total,
          })}
        />
        <MetricTile
          label={t("co.tile.reviews")}
          value={d.reviews.open}
          icon="file"
          tone={d.reviews.overdue ? "warning" : "neutral"}
          caption={
            d.reviews.overdue
              ? t("co.tile.overdue", { count: d.reviews.overdue })
              : t("co.tile.on_time")
          }
          meter={d.reviews.usedPct ?? undefined}
        />
        <MetricTile
          label={t("co.tile.risk")}
          value={d.risk.behind + d.risk.idle}
          icon="flag"
          tone={d.risk.behind + d.risk.idle ? "warning" : "success"}
          caption={t("co.tile.risk_caption", { behind: d.risk.behind, idle: d.risk.idle })}
        />
        <MetricTile
          label={t("co.tile.appeals")}
          value={d.appeals.open}
          icon="flag"
          caption={t("co.tile.appeals_caption", { total: d.appeals.total })}
          onClick={() => nav("/appeals")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget title={t("co.flow.title")} id="co-flow" kicker={t("co.flow.kicker")}>
          <ColumnChart
            data={flow}
            title={t("co.flow.chart")}
            valueLabel={t("co.flow.decided")}
            height={150}
          />
          <ColumnChart
            data={sub}
            title={t("co.flow.chart_sub")}
            valueLabel={t("co.flow.submitted")}
            height={110}
          />
          <p className="poe-muted">
            {t("co.flow.note", {
              submitted: d.throughput.submitted.current,
              decided: d.throughput.decided.current,
            })}
          </p>
        </Widget>
        <Widget title={t("co.states.title")} id="co-states">
          <Funnel
            title={t("co.states.chart")}
            stages={d.states.map((s) => ({
              id: s.state,
              label: t(`ld.state.${s.state}` as Key),
              value: s.count,
            }))}
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("co.risk.title")}
          id="co-risk"
          empty={
            d.atRisk.length
              ? null
              : { title: t("co.risk.empty_title"), description: t("co.risk.empty_body") }
          }
        >
          <ul className="poe-f4d-rows">
            {d.atRisk.map((x) => (
              <li key={x.portfolioId} className="poe-f4d-row">
                <div className="poe-f4d-row__main">
                  <strong>{x.name}</strong>
                  <span className="poe-muted">{t("co.risk.covered", { pct: x.coveredPct })}</span>
                </div>
                <StatusChip
                  type={x.reason === "behind" ? "missing" : "waiting"}
                  label={
                    x.reason === "behind"
                      ? t("co.risk.behind")
                      : t("co.risk.idle", { count: x.idleDays ?? 0 })
                  }
                />
              </li>
            ))}
          </ul>
        </Widget>
        <Widget
          title={t("co.units.title")}
          id="co-units"
          empty={d.units.length ? null : { title: t("co.units.empty") }}
        >
          {d.units.map((u) => (
            <BulletBar
              key={u.id}
              label={`${u.code} ${u.title}`}
              value={u.coveredPct}
              target={100}
              unit="%"
              tone={u.coveredPct >= 75 ? "success" : u.coveredPct >= 40 ? "brand" : "warning"}
            />
          ))}
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget
          title={t("co.cap.title")}
          id="co-cap"
          action={
            <Button variant="tertiary" size="S" onClick={() => nav("/dash/capacity")}>
              {t("co.cap.open")}
            </Button>
          }
        >
          <Gauge
            value={d.reviews.usedPct ?? 0}
            max={150}
            title={t("co.cap.chart")}
            caption={
              d.reviews.capacity
                ? t("co.cap.caption", { open: d.reviews.open, capacity: d.reviews.capacity })
                : t("co.cap.none")
            }
            thresholds={{ warn: 80, bad: 100, higherIsWorse: true }}
          />
        </Widget>
        <Widget title={t("co.placement.title")} id="co-placement">
          <FactList
            items={[
              { label: t("co.placement.count"), value: d.placements.total },
              { label: t("co.placement.hours"), value: d.placements.hoursSigned },
              { label: t("co.appeals.upheld"), value: d.appeals.upheld },
            ]}
          />
        </Widget>
      </div>
    </div>
  );
}

export function CapacityPage() {
  const t = useT();
  const r = useResource<CapacityPlan>("/dash/coordinator/capacity");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  type Row = CapacityPlan["assessors"][number];
  const cols: Column<Row>[] = [
    {
      id: "name",
      header: t("cp.col.assessor"),
      primary: true,
      cell: (x) => (x.onLeave ? `${x.name} (${t("cp.on_leave")})` : x.name),
      sortValue: (x) => x.name,
    },
    {
      id: "open",
      header: t("cp.col.open"),
      showOnPhone: true,
      align: "end",
      cell: (x) => `${x.open}/${x.capacity}`,
      sortValue: (x) => x.open,
    },
    {
      id: "used",
      header: t("cp.col.used"),
      showOnPhone: true,
      align: "end",
      cell: (x) =>
        x.usedPct === null ? (
          "–"
        ) : (
          <StatusChip
            type={x.usedPct > 100 ? "missing" : x.usedPct >= 80 ? "waiting" : "covered"}
            label={`${x.usedPct}%`}
          />
        ),
      sortValue: (x) => x.usedPct ?? -1,
    },
    {
      id: "over",
      header: t("cp.col.overdue"),
      align: "end",
      cell: (x) => x.overdue,
      sortValue: (x) => x.overdue,
    },
    {
      id: "old",
      header: t("cp.col.oldest"),
      align: "end",
      cell: (x) => t("as.days", { count: x.oldestDays }),
      sortValue: (x) => x.oldestDays,
    },
    {
      id: "fin",
      header: t("cp.col.finished"),
      align: "end",
      cell: (x) => x.finished28,
      sortValue: (x) => x.finished28,
    },
    {
      id: "clear",
      header: t("cp.col.clear"),
      align: "end",
      cell: (x) => (x.weeksToClear === null ? "–" : t("cp.weeks", { count: x.weeksToClear })),
      sortValue: (x) => x.weeksToClear ?? 999,
    },
  ];
  return (
    <div className="poe-page poe-f4d">
      <PageHeader title={t("cp.title")} purpose={t("cp.purpose")} />
      <TileRow>
        <MetricTile
          label={t("cp.tile.capacity")}
          value={d.totals.capacity}
          icon="layers"
          caption={t("cp.tile.capacity_caption")}
        />
        <MetricTile
          label={t("cp.tile.open")}
          value={d.totals.open}
          icon="file"
          caption={t("cp.tile.open_caption")}
          meter={
            d.totals.capacity ? Math.round((d.totals.open / d.totals.capacity) * 100) : undefined
          }
        />
        <MetricTile
          label={t("cp.tile.room")}
          value={d.totals.room}
          icon="check-circle"
          tone={d.totals.room ? "success" : "warning"}
          caption={t("cp.tile.room_caption")}
        />
        <MetricTile
          label={t("cp.tile.over")}
          value={d.totals.overloaded}
          icon="flag"
          tone={d.totals.overloaded ? "warning" : "success"}
          caption={t("cp.tile.over_caption", { leave: d.totals.onLeave })}
        />
      </TileRow>
      {d.totals.overloaded ? (
        <InlineAlert tone="warning" title={t("cp.over_title", { count: d.totals.overloaded })}>
          {t("cp.over_body")}
        </InlineAlert>
      ) : null}
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("cp.table")}
          id="cp-table"
          empty={
            d.assessors.length
              ? null
              : { title: t("cp.empty_title"), description: t("cp.empty_body") }
          }
        >
          <DataTable
            caption={t("cp.table")}
            columns={cols}
            rows={d.assessors}
            rowId={(x) => x.assessorId}
          />
        </Widget>
        <Widget title={t("cp.chart.title")} id="cp-chart">
          <ColumnChart
            data={d.assessors.map((a) => ({
              label: a.name.split(" ")[0],
              value: a.usedPct ?? 0,
              highlight: (a.usedPct ?? 0) > 100,
            }))}
            title={t("cp.chart.alt")}
            valueLabel={t("cp.col.used")}
            unit="%"
            height={160}
          />
        </Widget>
      </div>
    </div>
  );
}

export function SlaPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<SlaReport>("/dash/coordinator/sla");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const dayText = (n: number | null) => (n === null ? "–" : t("as.days", { count: n }));
  type Row = SlaReport["byAssessor"][number];
  const cols: Column<Row>[] = [
    {
      id: "name",
      header: t("sla.col.assessor"),
      primary: true,
      cell: (x) => x.name,
      sortValue: (x) => x.name,
    },
    {
      id: "fin",
      header: t("sla.col.finished"),
      align: "end",
      cell: (x) => x.finished,
      sortValue: (x) => x.finished,
    },
    {
      id: "med",
      header: t("sla.col.median"),
      showOnPhone: true,
      align: "end",
      cell: (x) => dayText(x.medianDays),
      sortValue: (x) => x.medianDays,
    },
    {
      id: "on",
      header: t("sla.col.on_time"),
      showOnPhone: true,
      align: "end",
      cell: (x) => (
        <StatusChip
          type={x.onTimePct >= 90 ? "covered" : x.onTimePct >= 70 ? "waiting" : "missing"}
          label={`${x.onTimePct}%`}
        />
      ),
      sortValue: (x) => x.onTimePct,
    },
  ];
  return (
    <div className="poe-page poe-f4d">
      <PageHeader title={t("sla.title")} purpose={t("sla.purpose")} />
      <TileRow>
        <MetricTile
          label={t("sla.tile.on_time")}
          value={d.onTimePct === null ? "–" : `${d.onTimePct}%`}
          icon="check-circle"
          meter={d.onTimePct ?? undefined}
          caption={t("sla.tile.on_time_caption", { count: d.finished })}
        />
        <MetricTile
          label={t("sla.tile.median")}
          value={dayText(d.medianDays)}
          icon="clock"
          caption={t("sla.tile.median_caption")}
        />
        <MetricTile
          label={t("sla.tile.p90")}
          value={dayText(d.p90Days)}
          icon="history"
          caption={t("sla.tile.p90_caption")}
        />
        <MetricTile
          label={t("sla.tile.escalated")}
          value={d.open.escalated}
          icon="flag"
          tone={d.open.escalated ? "warning" : "success"}
          caption={t("sla.tile.escalated_caption", { overdue: d.open.overdue })}
        />
      </TileRow>
      <div className="poe-grid poe-grid--two">
        <Widget title={t("sla.weekly.title")} id="sla-weekly" kicker={t("sla.weekly.kicker")}>
          <ColumnChart
            data={d.weekly.map((w) => ({
              label: day(w.weekStart, locale, timeZone),
              value: w.onTimePct ?? 0,
            }))}
            title={t("sla.weekly.chart")}
            valueLabel={t("sla.tile.on_time")}
            unit="%"
            height={150}
          />
        </Widget>
        <Widget title={t("sla.dist.title")} id="sla-dist">
          <ColumnChart
            data={d.buckets.map((b) => ({ label: t(`sla.bucket.${b.id}` as Key), value: b.count }))}
            title={t("sla.dist.chart")}
            valueLabel={t("sla.dist.series")}
            height={150}
          />
        </Widget>
      </div>
      <Widget
        title={t("sla.by.title")}
        id="sla-by"
        empty={
          d.byAssessor.length
            ? null
            : { title: t("sla.by.empty_title"), description: t("sla.by.empty_body") }
        }
      >
        <DataTable
          caption={t("sla.by.title")}
          columns={cols}
          rows={d.byAssessor}
          rowId={(x) => x.assessorId}
        />
        <p className="poe-muted">{t("sla.note")}</p>
      </Widget>
    </div>
  );
}

function saveCsv(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exports for meetings. Each export is recorded in the audit trail with who took it and how many rows it held. */
export function ReportsPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<ReportsIndex>("/dash/coordinator/reports");
  const [kind, setKind] = useState<string | null>(null);
  const run = useAction(async (k: string) => {
    const res = await get<ExportResult>(`/dash/coordinator/export/${k}`);
    saveCsv(res.filename, res.csv);
    return res;
  });
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  return (
    <div className="poe-page poe-f4d">
      <PageHeader title={t("rp.title")} purpose={t("rp.purpose")} />
      <InlineAlert tone="info" title={t("rp.audit_title")}>
        {t("rp.audit_body")}
      </InlineAlert>
      {run.error ? (
        <InlineAlert tone="danger" title={run.error.title} live>
          {run.error.why} {run.error.next}
        </InlineAlert>
      ) : null}
      <div className="poe-grid poe-grid--three">
        {d.reports.map((x) => (
          <Widget key={x.kind} title={t(`rp.kind.${x.kind}` as Key)} id={`rp-${x.kind}`}>
            <p>{t(`rp.kind.${x.kind}_body` as Key)}</p>
            <p className="poe-muted">{t("rp.rows", { count: x.rows })}</p>
            <Button
              variant="secondary"
              leadingIcon="download"
              loading={run.busy && kind === x.kind}
              onClick={async () => {
                setKind(x.kind);
                if (await run.run(x.kind)) r.reload();
              }}
            >
              {t("rp.download")}
            </Button>
          </Widget>
        ))}
      </div>
      <Widget
        title={t("rp.recent")}
        id="rp-recent"
        empty={
          d.recent.length
            ? null
            : { title: t("rp.recent_empty_title"), description: t("rp.recent_empty_body") }
        }
      >
        <ul className="poe-f4d-rows">
          {d.recent.map((x) => (
            <li key={`${x.at}${x.kind}`} className="poe-f4d-row">
              <div className="poe-f4d-row__main">
                <strong>{t(`rp.kind.${x.kind}` as Key)}</strong>
                <span className="poe-muted">{x.by}</span>
              </div>
              <span className="poe-muted">
                {t("rp.rows", { count: x.rows })} · {formatDate(x.at, locale, timeZone)}
              </span>
            </li>
          ))}
        </ul>
      </Widget>
    </div>
  );
}
