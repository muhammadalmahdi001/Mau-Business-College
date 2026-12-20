import { useEffect, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Icon,
  PageHeader,
  formatDate,
  formatTime,
  useDesign,
} from "../design";
import { get } from "../api";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton } from "../ui";
import { ColumnChart, MetricTile, TileRow, Widget } from "../dash/widgets";
import type { EventKind, LearnerEvent, TimelineModel } from "./models";
import { EVENT_ICON, eventText } from "./shared";

const KINDS: EventKind[] = [
  "evidence_added",
  "feedback_given",
  "feedback_acknowledged",
  "decision_recorded",
  "portfolio_state",
  "receipt_issued",
  "evidence_withdrawn",
];

/** Everything that has happened in the portfolio, newest first, grouped by day, with filters and "load more". */
export function TimelinePage() {
  const t = useT();
  const go = useNavigate();
  const { locale, timeZone } = useDesign();
  const [kinds, setKinds] = useState<EventKind[]>([]);
  const [extra, setExtra] = useState<LearnerEvent[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const qs = kinds.length ? `?kind=${kinds.join(",")}&limit=25` : "?limit=25";
  const r = useResource<TimelineModel>(`/learner/timeline${qs}`);

  useEffect(() => {
    setExtra([]);
    setNext(r.data?.next ?? null);
  }, [r.data]);

  if (r.error && !r.data) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <PageSkeleton />;
  const d = r.data;
  const items = [...d.items, ...extra];

  const loadMore = async () => {
    if (!next) return;
    setMore(true);
    try {
      const page = await get<TimelineModel>(
        `/learner/timeline${qs}&before=${encodeURIComponent(next)}`,
      );
      setExtra((e) => [...e, ...page.items]);
      setNext(page.next);
    } finally {
      setMore(false);
    }
  };

  const toggle = (k: EventKind) =>
    setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  // Group by local day for the headings.
  const groups: Array<{ day: string; items: LearnerEvent[] }> = [];
  for (const e of items) {
    const last = groups[groups.length - 1];
    if (last && last.day === e.day) last.items.push(e);
    else groups.push({ day: e.day, items: [e] });
  }

  const byDay = new Map<string, number>();
  for (const e of d.items) byDay.set(e.day, (byDay.get(e.day) ?? 0) + 1);

  return (
    <div className="poe-page poe-f4a">
      <PageHeader title={t("tml.title")} purpose={t("tml.purpose")} />
      <TileRow>
        <MetricTile
          label={t("tml.tile.total")}
          value={d.total}
          icon="history"
          caption={
            d.first
              ? t("tml.tile.since", { date: formatDate(d.first, locale, timeZone) })
              : t("tml.tile.none")
          }
        />
        <MetricTile label={t("tml.tile.evidence")} value={d.counts.evidence_added} icon="camera" />
        <MetricTile
          label={t("tml.tile.feedback")}
          value={d.counts.feedback_given}
          icon="feedback"
          caption={t("tml.tile.read", { count: d.counts.feedback_acknowledged })}
        />
        <MetricTile
          label={t("tml.tile.decisions")}
          value={d.counts.decision_recorded}
          icon="document-check"
        />
      </TileRow>

      <div className="poe-grid poe-grid--main">
        <Card>
          <CardHeader
            title={t("tml.feed")}
            kicker={t("tml.showing", { shown: items.length, total: d.matching })}
          />
          <CardBody>
            <div className="poe-pills" role="group" aria-label={t("tml.filter")}>
              <button
                type="button"
                className={kinds.length === 0 ? "is-on" : ""}
                aria-pressed={kinds.length === 0}
                onClick={() => setKinds([])}
              >
                {t("tml.filter.all")} <span className="poe-pills__n">{d.total}</span>
              </button>
              {KINDS.filter((k) => d.counts[k] > 0 || kinds.includes(k)).map((k) => (
                <button
                  key={k}
                  type="button"
                  className={kinds.includes(k) ? "is-on" : ""}
                  aria-pressed={kinds.includes(k)}
                  onClick={() => toggle(k)}
                >
                  {t(`tml.kind.${k}` as Key)} <span className="poe-pills__n">{d.counts[k]}</span>
                </button>
              ))}
            </div>
            {items.length === 0 ? (
              <EmptyState
                compact
                illustration="portfolio"
                title={t("tml.empty_title")}
                description={t("tml.empty_body")}
                level={3}
              />
            ) : (
              <div className="poe-f4a-tl">
                {groups.map((g) => (
                  <section
                    key={g.day}
                    aria-label={formatDate(`${g.day}T12:00:00Z`, locale, timeZone)}
                  >
                    <h3 className="poe-f4a-tl__day">
                      {formatDate(`${g.day}T12:00:00Z`, locale, timeZone)}
                    </h3>
                    <ul className="poe-f4a-tl__list" role="list">
                      {g.items.map((e) => (
                        <li key={e.id} className={`poe-f4a-tl__item is-${e.kind}`}>
                          <span className="poe-f4a-tl__icon" aria-hidden="true">
                            <Icon name={EVENT_ICON[e.kind]} size={16} />
                          </span>
                          <span className="poe-f4a-tl__text">
                            {e.route ? (
                              <a
                                href={e.route}
                                onClick={(ev) => {
                                  ev.preventDefault();
                                  go(e.route!);
                                }}
                              >
                                {eventText(t, e)}
                              </a>
                            ) : (
                              eventText(t, e)
                            )}
                          </span>
                          <time className="poe-muted poe-tnum" dateTime={e.at}>
                            {formatTime(e.at, locale, timeZone)}
                          </time>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
            {next ? (
              <div className="poe-f4a-more">
                <Button variant="secondary" onClick={loadMore} loading={more}>
                  {t("tml.load_more")}
                </Button>
              </div>
            ) : items.length > 0 ? (
              <p className="poe-muted poe-f4a-more">{t("tml.end")}</p>
            ) : null}
          </CardBody>
        </Card>

        <Widget
          title={t("tml.busy_title")}
          id="tml-busy"
          empty={byDay.size ? null : { title: t("tml.busy_empty") }}
        >
          <ColumnChart
            title={t("tml.busy_chart")}
            valueLabel={t("tml.busy_series")}
            height={140}
            data={[...byDay.entries()]
              .sort(([a], [b]) => a.localeCompare(b))
              .slice(-14)
              .map(([day, n]) => ({ label: day.slice(5), value: n }))}
          />
        </Widget>
      </div>
    </div>
  );
}
