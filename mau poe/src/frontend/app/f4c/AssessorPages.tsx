import { useState } from "react";
import {
  Button,
  DataTable,
  PageHeader,
  Select,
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
  Gauge,
  MetricTile,
  RankList,
  SegmentedDonut,
  TileRow,
  Widget,
} from "../dash/widgets";
import type { AssessorDashboard, AssessorDecisions, AssessorLearners, LearnerRow } from "./models";
import "./f4c.css";

const dayLabel = (iso: string, locale: string, tz: string) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: tz }).format(
    new Date(`${iso}T12:00:00Z`),
  );
const OUTCOME_CHIP = { competent: "covered", not_yet_competent: "waiting" } as const;

/** The assessor's own workload and what they have decided. Counts only; it does not compare assessors. */
export function AssessorDashboardPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const nav = useNavigate();
  const r = useResource<AssessorDashboard>("/dash/assessor");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const w = d.workload;
  const weekly = d.perWeek.map((x, i, all) => ({
    label: dayLabel(x.weekStart, locale, timeZone),
    value: x.decisions,
    highlight: i === all.length - 1,
  }));
  const feedbackWeekly = d.perWeek.map((x) => ({
    label: dayLabel(x.weekStart, locale, timeZone),
    value: x.feedback,
  }));
  return (
    <div className="poe-page poe-f4c">
      <PageHeader
        title={t("as.title")}
        purpose={t("as.purpose")}
        primaryAction={
          <Button variant="primary" onClick={() => nav("/")}>
            {t("as.open_queue")}
          </Button>
        }
      />
      <TileRow>
        <MetricTile
          label={t("as.tile.open")}
          value={w.open}
          icon="file"
          caption={
            w.capacity
              ? t("as.tile.of_capacity", { capacity: w.capacity })
              : t("as.tile.no_capacity")
          }
          meter={w.usedPct ?? undefined}
          tone={w.usedPct !== null && w.usedPct > 100 ? "warning" : "neutral"}
        />
        <MetricTile
          label={t("as.tile.overdue")}
          value={w.overdue}
          icon="clock"
          tone={w.overdue ? "danger" : "success"}
          caption={w.dueSoon ? t("as.tile.due_soon", { count: w.dueSoon }) : t("as.tile.none_soon")}
        />
        <MetricTile
          label={t("as.tile.decisions")}
          value={d.thisWeek.decisions.current}
          icon="document-check"
          delta={{
            change: d.thisWeek.decisions.change,
            label: t("as.tile.delta", { change: d.thisWeek.decisions.change }),
          }}
          spark={{ points: d.spark.points, title: t("as.weeks.chart") }}
          caption={t("as.tile.decisions_caption")}
        />
        <MetricTile
          label={t("as.tile.turnaround")}
          value={
            d.turnaround.medianDays === null
              ? "–"
              : t("as.days", { count: d.turnaround.medianDays })
          }
          icon="history"
          caption={
            d.turnaround.onTimePct === null
              ? t("as.tile.no_reviews")
              : t("as.tile.on_time", { pct: d.turnaround.onTimePct })
          }
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("as.queue.title")}
          id="as-queue"
          action={
            <Button variant="tertiary" size="S" onClick={() => nav("/")}>
              {t("as.open_queue")}
            </Button>
          }
          empty={
            d.queue.length
              ? null
              : { title: t("as.queue.empty_title"), description: t("as.queue.empty_body") }
          }
        >
          <ul className="poe-f4c-rows">
            {d.queue.map((q) => (
              <li key={q.portfolioId} className="poe-f4c-row">
                <div className="poe-f4c-row__main">
                  <strong>{q.learner}</strong>
                  <span className="poe-muted">
                    {t("as.queue.assigned", { date: formatDate(q.assigned, locale, timeZone) })}
                  </span>
                </div>
                <StatusChip
                  type={q.daysLeft < 0 ? "missing" : q.daysLeft <= 2 ? "waiting" : "neutral"}
                  label={
                    q.daysLeft < 0
                      ? t("as.queue.overdue", { count: -q.daysLeft })
                      : t("as.queue.due", { count: q.daysLeft })
                  }
                />
                <Button
                  variant="secondary"
                  size="S"
                  onClick={() => nav(`/review/${q.portfolioId}`)}
                >
                  {t("as.queue.open")}
                </Button>
              </li>
            ))}
          </ul>
        </Widget>
        <Widget title={t("as.age.title")} id="as-age" kicker={t("as.age.kicker")}>
          <BulletBar
            label={t("as.age.fresh")}
            value={d.ageing.fresh}
            target={Math.max(1, w.open)}
            tone="success"
            unit=""
          />
          <BulletBar
            label={t("as.age.week")}
            value={d.ageing.week}
            target={Math.max(1, w.open)}
            tone="warning"
            unit=""
          />
          <BulletBar
            label={t("as.age.stale")}
            value={d.ageing.stale}
            target={Math.max(1, w.open)}
            tone="danger"
            unit=""
          />
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget title={t("as.weeks.title")} id="as-weeks" kicker={t("as.weeks.kicker")}>
          <ColumnChart
            data={weekly}
            title={t("as.weeks.chart")}
            valueLabel={t("as.tile.decisions")}
            height={150}
          />
        </Widget>
        <Widget
          title={t("as.outcomes.title")}
          id="as-outcomes"
          empty={
            d.outcomes.total
              ? null
              : { title: t("as.outcomes.empty_title"), description: t("as.outcomes.empty_body") }
          }
        >
          <SegmentedDonut
            title={t("as.outcomes.chart")}
            centre={d.outcomes.total}
            centreCaption={t("as.outcomes.caption")}
            parts={[
              { label: t("as.outcome.competent"), value: d.outcomes.competent, tone: "success" },
              { label: t("as.outcome.not_yet"), value: d.outcomes.notYet, tone: "warning" },
              { label: t("as.outcome.other"), value: d.outcomes.other, tone: "neutral" },
            ]}
          />
          <p className="poe-muted">{t("as.outcomes.corrected", { count: d.outcomes.corrected })}</p>
        </Widget>
      </div>
      <div className="poe-grid poe-grid--two">
        <Widget title={t("as.fb.title")} id="as-fb">
          <div className="poe-f4c-gauge">
            <Gauge
              value={d.feedback.readPct ?? 0}
              title={t("as.fb.chart")}
              caption={
                d.feedback.readPct === null
                  ? t("as.fb.none")
                  : t("as.fb.read", { pct: d.feedback.readPct })
              }
            />
            <FactList
              items={[
                { label: t("as.fb.given"), value: d.feedback.given },
                { label: t("as.fb.read_count"), value: d.feedback.acknowledged },
                { label: t("as.fb.awaiting"), value: d.feedback.awaiting },
              ]}
            />
          </div>
          <ColumnChart
            data={feedbackWeekly}
            title={t("as.fb.weekly")}
            valueLabel={t("as.fb.given")}
            height={110}
          />
        </Widget>
        <Widget title={t("as.turn.title")} id="as-turn">
          <FactList
            items={[
              {
                label: t("as.turn.median"),
                value:
                  d.turnaround.medianDays === null
                    ? "–"
                    : t("as.days", { count: d.turnaround.medianDays }),
              },
              {
                label: t("as.turn.recent"),
                value:
                  d.turnaround.recentMedianDays === null
                    ? "–"
                    : t("as.days", { count: d.turnaround.recentMedianDays }),
              },
              {
                label: t("as.turn.mean"),
                value:
                  d.turnaround.meanDays === null
                    ? "–"
                    : t("as.days", { count: d.turnaround.meanDays }),
              },
              { label: t("as.turn.completed"), value: d.turnaround.completed },
              { label: t("as.turn.learners"), value: d.totals.learners },
            ]}
          />
          <p className="poe-muted">{t("as.turn.note")}</p>
        </Widget>
      </div>
    </div>
  );
}

