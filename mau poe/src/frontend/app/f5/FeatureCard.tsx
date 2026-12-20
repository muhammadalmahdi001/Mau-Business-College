import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  InlineAlert,
  StatusChip,
  formatDateTime,
  useDesign,
} from "../design";
import { post } from "../api";
import { useAction, useResource } from "../data";
import { swGroup, swScreen, swTask } from "../i18n/sw-server";
import { useI18n, useT } from "../i18n/i18n";
import { RouteLink } from "../ui";
import { FieldInput, cleanValues, emptyValue } from "./FieldInput";
import type { FeatureModel, Opt, RunResultModel, RunRow, Tone, Values } from "./models";

/**
 * One feature as a card: what it is for, the questions it needs, and a button that runs the rule on the server.
 * The answer is shown in plain words with facts and lists. Nothing is decided here: the rule lives in the service
 * behind the button, which also decides whether this person may run it.
 */

const CHIP: Record<Tone, "accepted" | "provisional" | "missing" | "neutral"> = {
  success: "accepted",
  warning: "provisional",
  danger: "missing",
  neutral: "neutral",
};
const ALERT: Record<Tone, "success" | "warning" | "danger" | "info"> = {
  success: "success",
  warning: "warning",
  danger: "danger",
  neutral: "info",
};

function initialValues(feature: FeatureModel): Values {
  return Object.fromEntries(feature.fields.map((f) => [f.id, emptyValue(f)]));
}

/** If a form has just one choice for a required drop-down (one portfolio, one unit), pick it so people do not have to. */
function withOnlyChoices(
  feature: FeatureModel,
  lookups: Record<string, Opt[]>,
  values: Values,
): Values {
  const next = { ...values };
  for (const f of feature.fields) {
    if (f.kind !== "select" || f.multi || !f.required || next[f.id]) continue;
    const opts = Array.isArray(f.options)
      ? f.options
      : f.options
        ? (lookups[f.options.lookup] ?? [])
        : [];
    if (opts.length === 1) next[f.id] = opts[0].value;
  }
  return next;
}

export interface FeatureCardProps {
  feature: FeatureModel;
  lookups: Record<string, Opt[]>;
  open: boolean;
  onToggle: () => void;
  onRan?: () => void;
  /** Small line above the title, for example the group the task belongs to. */
  kicker?: string;
  /** The task's own page. Shown as a link on the card. */
  href?: string;
  /** On its own page the card is always open and has no open/close button. */
  standalone?: boolean;
}

