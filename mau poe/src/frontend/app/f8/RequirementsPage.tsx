import "./f8.css";
import { EmptyState, InlineAlert, PageHeader, ProgressBar, StatusChip } from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import { LoadError, PageSkeleton, RouteLink } from "../ui";

export interface Requirements {
  portfolioId: string;
  hasTemplate: boolean;
  template: { name: string; version: number } | null;
  requiredLeft: number;
  sections: Array<{
    id: string;
    title: string;
    kind: string;
    required: boolean;
    items: number;
    satisfied: boolean | null;
    why?: string;
  }>;
}

/** What the programme asks of the portfolio, section by section, so a learner knows what is left before they try to submit. */
export function RequirementsView({ r }: { r: Requirements }) {
  const t = useT();
  const checked = r.sections.filter((s) => s.satisfied !== null);
  const done = checked.filter((s) => s.satisfied).length;
  if (!r.hasTemplate)
    return (
      <EmptyState
        illustration="portfolio"
        title={t("s8.rq.none")}
        description={t("s8.rq.none_why")}
      />
    );
  return (
    <>
      <InlineAlert
        tone={r.requiredLeft ? "info" : "success"}
        title={r.requiredLeft ? t("s8.rq.left", { count: r.requiredLeft }) : t("s8.rq.all_done")}
      >
        {t("s8.rq.template", { name: r.template!.name, n: r.template!.version })}
      </InlineAlert>
      <ProgressBar
        value={checked.length ? Math.round((done / checked.length) * 100) : 0}
        label={t("s8.rq.progress", { done, total: checked.length })}
      />
      <ol className="f8-rows" role="list">
        {r.sections.map((s) => (
          <li key={s.id} className="f8-row">
            <div className="f8-row__main">
              <strong>{s.title}</strong>
              {s.why && s.satisfied === false ? <span className="muted">{s.why}</span> : null}
              {s.satisfied === null ? (
                <span className="muted">{t("s8.rq.not_counted")}</span>
              ) : s.kind !== "declaration" ? (
                <span className="muted">{t("s8.rq.items", { count: s.items })}</span>
              ) : null}
            </div>
            <div className="f8-row__state">
              {!s.required ? <span className="muted">{t("s8.rq.optional")}</span> : null}
              <StatusChip
                type={s.satisfied === null ? "neutral" : s.satisfied ? "accepted" : "waiting"}
                label={t(
                  s.satisfied === null
                    ? "s8.rq.s_unknown"
                    : s.satisfied
                      ? "s8.rq.s_done"
                      : "s8.rq.s_todo",
                )}
              />
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

export function RequirementsPage() {
  const t = useT();
  const r = useResource<Requirements>("/requirements");
  if (r.error)
    return (
      <div className="poe-page f8-page">
        <LoadError error={r.error} onRetry={r.reload} />
      </div>
    );
  if (!r.data)
    return (
      <div className="poe-page f8-page">
        <PageSkeleton />
      </div>
    );
  return (
    <div className="poe-page f8-page">
      <PageHeader title={t("s8.rq.title")} purpose={t("s8.rq.purpose")} />
      <RequirementsView r={r.data} />
      <p>
        <RouteLink href="/portfolio/submit" className="poe-textlink">
          {t("s8.rq.go_submit")}
        </RouteLink>
      </p>
    </div>
  );
}