/** Every decision the assessor has recorded, with a filter and the history behind each one. */
export function AssessorDecisionsPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const nav = useNavigate();
  const [outcome, setOutcome] = useState("");
  const [limit, setLimit] = useState(25);
  const r = useResource<AssessorDecisions>(
    `/dash/assessor/decisions?limit=${limit}${outcome ? `&outcome=${outcome}` : ""}`,
    [outcome, limit],
  );
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  type Row = AssessorDecisions["items"][number];
  const cols: Column<Row>[] = [
    {
      id: "date",
      header: t("asd.col.date"),
      cell: (x) => formatDate(x.decidedAt, locale, timeZone),
      sortValue: (x) => x.decidedAt,
    },
    {
      id: "learner",
      header: t("asd.col.learner"),
      primary: true,
      cell: (x) => x.learner,
      sortValue: (x) => x.learner,
    },
    {
      id: "criterion",
      header: t("asd.col.criterion"),
      cell: (x) => (x.criterion ? `${x.criterion.code} ${x.criterion.text}` : t("asd.whole_unit")),
    },
    {
      id: "outcome",
      header: t("asd.col.outcome"),
      showOnPhone: true,
      cell: (x) => (
        <StatusChip
          type={OUTCOME_CHIP[x.outcome as keyof typeof OUTCOME_CHIP] ?? "neutral"}
          label={t(
            `as.outcome.${x.outcome === "not_yet_competent" ? "not_yet" : x.outcome === "competent" ? "competent" : "other"}` as Key,
          )}
        />
      ),
    },
    {
      id: "rev",
      header: t("asd.col.version"),
      align: "end",
      cell: (x) => x.revision,
      sortValue: (x) => x.revision,
    },
    {
      id: "open",
      header: "",
      cell: (x) => (
        <Button variant="tertiary" size="S" onClick={() => nav(`/review/${x.portfolioId}`)}>
          {t("asd.open")}
        </Button>
      ),
    },
  ];
  return (
    <div className="poe-page poe-f4c">
      <PageHeader title={t("asd.title")} purpose={t("asd.purpose")} />
      <TileRow>
        <MetricTile
          label={t("asd.tile.all")}
          value={d.counts.all}
          icon="document-check"
          caption={t("asd.tile.all_caption")}
        />
        <MetricTile
          label={t("asd.tile.competent")}
          value={d.counts.competent}
          icon="check-circle"
          tone="success"
          caption={t("asd.tile.competent_caption")}
        />
        <MetricTile
          label={t("asd.tile.not_yet")}
          value={d.counts.not_yet_competent}
          icon="flag"
          caption={t("asd.tile.not_yet_caption")}
        />
        <MetricTile
          label={t("asd.tile.rationale")}
          value={d.rationaleMedianChars}
          icon="file"
          caption={t("asd.tile.rationale_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("asd.list")}
          id="asd-list"
          empty={
            d.items.length
              ? null
              : { title: t("asd.empty_title"), description: t("asd.empty_body") }
          }
          action={
            <Select
              label={t("asd.filter")}
              value={outcome}
              onChange={setOutcome}
              width="sm"
              options={[
                { value: "", label: t("asd.filter_all") },
                { value: "competent", label: t("as.outcome.competent") },
                { value: "not_yet_competent", label: t("as.outcome.not_yet") },
              ]}
            />
          }
        >
          <DataTable caption={t("asd.list")} columns={cols} rows={d.items} rowId={(x) => x.id} />
          {d.next ? (
            <Button variant="secondary" onClick={() => setLimit(limit + 25)}>
              {t("asd.more", { shown: d.items.length, total: d.total })}
            </Button>
          ) : null}
        </Widget>
        <Widget title={t("asd.months")} id="asd-months" kicker={t("asd.months_kicker")}>
          <ColumnChart
            data={d.months.map((m) => ({ label: m.month, value: m.count }))}
            title={t("asd.months_chart")}
            valueLabel={t("asd.tile.all")}
            height={150}
          />
          <RankList
            title={t("asd.months")}
            empty=""
            items={d.months.map((m) => ({
              id: m.month,
              label: m.month,
              value: m.notYet,
              caption: t("asd.not_yet_of", { total: m.count }),
            }))}
          />
        </Widget>
      </div>
    </div>
  );
}

/** The assessor's own learners: coverage, what is waiting on them and who has gone quiet. */
export function AssessorLearnersPage() {
  const t = useT();
  const nav = useNavigate();
  const r = useResource<AssessorLearners>("/dash/assessor/learners");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const cols: Column<LearnerRow>[] = [
    {
      id: "name",
      header: t("asl.col.learner"),
      primary: true,
      cell: (x) => x.name,
      sortValue: (x) => x.name,
    },
    {
      id: "cover",
      header: t("asl.col.coverage"),
      showOnPhone: true,
      cell: (x) => `${x.covered}/${x.total} (${x.coveredPct}%)`,
      sortValue: (x) => x.coveredPct,
    },
    {
      id: "waiting",
      header: t("asl.col.waiting"),
      showOnPhone: true,
      align: "end",
      cell: (x) => x.waiting,
      sortValue: (x) => x.waiting,
    },
    {
      id: "idle",
      header: t("asl.col.idle"),
      align: "end",
      cell: (x) => (x.idleDays === null ? "–" : t("as.days", { count: x.idleDays })),
      sortValue: (x) => x.idleDays ?? -1,
    },
    { id: "state", header: t("asl.col.state"), cell: (x) => t(`ld.state.${x.state}` as Key) },
  ];
  return (
    <div className="poe-page poe-f4c">
      <PageHeader title={t("asl.title")} purpose={t("asl.purpose")} />
      <TileRow>
        <MetricTile
          label={t("asl.tile.learners")}
          value={d.totals.learners}
          icon="users"
          caption={t("asl.tile.learners_caption")}
        />
        <MetricTile
          label={t("asl.tile.waiting")}
          value={d.totals.waiting}
          icon="file"
          caption={t("asl.tile.waiting_caption")}
        />
        <MetricTile
          label={t("asl.tile.idle")}
          value={d.totals.idle}
          icon="clock"
          tone={d.totals.idle ? "warning" : "success"}
          caption={t("asl.tile.idle_caption")}
        />
      </TileRow>
      <div className="poe-grid poe-grid--main-rev">
        <Widget
          title={t("asl.list")}
          id="asl-list"
          empty={
            d.learners.length
              ? null
              : { title: t("asl.empty_title"), description: t("asl.empty_body") }
          }
        >
          <DataTable
            caption={t("asl.list")}
            columns={cols}
            rows={d.learners}
            rowId={(x) => x.portfolioId}
            onRowOpen={(x) => nav(`/review/${x.portfolioId}`)}
            pageSize={15}
          />
        </Widget>
        <Widget title={t("asl.dist")} id="asl-dist">
          <ColumnChart
            data={d.buckets}
            title={t("asl.dist_chart")}
            valueLabel={t("asl.tile.learners")}
            height={150}
          />
        </Widget>
      </div>
    </div>
  );
}
