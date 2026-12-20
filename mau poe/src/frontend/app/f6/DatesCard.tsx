import { Card, CardBody, CardHeader, formatDate, useDesign } from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";

interface DateRow {
  on: string;
  kind: string;
  params: Record<string, any>;
}

/** Placement dates the learner should watch: when it ends, and logs waiting for a supervisor signature. */
export function DatesCard() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const r = useResource<{ dates: DateRow[] }>("/workplace/dates");
  if (r.error || !r.data) return null;
  const line = (d: DateRow) =>
    d.kind === "placement_end"
      ? t("wp.dates.placement_end", {
          employer: d.params.employer ? ` · ${d.params.employer}` : "",
        })
      : d.kind === "log_unsigned"
        ? t("wp.dates.log_unsigned", {
            date: formatDate(`${d.params.date}T12:00:00Z`, locale, timeZone),
          })
        : t("wp.dates.other");
  void ({} as Key);
  return (
    <Card>
      <CardHeader title={t("wp.dates.title")} level={2} />
      <CardBody>
        {r.data.dates.length ? (
          <ul role="list" style={{ margin: 0, paddingLeft: 20 }}>
            {[...r.data.dates]
              .sort((a, b) => a.on.localeCompare(b.on))
              .map((d, i) => (
                <li key={`${d.kind}-${i}`}>
                  <strong>{formatDate(`${d.on}T12:00:00Z`, locale, timeZone)}</strong> · {line(d)}
                </li>
              ))}
          </ul>
        ) : (
          <p className="poe-muted" style={{ margin: 0 }}>
            {t("wp.dates.empty")}
          </p>
        )}
      </CardBody>
    </Card>
  );
}
