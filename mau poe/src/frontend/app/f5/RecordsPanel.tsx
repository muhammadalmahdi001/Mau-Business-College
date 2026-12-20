import { useState } from "react";
import { Badge, Card, CardBody, CardHeader, Select, formatDateTime, useDesign } from "../design";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import type { RecordsModel } from "./models";

/**
 * Lasting records written by the tasks (declarations, extensions, tool versions, interviews ...), newest first.
 * A learner sees only records about themselves; the server decides what each person may read.
 */
export function RecordsPanel() {
  const t = useT();
  const { locale, timeZone } = useDesign();
  const [kind, setKind] = useState("");
  const r = useResource<RecordsModel>(
    `/f5/records${kind ? `?kind=${encodeURIComponent(kind)}` : ""}`,
  );
  if (r.error && !r.data) return null;
  if (!r.data) return null;
  const d = r.data;
  if (d.kinds.length === 0 && !kind) return null;

  return (
    <Card padding="md" className="poe-f5-records">
      <CardHeader
        level={2}
        title={t("f5.records.title")}
        action={
          <Badge>
            {t("f5.records.count", { count: d.kinds.reduce((n, k) => n + k.count, 0) })}
          </Badge>
        }
      />
      <CardBody>
        <p className="poe-muted">{t("f5.records.purpose")}</p>
        <Select
          label={t("f5.records.filter")}
          value={kind}
          onChange={setKind}
          placeholder={t("f5.records.all")}
          options={d.kinds.map((k) => ({ value: k.kind, label: `${k.label} (${k.count})` }))}
          width="md"
        />
        {d.rows.length === 0 ? (
          <p className="poe-muted">{t("f5.records.empty")}</p>
        ) : (
          <ol className="poe-f5-history" aria-label={t("f5.records.title")}>
            {d.rows.map((x) => (
              <li key={x.id}>
                <Badge tone="info">{x.label}</Badge>
                <span>{x.summary}</span>
                <span className="poe-muted">
                  {x.by} · {formatDateTime(x.at, locale, timeZone)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}
