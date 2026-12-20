import {
  Card,
  CardBody,
  CardHeader,
  CriteriaMatrix,
  EmptyState,
  InlineAlert,
  LineChart,
  PageHeader,
  ProgressBar,
  StackedBar,
  StatusChip,
  formatDate,
  useDesign,
} from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import { useNavigate } from "../router";
import { GoButton, LoadError, PageSkeleton } from "../ui";
import type { ProgressModel } from "../models";

export function ProgressPage() {
  const t = useT();
  const go = useNavigate();
  const { locale, timeZone } = useDesign();
  const r = useResource<ProgressModel>("/progress");
  if (r.error)
    return <LoadError error={r.error} onRetry={r.reload} titleKey="progress.error.title" />;
  if (!r.data) return <PageSkeleton />;
  const m = r.data;
  const tr = m.trend;
  return (
    <div className="poe-page">
      <PageHeader
        title={t("progress.title")}
        purpose={t("progress.purpose")}
        primaryAction={
          <GoButton href="/evidence/new" variant="primary" leadingIcon="camera">
            {t("nav.add_evidence")}
          </GoButton>
        }
      />
      {m.provisional ? <InlineAlert tone="info">{t("progress.provisional")}</InlineAlert> : null}
      <Card>
        <CardHeader
          title={t("progress.summary", { covered: m.totals.covered, total: m.totals.criteria })}
          level={2}
          action={<StatusChip type="provisional" size="sm" />}
        />
        <CardBody>
          <StackedBar
            title={t("progress.summary", { covered: m.totals.covered, total: m.totals.criteria })}
            parts={[
              { label: t("criterion.covered"), value: m.totals.covered, tone: "success" },
              { label: t("criterion.waiting"), value: m.totals.waiting, tone: "warning" },
              { label: t("criterion.missing"), value: m.totals.missing, tone: "neutral" },
            ]}
          />
          <p className="poe-muted">
            {t("progress.waiting", { count: m.totals.waiting })} ·{" "}
            {t("progress.missing", { count: m.totals.missing })}
          </p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("progress.matrix")} level={2} />
        <CardBody>
          <p className="poe-muted">{t("progress.matrix_help")}</p>
          <CriteriaMatrix
            units={m.units.map((u) => ({
              id: u.id,
              title: `${u.code} ${u.title}`,
              criteria: u.criteria,
            }))}
            onSelect={(_u, k) =>
              go(
                k.status === "missing"
                  ? `/evidence/new?criterion=${k.id}`
                  : "/portfolio?status=" + (k.status === "covered" ? "accepted" : "waiting"),
              )
            }
          />
        </CardBody>
      </Card>
      <div className="poe-grid poe-grid--2">
        <Card>
          <CardHeader title={t("progress.tasks.title")} level={2} />
          <CardBody>
            {m.outstandingTasks.length ? (
              <ul className="poe-stack-v" role="list">
                {m.outstandingTasks.map((x) => (
                  <li key={x.id} className="poe-task">
                    <span className="poe-task__title">{x.title}</span>
                    <span className={x.overdue ? "poe-task__due is-late" : "poe-muted"}>
                      {x.dueOn
                        ? t(x.overdue ? "progress.tasks.overdue" : "progress.tasks.due", {
                            date: formatDate(x.dueOn, locale, timeZone),
                          })
                        : t("progress.tasks.no_date")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState compact illustration="success" title={t("progress.tasks.empty")} />
            )}
          </CardBody>
        </Card>
        {tr ? (
          <Card>
            <CardHeader title={t("progress.trend.title")} level={2} />
            <CardBody>
              <p>
                {tr.status === "ahead"
                  ? t("progress.trend.ahead")
                  : tr.status === "behind"
                    ? t("progress.trend.behind", { count: tr.criteriaBehind })
                    : t("progress.trend.on_track")}
              </p>
              <LineChart
                title={t("progress.trend.chart")}
                points={tr.weeks.map((w) => ({
                  x: formatDate(w.weekStart, locale, timeZone),
                  actual: w.actual,
                  expected: w.expected,
                }))}
              />
              {tr.projectedFullCoverage ? (
                <p className="poe-muted">
                  {t("progress.trend.projected", {
                    date: formatDate(tr.projectedFullCoverage, locale, timeZone),
                  })}
                </p>
              ) : null}
            </CardBody>
          </Card>
        ) : (
          <Card>
            <CardHeader title={t("progress.trend.title")} level={2} />
            <CardBody>
              {m.units.map((u) => (
                <ProgressBar key={u.id} label={`${u.code} ${u.title}`} value={u.pct} />
              ))}
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}
