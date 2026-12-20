import { useEffect, useMemo, useState } from "react";
import { EmptyState, PageHeader, Tabs, TextField } from "../design";
import { useResource } from "../data";
import { swGroup, swScreen, swTask } from "../i18n/sw-server";
import { useI18n, useT } from "../i18n/i18n";
import { LoadError, PageSkeleton } from "../ui";
import { UnavailableScreen } from "./UnavailableScreen";
import { MetricTile, TileRow } from "../dash/widgets";
import { FeatureCard } from "./FeatureCard";
import { RecordsPanel } from "./RecordsPanel";
import { slugify } from "./slug";
import type { FeatureModel, ScreenModel } from "./models";
import "./f5.css";

/**
 * A task screen: groups as tabs, a search box that looks through names and purposes, and a card per task.
 * Each task also has its own page, `/work/<screen>/<task>`. A link ending in `#<task>` opens the tab and card of that task here.
 */

const matches = (f: FeatureModel, q: string): boolean => {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return `${f.title} ${f.purpose}`.toLowerCase().includes(needle);
};

/** The task a `#task-name` link points at. Old links that carry an internal identifier still open the right card. */
const wantedFromHash = (features: FeatureModel[] | undefined): FeatureModel | null => {
  const h =
    typeof window !== "undefined" ? decodeURIComponent(window.location.hash.replace(/^#/, "")) : "";
  if (!h || !features) return null;
  return features.find((x) => slugify(x.title) === h.toLowerCase() || x.code === h) ?? null;
};

export function ScreenPage({ id }: { id: string }) {
  const t = useT();
  const { lang } = useI18n();
  const r = useResource<ScreenModel>(`/f5/screen/${encodeURIComponent(id)}`);
  const [group, setGroup] = useState<string>("");
  const [query, setQuery] = useState("");
  const [openCode, setOpenCode] = useState<string | null>(null);
  const data = r.data;

  // Follow a #POE-... link: switch to the group that holds it and open it.
  useEffect(() => {
    if (!data) return;
    const f = wantedFromHash(data.features);
    if (f) {
      setGroup(f.group);
      setOpenCode(f.code);
      requestAnimationFrame(() =>
        document.getElementById(`f5-${f.code}`)?.scrollIntoView({ block: "start" }),
      );
    } else if (!group && data.groups[0]) setGroup(data.groups[0].id);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    if (!data) return [] as FeatureModel[];
    const searching = query.trim().length > 0;
    return data.features.filter((f) => matches(f, query) && (searching || f.group === group));
  }, [data, group, query]);

  if (r.error && (r.error.status === 403 || r.error.status === 404) && !r.data)
    return <UnavailableScreen />;
  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!data) return <PageSkeleton />;

  const current = data.groups.find((g) => g.id === group) ?? data.groups[0];
  const cards =
    shown.length === 0 ? (
      <EmptyState
        compact
        illustration="tools"
        title={t("f5.empty.title")}
        description={t("f5.empty.why")}
      />
    ) : (
      <div className="poe-f5-grid">
        {shown.map((f) => (
          <FeatureCard
            key={f.code}
            feature={f}
            kicker={swGroup(lang, data.groups.find((g) => g.id === f.group)?.title ?? "")}
            href={`/work/${encodeURIComponent(id)}/${slugify(f.title)}`}
            lookups={data.lookups}
            open={openCode === f.code}
            onToggle={() => setOpenCode(openCode === f.code ? null : f.code)}
            onRan={r.reload}
          />
        ))}
      </div>
    );
  const ranThisWeek = data.features.filter((f) => f.last).length;
  const needAttention = data.features.filter(
    (f) => f.last && (f.last.tone === "warning" || f.last.tone === "danger"),
  ).length;

  return (
    <div className="poe-page poe-f5">
      <PageHeader title={swScreen(lang, id, data.screen.title)} purpose={data.screen.purpose} />
      <TileRow>
        <MetricTile
          label={t("f5.tile.tasks")}
          value={data.features.length}
          icon="list"
          caption={t("f5.tile.tasks_caption", { groups: data.groups.length })}
        />
        <MetricTile
          label={t("f5.tile.used")}
          value={ranThisWeek}
          icon="check-circle"
          caption={t("f5.tile.used_caption")}
        />
        <MetricTile
          label={t("f5.tile.attention")}
          value={needAttention}
          icon="flag"
          tone={needAttention ? "warning" : "success"}
          caption={t("f5.tile.attention_caption")}
        />
      </TileRow>

      <div className="poe-f5-bar">
        <TextField
          label={t("f5.search")}
          hideLabel
          value={query}
          onChange={setQuery}
          type="search"
          placeholder={t("f5.search_placeholder")}
          width="md"
        />
      </div>

      {query.trim() === "" ? (
        <Tabs
          label={t("f5.groups")}
          value={current?.id}
          onChange={(g) => {
            setGroup(g);
            setOpenCode(null);
          }}
          tabs={data.groups.map((g) => ({
            id: g.id,
            label: swGroup(lang, g.title),
            count: g.count,
            content: (
              <>
                <p className="poe-muted poe-f5-blurb">{g.blurb}</p>
                {cards}
              </>
            ),
          }))}
        />
      ) : (
        <>
          <p className="poe-muted" role="status">
            {t("f5.search_results", { count: shown.length, query: query.trim() })}
          </p>
          {cards}
        </>
      )}
      <RecordsPanel />
    </div>
  );
}