export function FeatureCard({
  feature,
  lookups,
  open: openProp,
  onToggle,
  onRan,
  kicker,
  href,
  standalone,
}: FeatureCardProps) {
  const t = useT();
  const { lang } = useI18n();
  const open = standalone ? true : openProp;
  const { locale, timeZone } = useDesign();
  const [values, setValues] = useState<Values>(() =>
    withOnlyChoices(feature, lookups, initialValues(feature)),
  );
  const [result, setResult] = useState<RunResultModel | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const run = useAction(async () =>
    post<RunResultModel>(`/f5/run/${feature.code}`, {
      values: cleanValues(feature.fields, values),
    }),
  );

  useEffect(() => {
    // Lookups arrive after the first paint on a slow connection: fill single choices once they are there.
    setValues((v) => withOnlyChoices(feature, lookups, v));
  }, [feature, lookups]);

  const submit = async () => {
    const r = await run.run();
    if (r) {
      setResult(r);
      onRan?.();
    }
  };
  const reset = () => {
    setValues(withOnlyChoices(feature, lookups, initialValues(feature)));
    setResult(null);
    run.clear();
  };
  const headingId = `f5-${feature.code}-h`;

  return (
    <Card id={`f5-${feature.code}`} className={`poe-f5-card${open ? " is-open" : ""}`} padding="md">
      <CardHeader
        level={standalone ? 2 : 3}
        id={headingId}
        kicker={standalone ? undefined : kicker}
        title={standalone ? t("f5.task.card_title") : swTask(lang, feature.code, feature.title)}
        action={
          feature.last ? (
            <StatusChip
              type={CHIP[feature.last.tone]}
              label={t("f5.last_run", { when: formatDateTime(feature.last.at, locale, timeZone) })}
              size="sm"
            />
          ) : (
            <Badge>{t("f5.never_run")}</Badge>
          )
        }
      />
      <CardBody>
        {standalone ? null : <p className="poe-f5-purpose">{feature.purpose}</p>}
        <div className="poe-f5-actions">
          {standalone ? null : (
            <Button
              variant={open ? "tertiary" : "secondary"}
              size="S"
              onClick={onToggle}
              aria-expanded={open}
              aria-controls={`f5-${feature.code}-body`}
            >
              {open ? t("f5.close") : t("f5.open")}
            </Button>
          )}
          {href && !standalone ? (
            <RouteLink href={href} className="poe-textlink poe-f5-own">
              {t("f5.own_page")}
            </RouteLink>
          ) : null}
          {feature.last && !open ? (
            <span className="poe-muted poe-f5-last">{feature.last.headline}</span>
          ) : null}
        </div>
        {open ? (
          <div
            id={`f5-${feature.code}-body`}
            className="poe-f5-body"
            role="group"
            aria-labelledby={headingId}
          >
            <form
              className="poe-f5-form"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              noValidate
            >
              {feature.fields.length === 0 ? (
                <p className="poe-muted">{t("f5.no_questions")}</p>
              ) : null}
              {feature.fields.map((f) => (
                <FieldInput
                  key={f.id}
                  field={f}
                  value={values[f.id]}
                  onChange={(v) => setValues((cur) => ({ ...cur, [f.id]: v }))}
                  lookups={lookups}
                  siblings={values}
                  idPrefix={`f5-${feature.code}`}
                />
              ))}
              {run.error ? (
                <InlineAlert tone="danger" title={run.error.title} live>
                  {run.error.why} {run.error.next}
                  {run.error.reference ? (
                    <span className="poe-muted">
                      {" "}
                      {t("f5.reference", { ref: run.error.reference })}
                    </span>
                  ) : null}
                </InlineAlert>
              ) : null}
              <div className="poe-f5-actions">
                <Button type="submit" variant="primary" loading={run.busy}>
                  {t("f5.run")}
                </Button>
                <Button variant="tertiary" onClick={reset} disabled={run.busy}>
                  {t("f5.reset")}
                </Button>
                <Button
                  variant="tertiary"
                  onClick={() => setShowHistory((s) => !s)}
                  aria-expanded={showHistory}
                >
                  {showHistory ? t("f5.history.hide") : t("f5.history.show")}
                </Button>
              </div>
            </form>
            {result ? <ResultPanel result={result} /> : null}
            {showHistory ? <History code={feature.code} refreshKey={result?.run.id ?? ""} /> : null}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

export function ResultPanel({ result }: { result: RunResultModel }) {
  const t = useT();
  const s = result.summary;
  return (
    <div className="poe-f5-result" aria-live="polite">
      <InlineAlert tone={ALERT[s.tone]} title={s.headline}>
        {s.facts && s.facts.length ? (
          <dl className="poe-f5-facts">
            {s.facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {(s.lists ?? []).map((l) => (
          <div key={l.title} className="poe-f5-list">
            <p className="poe-f5-list__title">{l.title}</p>
            <ul>
              {l.items.map((it, i) => (
                <li key={i}>{it}</li>
              ))}
            </ul>
          </div>
        ))}
      </InlineAlert>
      <p className="poe-muted poe-f5-result__ref">{t("f5.saved_as", { id: result.run.id })}</p>
    </div>
  );
}

function History({ code, refreshKey }: { code: string; refreshKey: string }) {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<{ runs: RunRow[] }>(`/f5/runs?code=${encodeURIComponent(code)}`, [
    refreshKey,
  ]);
  if (r.error && !r.data) return <p className="poe-muted">{t("f5.history.failed")}</p>;
  if (!r.data) return <p className="poe-muted">{t("f5.history.loading")}</p>;
  if (r.data.runs.length === 0) return <p className="poe-muted">{t("f5.history.empty")}</p>;
  return (
    <ol className="poe-f5-history" aria-label={t("f5.history.label")}>
      {r.data.runs.slice(0, 8).map((x) => (
        <li key={x.id}>
          <StatusChip
            type={CHIP[x.tone]}
            size="sm"
            label={formatDateTime(x.at, locale, timeZone)}
          />
          <span>{x.headline}</span>
          {x.subject ? <span className="poe-muted">{x.subject}</span> : null}
        </li>
      ))}
    </ol>
  );
}
