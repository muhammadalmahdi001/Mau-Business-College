import { useEffect, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Icon,
  InlineAlert,
  PageHeader,
  ProgressBar,
  StatusChip,
  Tabs,
  Timeline,
  formatDate,
  useDesign,
} from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useLocation, useNavigate } from "../router";
import { EvidenceChip, GoButton, LoadError, PageSkeleton, RouteLink } from "../ui";
import { EvidenceTab } from "../pages/portfolio";
import type { NoPortfolio, PortfolioOverview, OverviewUnit } from "./models";

const TABS = ["evidence", "coverage", "status"] as const;
type TabId = (typeof TABS)[number];
const stateLabel = (t: ReturnType<typeof useT>, s: string) => t(`ld.state.${s}` as Key);

/** The Portfolio button: where the portfolio stands, what each criterion has, what blocks submission, and the evidence list. */
export function PortfolioHubPage() {
  const t = useT();
  const go = useNavigate();
  const loc = useLocation();
  const { locale, timeZone } = useDesign();
  const open = loc.query.get("open");
  const tabQ = loc.query.get("tab");
  const tab: TabId = (TABS as readonly string[]).includes(tabQ ?? "")
    ? (tabQ as TabId)
    : "evidence";
  const r = useResource<PortfolioOverview | NoPortfolio>(open ? null : "/portfolio/overview");
  // Old links (search results, notices) used /portfolio?open=<evidence id>.
  useEffect(() => {
    if (open) go(`/evidence/${encodeURIComponent(open)}`, { replace: true });
  }, [open, go]);
  if (open) return <PageSkeleton />;
  const none = !!r.data && r.data.portfolio === null;
  const m = r.data && r.data.portfolio !== null ? (r.data as PortfolioOverview) : null;
  const setTab = (id: string) => {
    const n = new URLSearchParams(loc.query);
    n.delete("open");
    if (id === "evidence") n.delete("tab");
    else n.set("tab", id);
    go("/portfolio" + (n.toString() ? "?" + n : ""), { replace: true });
  };
  return (
    <div className="poe-page">
      <PageHeader
        title={t("portfolio.title")}
        purpose={t("portfolio.purpose")}
        primaryAction={
          !m || !m.canAddEvidence ? undefined : (
            <GoButton href="/evidence/new" variant="primary" leadingIcon="camera">
              {t("portfolio.add")}
            </GoButton>
          )
        }
      />
      {r.error ? <LoadError error={r.error} onRetry={r.reload} titleKey="pf.error.title" /> : null}
      {!r.error && !r.data ? <PageSkeleton /> : null}
      {none ? (
        <EmptyState
          illustration="portfolio"
          title={t("pf.none.title")}
          description={t("pf.none.body")}
        />
      ) : null}
      {m ? (
        <>
          <Summary m={m} locale={locale} timeZone={timeZone} />
          <NextStep m={m} />
          <Tabs
            label={t("pf.tabs_label")}
            value={tab}
            onChange={setTab}
            tabs={[
              {
                id: "evidence",
                label: t("pf.tab.evidence"),
                count: m.counts.all,
                content: <EvidenceTab />,
              },
              {
                id: "coverage",
                label: t("pf.tab.coverage"),
                count: m.totals.missing || undefined,
                content: <CoverageTab units={m.units} canAdd={m.canAddEvidence} />,
              },
              {
                id: "status",
                label: t("pf.tab.status"),
                count: m.readiness.blockers.length || undefined,
                content: <StatusTab m={m} />,
              },
            ]}
          />
        </>
      ) : null}
    </div>
  );
}

