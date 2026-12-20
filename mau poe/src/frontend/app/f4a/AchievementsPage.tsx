import {
  Card,
  CardBody,
  CardHeader,
  Icon,
  PageHeader,
  ProgressBar,
  StatusChip,
  formatDate,
  useDesign,
} from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { LoadError, PageSkeleton } from "../ui";
import { MetricTile, SegmentedDonut, TileRow, Widget } from "../dash/widgets";
import type { AchievementsModel, BadgeModel } from "./models";

const GROUP_ICON = {
  start: "camera",
  habit: "history",
  coverage: "chart-bars",
  feedback: "feedback",
  finish: "flag",
} as const;

function BadgeCard({ b }: { b: BadgeModel }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const title = t(`${b.rule}.title` as Key);
  return (
    <li className={`poe-f4a-badgecard${b.earned ? " is-earned" : ""}`}>
      <span className="poe-f4a-badgecard__icon" aria-hidden="true">
        <Icon name={b.earned ? "award" : "target"} size={28} />
      </span>
      <span className="poe-f4a-badgecard__body">
        <strong>{title}</strong>
        <span className="poe-muted">
          {t(`${b.rule}.rule` as Key, { ...b.params, target: b.target })}
        </span>
        {b.earned ? (
          <StatusChip
            type="covered"
            size="sm"
            label={
              b.earnedOn
                ? t("ach.earned_on", {
                    date: formatDate(`${b.earnedOn}T12:00:00Z`, locale, timeZone),
                  })
                : t("ach.earned")
            }
          />
        ) : (
          <ProgressBar
            value={(b.current / b.target) * 100}
            showValue={false}
            ariaLabel={title}
            caption={t("ach.progress", { current: b.current, target: b.target })}
          />
        )}
      </span>
    </li>
  );
}

/** Badges earned from real activity. Each one says what it needs and how far along the learner is. */
export function AchievementsPage() {
  const t = useT();
  const r = useResource<AchievementsModel>("/learner/achievements");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  return (
    <div className="poe-page poe-f4a">
      <PageHeader title={t("ach.title")} purpose={t("ach.purpose")} />
      <TileRow>
        <MetricTile
          label={t("ach.tile.earned")}
          value={`${d.earned}/${d.total}`}
          icon="award"
          tone="brand"
          meter={(d.earned / Math.max(1, d.total)) * 100}
          caption={t("ach.tile.earned_caption")}
        />
        {d.groups.slice(0, 3).map((g) => (
          <MetricTile
            key={g.id}
            label={t(`ach.group.${g.id}` as Key)}
            value={`${g.earned}/${g.total}`}
            icon={GROUP_ICON[g.id]}
            meter={(g.earned / Math.max(1, g.total)) * 100}
          />
        ))}
      </TileRow>
      <div className="poe-grid poe-grid--main">
        <div className="poe-stack-v">
          {d.groups.map((g) => (
            <Card key={g.id}>
              <CardHeader
                title={t(`ach.group.${g.id}` as Key)}
                kicker={t("ach.group_count", { earned: g.earned, total: g.total })}
              />
              <CardBody>
                <ul className="poe-f4a-badgegrid" role="list">
                  {d.badges
                    .filter((b) => b.group === g.id)
                    .map((b) => (
                      <BadgeCard key={b.id} b={b} />
                    ))}
                </ul>
              </CardBody>
            </Card>
          ))}
        </div>
        <div className="poe-stack-v">
          <Widget title={t("ach.overview")} id="ach-overview">
            <SegmentedDonut
              title={t("ach.chart")}
              centre={d.earned}
              centreCaption={t("ach.of", { total: d.total })}
              parts={[
                { label: t("ach.earned"), value: d.earned, tone: "success" },
                {
                  label: t("ach.in_progress"),
                  value: d.badges.filter((b) => !b.earned && b.current > 0).length,
                  tone: "warning",
                },
                {
                  label: t("ach.not_started"),
                  value: d.badges.filter((b) => !b.earned && b.current === 0).length,
                  tone: "neutral",
                },
              ]}
            />
          </Widget>
          <Widget
            title={t("ach.nearest")}
            id="ach-nearest"
            empty={d.nearest.length ? null : { title: t("ach.nearest_empty") }}
          >
            <ul className="poe-f4a-badgegrid is-single" role="list">
              {d.nearest.map((b) => (
                <BadgeCard key={b.id} b={b} />
              ))}
            </ul>
          </Widget>
          <p className="poe-muted poe-f4a-ach__note">{t("ach.note")}</p>
        </div>
      </div>
    </div>
  );
}
