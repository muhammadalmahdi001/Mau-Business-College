import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Icon,
  PageHeader,
  StatusChip,
  formatDateTime,
  useDesign,
} from "../design";
import { useResource } from "../data";
import { useNavigate } from "../router";
import { swGroup, swScreen, swTask } from "../i18n/sw-server";
import { useI18n, useT } from "../i18n/i18n";
import { LoadError, PageSkeleton } from "../ui";
import { MetricTile, TileRow } from "../dash/widgets";
import type { HubModel, Tone } from "./models";
import { slugify } from "./slug";
import "./f5.css";

const CHIP: Record<Tone, "accepted" | "provisional" | "missing" | "neutral"> = {
  success: "accepted",
  warning: "provisional",
  danger: "missing",
  neutral: "neutral",
};

/** All the task screens a person can use, with what they were last used for. Opened from "More tasks" in the menu. */
export function HubPage() {
  const t = useT();
  const { lang } = useI18n();
  const { locale, timeZone } = useDesign();
  const go = useNavigate();
  const r = useResource<HubModel>("/f5/hub");
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const week = d.screens.reduce((n, s) => n + s.runsThisWeek, 0);

  return (
    <div className="poe-page poe-f5">
      <PageHeader
        title={t("f5.hub.title")}
        purpose={t("f5.hub.purpose")}
        primaryAction={
          d.screens.length ? (
            <Button variant="secondary" onClick={() => go("/coverage")}>
              {t("cv.open")}
            </Button>
          ) : undefined
        }
      />
      <TileRow>
        <MetricTile
          label={t("f5.hub.tile.screens")}
          value={d.screens.length}
          icon="layers"
          caption={t("f5.hub.tile.screens_caption")}
        />
        <MetricTile
          label={t("f5.hub.tile.tasks")}
          value={d.totalFeatures}
          icon="list"
          caption={t("f5.hub.tile.tasks_caption")}
        />
        <MetricTile
          label={t("f5.hub.tile.week")}
          value={week}
          icon="clock"
          caption={t("f5.hub.tile.week_caption")}
        />
      </TileRow>

      {d.screens.length === 0 ? (
        <EmptyState
          illustration="tools"
          title={t("f5.hub.empty.title")}
          description={t("f5.hub.empty.why")}
        />
      ) : (
        <ul className="poe-f5-screens">
          {d.screens.map((s) => (
            <li key={s.id}>
              <Card
                variant="interactive"
                padding="md"
                onClick={() => go(`/work/${s.id}`)}
                className="poe-f5-screen"
              >
                <CardHeader
                  level={2}
                  title={swScreen(lang, s.id, s.title)}
                  kicker={t("f5.hub.tasks_in", { count: s.features })}
                  action={
                    s.runsThisWeek ? (
                      <Badge tone="brand">{t("f5.hub.used", { count: s.runsThisWeek })}</Badge>
                    ) : null
                  }
                />
                <CardBody>
                  <p>{s.purpose}</p>
                  <span className="poe-f5-screen__go">
                    {t("f5.hub.open")} <Icon name="arrow-right" size={16} />
                  </span>
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Card padding="md">
        <CardHeader level={2} title={t("f5.hub.recent")} />
        <CardBody>
          {d.recent.length === 0 ? (
            <p className="poe-muted">{t("f5.hub.recent_empty")}</p>
          ) : (
            <ol className="poe-f5-history">
              {d.recent.map((x) => (
                <li key={x.id}>
                  <StatusChip
                    type={CHIP[x.tone]}
                    size="sm"
                    label={formatDateTime(x.at, locale, timeZone)}
                  />
                  <span>
                    <strong>{x.title}</strong> · {x.headline}
                  </span>
                  {x.screen ? (
                    <Button
                      size="S"
                      variant="tertiary"
                      onClick={() => go(`/work/${x.screen}/${slugify(x.title)}`)}
                    >
                      {t("f5.hub.again")}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