function Summary({
  m,
  locale,
  timeZone,
}: {
  m: PortfolioOverview;
  locale: string;
  timeZone: string;
}) {
  const t = useT();
  const p = m.portfolio;
  const rows: Array<[string, string]> = [
    [t("pf.summary.programme"), p.programme ?? "—"],
    [t("pf.summary.assessor"), p.assessor ?? "—"],
    [t("pf.summary.trainer"), p.trainer ?? "—"],
    [
      t("pf.summary.target"),
      p.targetDate ? formatDate(p.targetDate, locale, timeZone) : t("pf.summary.none"),
    ],
  ];
  return (
    <Card>
      <CardBody>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div>
            <span className="poe-muted">{t("pf.summary.state")}</span>{" "}
            <StatusChip
              type={
                p.state === "returned"
                  ? "returned"
                  : p.state === "verified"
                    ? "accepted"
                    : p.state === "draft"
                      ? "draft"
                      : "waiting"
              }
              label={stateLabel(t, p.state)}
            />
          </div>
          <div className="poe-muted">
            {m.counts.waiting ? t("pf.summary.waiting", { count: m.counts.waiting }) : null}
            {m.counts.waiting && m.counts.returned ? " · " : ""}
            {m.counts.returned ? t("pf.summary.returned", { count: m.counts.returned }) : null}
          </div>
        </div>
        <ProgressBar
          value={m.totals.pct}
          caption={t("pf.summary.progress", {
            covered: m.totals.covered,
            total: m.totals.criteria,
          })}
          ariaLabel={t("pf.summary.state")}
        />
        <dl
          className="poe-kv"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            gap: 8,
            margin: "12px 0 0",
          }}
        >
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="poe-muted">{k}</dt>
              <dd style={{ margin: 0 }}>{v}</dd>
            </div>
          ))}
        </dl>
      </CardBody>
    </Card>
  );
}

function NextStep({ m }: { m: PortfolioOverview }) {
  const t = useT();
  const tone =
    m.next === "fix_returned"
      ? "warning"
      : m.next === "submit" || m.next === "verified"
        ? "success"
        : "info";
  const action =
    m.next === "add_evidence" ? (
      <GoButton href="/evidence/new" variant="secondary" size="S">
        {t("pf.next.go_add")}
      </GoButton>
    ) : m.next === "fix_returned" ? (
      <GoButton href="/portfolio?status=returned" variant="secondary" size="S">
        {t("pf.next.go_fix")}
      </GoButton>
    ) : m.next === "sign_declaration" || m.next === "submit" ? (
      <GoButton href="/portfolio/submit" variant="secondary" size="S">
        {t("pf.next.go_submit")}
      </GoButton>
    ) : m.next === "review_status" ? (
      <GoButton href="/portfolio?tab=status" variant="secondary" size="S">
        {t("pf.next.go_status")}
      </GoButton>
    ) : undefined;
  return (
    <InlineAlert tone={tone as any} title={t("pf.next.title")} action={action}>
      {t(`pf.next.${m.next}` as Key)}
    </InlineAlert>
  );
}

