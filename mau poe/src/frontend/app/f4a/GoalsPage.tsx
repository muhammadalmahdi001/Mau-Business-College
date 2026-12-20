import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  InlineAlert,
  PageHeader,
  ProgressRing,
  StatusChip,
  formatDate,
  useDesign,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { useT } from "../i18n/i18n";
import { LoadError, PageSkeleton } from "../ui";
import { ColumnChart, FactList, MetricTile, TileRow, Widget } from "../dash/widgets";
import type { GoalsModel } from "./models";

/** A weekly evidence goal the learner sets for themselves. Progress is counted from evidence really added. */
export function GoalsPage() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<GoalsModel>("/learner/goals");
  const [draft, setDraft] = useState<number | null>(null);
  const save = useAction(async (perWeek: number) =>
    post<GoalsModel>("/learner/goals", { perWeek }),
  );

  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const value = draft ?? d.goal?.perWeek ?? d.suggested;
  const dirty = draft !== null && draft !== d.goal?.perWeek;
  const w = d.thisWeek;

  const onSave = async () => {
    const res = await save.run(value);
    if (res) {
      setDraft(null);
      r.reload();
    }
  };

  const chart = d.history.map((h) => ({
    label: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone }).format(
      new Date(`${h.weekStart}T12:00:00Z`),
    ),
    value: h.count,
    highlight: h.current,
  }));

  return (
    <div className="poe-page poe-f4a">
      <PageHeader title={t("goal.title")} purpose={t("goal.purpose")} />
      <TileRow>
        <MetricTile
          label={t("goal.tile.goal")}
          value={d.goal ? d.goal.perWeek : "–"}
          icon="target"
          caption={d.goal ? t("goal.tile.per_week") : t("goal.tile.none")}
        />
        <MetricTile
          label={t("goal.tile.this_week")}
          value={w.count}
          icon="camera"
          tone={w.target && w.count >= w.target ? "success" : "neutral"}
          caption={w.target ? t("goal.tile.of", { target: w.target }) : t("goal.tile.no_target")}
          meter={w.pct ?? undefined}
        />
        <MetricTile
          label={t("goal.tile.streak")}
          value={d.streakWeeks}
          icon="star"
          tone={d.streakWeeks >= 2 ? "success" : "neutral"}
          caption={t("goal.tile.streak_caption")}
        />
        <MetricTile
          label={t("goal.tile.hit")}
          value={d.history.filter((h) => h.hit).length}
          icon="check-circle"
          caption={t("goal.tile.hit_caption", { weeks: d.history.length })}
        />
      </TileRow>

      <div className="poe-grid poe-grid--main-rev">
        <Card>
          <CardHeader title={d.goal ? t("goal.change") : t("goal.set")} />
          <CardBody>
            <div className="poe-f4a-goalpick" role="radiogroup" aria-label={t("goal.pick")}>
              {Array.from(
                { length: d.bounds.max - d.bounds.min + 1 },
                (_, i) => d.bounds.min + i,
              ).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={value === n}
                  className={value === n ? "is-on" : ""}
                  onClick={() => setDraft(n)}
                >
                  {n}
                </button>
              ))}
            </div>
            <p className="poe-muted">{t("goal.suggested", { count: d.suggested })}</p>
            {save.error ? (
              <InlineAlert tone="danger" title={save.error.title} live>
                {save.error.why} {save.error.next}
              </InlineAlert>
            ) : null}
            <div className="poe-f4a-goalpick__actions">
              <Button
                variant="primary"
                onClick={onSave}
                loading={save.busy}
                disabled={!dirty && !!d.goal}
              >
                {t("goal.save")}
              </Button>
              {draft !== null && draft !== value ? null : dirty ? (
                <Button variant="tertiary" onClick={() => setDraft(null)}>
                  {t("common.cancel")}
                </Button>
              ) : null}
            </div>
            <p className="poe-muted">{t("goal.private")}</p>
          </CardBody>
        </Card>

        <div className="poe-stack-v">
          <Widget
            title={t("goal.week_title")}
            kicker={`${formatDate(`${w.weekStart}T12:00:00Z`, locale, timeZone)} – ${formatDate(`${w.weekEnd}T12:00:00Z`, locale, timeZone)}`}
            id="goal-week"
          >
            {w.target ? (
              <div className="poe-f4a-goalweek">
                <ProgressRing
                  value={w.pct ?? 0}
                  size={112}
                  label={t("goal.ring", { count: w.count, target: w.target })}
                >
                  {w.count}/{w.target}
                </ProgressRing>
                <div className="poe-stack-v poe-stack-v--sm">
                  <StatusChip
                    type={w.count >= w.target ? "covered" : w.onTrack ? "info" : "waiting"}
                    label={
                      w.count >= w.target
                        ? t("goal.status.met")
                        : w.onTrack
                          ? t("goal.status.on_track")
                          : t("goal.status.behind")
                    }
                  />
                  <p>
                    {w.count >= w.target
                      ? t("goal.met_body")
                      : t("goal.remaining", { count: w.remaining ?? 0, days: w.daysLeft })}
                  </p>
                </div>
              </div>
            ) : (
              <p className="poe-muted">{t("goal.none_body")}</p>
            )}
          </Widget>
          <Widget title={t("goal.history_title")} id="goal-history">
            <ColumnChart
              data={chart}
              title={t("goal.history_chart")}
              valueLabel={t("goal.history_series")}
              height={140}
            />
            <FactList
              items={d.history
                .slice(-4)
                .reverse()
                .map((h) => ({
                  label: formatDate(`${h.weekStart}T12:00:00Z`, locale, timeZone),
                  value:
                    h.target === null
                      ? t("goal.week.no_goal", { count: h.count })
                      : t("goal.week.line", { count: h.count, target: h.target }),
                  tone:
                    h.hit === true
                      ? "success"
                      : h.hit === false && !h.current
                        ? "warning"
                        : undefined,
                }))}
            />
          </Widget>
        </div>
      </div>
    </div>
  );
}
