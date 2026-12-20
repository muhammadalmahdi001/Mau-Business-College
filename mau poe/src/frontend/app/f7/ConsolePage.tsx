import { useEffect, useMemo, useState } from "react";
import "./console.css";
import { PanelForm } from "../../b5/kit/PanelForm";
import { PANELS } from "../../b5/panels/specs/registry";
import type { PanelSpec } from "../../b5/kit/spec";
import { poe } from "../../api/poeClient";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  InlineAlert,
  PageHeader,
  Select,
  TextField,
} from "../design";
import { getToken } from "../api";
import { useResource } from "../data";
import { useT } from "../i18n/i18n";
import { useNavigate } from "../router";
import { LoadError, PageSkeleton, RouteLink } from "../ui";
import { Redirect } from "../access/pages";
import { slugify } from "../f5/slug";

interface Catalog {
  staff: boolean;
  services: Array<{ code: string; name: string }>;
}

/* Every tool gets a readable address of its own ("/tools/<name>"). The internal identifier is only used to talk to the server. */
const SLUG_OF = new Map<string, string>();
const BY_SLUG = new Map<string, PanelSpec>();
for (const p of PANELS) {
  let s = slugify(p.title);
  for (let n = 2; BY_SLUG.has(s); n++) s = `${slugify(p.title)}-${n}`;
  SLUG_OF.set(p.code, s);
  BY_SLUG.set(s, p);
}
const BY_CODE = new Map(PANELS.map((p) => [p.code, p]));
export const toolHref = (p: PanelSpec) => `/tools/${SLUG_OF.get(p.code)}`;
const PAGE = 24;
const generic = (p: PanelSpec) => /derived from the service input/i.test(p.blurb);

function ToolCard({ p }: { p: PanelSpec }) {
  const t = useT();
  const href = toolHref(p);
  const n = p.fields.filter((f) => !f.showWhen).length;
  return (
    <Card padding="md" className="poe-tool">
      <CardHeader
        level={2}
        kicker={p.group}
        title={p.title}
        action={p.autorun ? <Badge tone="brand">{t("cn.live")}</Badge> : null}
      />
      <CardBody>
        <p>{generic(p) ? t("cn.generic_blurb") : p.blurb}</p>
        <p className="poe-muted poe-tool__meta">
          {n ? t("cn.questions", { count: n }) : t("cn.no_questions")}
        </p>
        <RouteLink href={href} className="poe-textlink poe-tool__go">
          {t("cn.open")}
        </RouteLink>
      </CardBody>
    </Card>
  );
}

/** The tools a person's role may use, as cards you can search and filter. Each card opens the tool on a page of its own. The server checks every call. */
export function ConsolePage({ code }: { code?: string }) {
  const t = useT();
  const go = useNavigate();
  const r = useResource<Catalog>("/console/catalog");
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    poe.setHeaders((): Record<string, string> => {
      const k = getToken();
      return k ? { Authorization: `Bearer ${k}` } : {};
    });
  }, []);
  useEffect(() => setShown(PAGE), [q, group]);
  const allowed = useMemo(() => new Set((r.data?.services ?? []).map((s) => s.code)), [r.data]);
  const mine = useMemo(() => PANELS.filter((p) => allowed.has(p.code)), [allowed]);
  const groups = useMemo(() => [...new Set(mine.map((p) => p.group))], [mine]);
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return mine.filter(
      (p) =>
        (!group || p.group === group) &&
        (!n || `${p.title} ${p.group} ${generic(p) ? "" : p.blurb}`.toLowerCase().includes(n)),
    );
  }, [mine, q, group]);

  // Old links carried the internal identifier: send them to the readable address.
  const legacy = code && /^POE-/i.test(code) ? BY_CODE.get(code.toUpperCase()) : undefined;
  if (legacy) return <Redirect to={toolHref(legacy)} />;
  const spec = code ? BY_SLUG.get(code.toLowerCase()) : undefined;

  const header = (
    <PageHeader
      title={spec ? spec.title : t("cn.title")}
      purpose={spec ? (generic(spec) ? t("cn.generic_blurb") : spec.blurb) : t("cn.purpose")}
      onNavigate={go}
      breadcrumb={
        spec ? [{ label: t("cn.title"), href: "/tools" }, { label: spec.group }] : undefined
      }
    />
  );
  return (
    <div className="poe-page poe-console">
      {header}
      {r.error ? <LoadError error={r.error} onRetry={r.reload} titleKey="cn.error" /> : null}
      {!r.error && !r.data ? <PageSkeleton /> : null}
      {r.data && !r.data.staff ? <InlineAlert tone="info">{t("cn.staff_only")}</InlineAlert> : null}

      {r.data?.staff && code ? (
        spec && allowed.has(spec.code) ? (
          <PanelForm key={spec.code} spec={spec} plain fileName={SLUG_OF.get(spec.code)} />
        ) : (
          <EmptyState
            illustration="tools"
            title={t("cn.unknown_title")}
            description={t("cn.unknown")}
            action={
              <Button variant="primary" onClick={() => go("/tools")}>
                {t("cn.back")}
              </Button>
            }
          />
        )
      ) : null}

      {r.data?.staff && !code ? (
        <>
          <div className="poe-tools-bar">
            <TextField
              label={t("cn.search")}
              value={q}
              onChange={setQ}
              type="search"
              placeholder={t("cn.search_hint")}
              width="md"
            />
            <Select
              label={t("cn.group")}
              value={group}
              onChange={setGroup}
              placeholder={t("cn.all_groups")}
              options={groups.map((g) => ({ value: g, label: g }))}
              width="md"
            />
          </div>
          <p className="poe-muted" role="status">
            {t("cn.count", { count: list.length })}
          </p>
          {!list.length ? (
            q || group ? (
              <EmptyState
                compact
                illustration="tools"
                title={t("cn.none", { q: q || group })}
                description=""
              />
            ) : (
              <EmptyState illustration="portfolio" title={t("cn.empty")} description="" />
            )
          ) : (
            <>
              <ul className="poe-tools-grid" role="list">
                {list.slice(0, shown).map((p) => (
                  <li key={p.code}>
                    <ToolCard p={p} />
                  </li>
                ))}
              </ul>
              {list.length > shown ? (
                <p className="poe-tools-more">
                  <Button variant="secondary" onClick={() => setShown((n) => n + PAGE)}>
                    {t("cn.more", { count: list.length - shown })}
                  </Button>
                </p>
              ) : null}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
