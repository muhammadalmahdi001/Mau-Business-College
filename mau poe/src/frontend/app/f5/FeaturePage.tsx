import { Button, EmptyState, PageHeader } from "../design";
import { useResource } from "../data";
import { swGroup, swScreen, swTask } from "../i18n/sw-server";
import { useI18n, useT } from "../i18n/i18n";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import { UnavailableScreen } from "./UnavailableScreen";
import { FeatureCard } from "./FeatureCard";
import { RecordsPanel } from "./RecordsPanel";
import { bySlug } from "./slug";
import type { ScreenModel } from "./models";
import "./f5.css";

/** One task on a page of its own, at `/work/<screen>/<task>`. It can be bookmarked, shared and opened from anywhere. */
export function FeaturePage({ screen, feature }: { screen: string; feature: string }) {
  const t = useT();
  const { lang } = useI18n();
  const go = useNavigate();
  const r = useResource<ScreenModel>(`/f5/screen/${encodeURIComponent(screen)}`);
  if (r.error && (r.error.status === 403 || r.error.status === 404) && !r.data)
    return <UnavailableScreen />;
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const f = bySlug(d.features, feature);
  if (!f)
    return (
      <div className="poe-page poe-f5">
        <EmptyState
          illustration="tools"
          title={t("f5.task.missing_title")}
          description={t("f5.task.missing_why")}
          action={
            <Button variant="primary" onClick={() => go(`/work/${encodeURIComponent(screen)}`)}>
              {t("f5.task.back", { screen: d.screen.title })}
            </Button>
          }
        />
      </div>
    );
  const group = d.groups.find((g) => g.id === f.group);
  return (
    <div className="poe-page poe-f5">
      <PageHeader
        title={swTask(lang, f.code, f.title)}
        purpose={f.purpose}
        onNavigate={go}
        breadcrumb={[
          { label: t("f5.hub.title"), href: "/work" },
          {
            label: swScreen(lang, screen, d.screen.title),
            href: `/work/${encodeURIComponent(screen)}`,
          },
          ...(group ? [{ label: swGroup(lang, group.title) }] : []),
        ]}
      />
      <FeatureCard
        feature={f}
        lookups={d.lookups}
        open
        standalone
        onToggle={() => {}}
        onRan={r.reload}
      />
      <RecordsPanel />
    </div>
  );
}