function CoverageTab({ units, canAdd }: { units: OverviewUnit[]; canAdd: boolean }) {
  const t = useT();
  const [onlyMissing, setOnlyMissing] = useState(false);
  if (!units.length)
    return <EmptyState illustration="portfolio" title={t("pf.cov.empty")} description="" />;
  const shown = units
    .map((u) => ({
      ...u,
      criteria: onlyMissing ? u.criteria.filter((k) => k.status === "missing") : u.criteria,
    }))
    .filter((u) => u.criteria.length);
  return (
    <div className="poe-stack-v">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <p className="poe-muted" style={{ margin: 0 }}>
          {t("pf.cov.purpose")}
        </p>
        <label style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={onlyMissing}
            onChange={(e) => setOnlyMissing(e.target.checked)}
          />{" "}
          {t("pf.cov.filter_missing")}
        </label>
      </div>
      {!shown.length ? (
        <InlineAlert tone="success">{t("pf.cov.nothing_missing")}</InlineAlert>
      ) : null}
      {shown.map((u) => (
        <Card key={u.id}>
          <CardHeader title={`${u.code} ${u.title}`} level={2} />
          <CardBody>
            <ProgressBar
              value={u.pct}
              caption={t("pf.cov.unit_progress", { covered: u.covered, total: u.total })}
              ariaLabel={u.title}
            />
            <ul
              role="list"
              style={{
                listStyle: "none",
                padding: 0,
                margin: "12px 0 0",
                display: "grid",
                gap: 12,
              }}
            >
              {u.criteria.map((k) => (
                <li key={k.id} id={k.id} style={{ display: "grid", gap: 6 }}>
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                    }}
                  >
                    <span>
                      <strong>{k.code}</strong> {k.text}{" "}
                      <span className="poe-muted">
                        · {k.required ? t("pf.cov.required") : t("pf.cov.optional")}
                      </span>
                    </span>
                    <StatusChip type={k.status} label={t(`criterion.${k.status}` as Key)} />
                  </div>
                  {k.evidence.length ? (
                    <ul
                      role="list"
                      style={{
                        listStyle: "none",
                        padding: 0,
                        margin: 0,
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      {k.evidence.map((e) => (
                        <li key={e.id}>
                          <RouteLink href={`/evidence/${e.id}`} className="poe-textlink">
                            <Icon name="file" size={14} /> {e.title}
                          </RouteLink>{" "}
                          <EvidenceChip status={e.status} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="poe-muted">
                      {t("pf.cov.no_evidence")}
                      {canAdd ? (
                        <>
                          {" "}
                          ·{" "}
                          <RouteLink
                            href={`/evidence/new?criterion=${k.id}`}
                            className="poe-textlink"
                          >
                            {t("pf.cov.add_for")}
                          </RouteLink>
                        </>
                      ) : null}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}

function StatusTab({ m }: { m: PortfolioOverview }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const blockerText = (b: PortfolioOverview["readiness"]["blockers"][number]) =>
    t(`pf.block.${b.kind}` as Key, {
      count: b.params.count,
      state: b.params.state ? stateLabel(t, String(b.params.state)).toLowerCase() : "",
      title: String(b.params.title ?? ""),
      why: String(b.params.why ?? ""),
    });
  const outcomeKey = (o: string): Key =>
    (["competent", "not_yet_competent", "deferred"].includes(o)
      ? `pf.outcome.${o}`
      : "pf.outcome.other") as Key;
  return (
    <div className="poe-stack-v">
      <Card>
        <CardHeader title={t("pf.status.blockers")} level={2} />
        <CardBody>
          {m.readiness.blockers.length ? (
            <ul role="list" style={{ margin: 0, paddingLeft: 20 }}>
              {m.readiness.blockers.map((b) => (
                <li key={`${b.kind}:${String(b.params.sectionId ?? "")}`}>{blockerText(b)}</li>
              ))}
            </ul>
          ) : (
            <InlineAlert tone="success">{t("pf.status.ready")}</InlineAlert>
          )}
          <p className="poe-muted">
            {m.readiness.declarationSignedAt
              ? `${t("pf.status.declaration_signed")} · ${formatDate(m.readiness.declarationSignedAt, locale, timeZone)}`
              : t("pf.status.declaration_missing")}
          </p>
          {m.canAddEvidence || m.canSubmit ? (
            <GoButton href="/portfolio/submit" variant={m.canSubmit ? "primary" : "secondary"}>
              {t("pf.status.to_submit")}
            </GoButton>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("pf.status.results")} level={2} />
        <CardBody>
          {m.results.total ? (
            <>
              <ul role="list" style={{ margin: 0, paddingLeft: 20 }}>
                {Object.entries(m.results.outcomes).map(([o, n]) => (
                  <li key={o}>
                    {t(outcomeKey(o))}: {n}
                  </li>
                ))}
              </ul>
              <p className="poe-muted">
                {m.results.official
                  ? t("pf.status.results_official")
                  : t("pf.status.results_provisional")}
              </p>
            </>
          ) : (
            <p className="poe-muted">{t("pf.status.results_empty")}</p>
          )}
          <GoButton href="/results" variant="secondary">
            {t("pf.status.to_results")}
          </GoButton>
          {m.unreadFeedback ? (
            <>
              {" "}
              <GoButton href="/feedback" variant="tertiary">
                {t("pf.status.to_feedback")} ({m.unreadFeedback})
              </GoButton>
            </>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("pf.status.receipts")} level={2} />
        <CardBody>
          {m.receipts.length ? (
            <ul role="list" style={{ margin: 0, paddingLeft: 20 }}>
              {m.receipts.map((x) => (
                <li key={x.id}>
                  {t("pf.status.receipt", { version: x.versionNo, items: x.itemCount })} ·{" "}
                  {formatDate(x.takenAt, locale, timeZone)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="poe-muted">{t("pf.status.receipts_empty")}</p>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("pf.status.history")} level={2} />
        <CardBody>
          {m.history.length ? (
            <Timeline
              items={m.history.map((h, i) => ({
                id: `${h.at}-${i}`,
                time: h.at,
                title: t("pf.state.change", {
                  from: stateLabel(t, h.from),
                  to: stateLabel(t, h.to),
                }),
                body: h.by ? (
                  <span className="poe-muted">{t("pf.state.by", { name: h.by })}</span>
                ) : undefined,
                icon: "flag" as any,
              }))}
            />
          ) : (
            <p className="poe-muted">{t("pf.status.history_empty")}</p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
void Button;
