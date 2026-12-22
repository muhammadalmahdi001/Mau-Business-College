// A48 — /student|trainer|admin/f[/slug]: the hub lists the designed feature pages for a portal; a page shows its tabs, each a set of panels wired to the real API.
import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import Panel from "../../components/feature/Panels";
import { EmptyState, ErrorState, LoadingState } from "../../components/portal/StateViews";
import { getRole, useCurrentUserName } from "../../lib/api";
import { canSeeFeaturePage } from "../../lib/feature-visibility";
import { A18_LINKS } from "../../lib/a18-links";
import { STUDENT_LINKS_A24 } from "../../lib/student-links";
import { FEATURE_INDEX, useSpec } from "../../lib/features";
import { tidy } from "../../lib/features/tidy";
import type { Portal } from "../../lib/feature-kit";
import {
  useDeniedScreens,
  useEffectiveRoleGrants,
  useEffectiveRoles,
} from "../../components/portal/EffectiveRoleContext";

const SHELL: Record<Portal, string> = {
  student: "Student portal",
  trainer: "Trainer portal",
  admin: "Admin portal",
};
const CODES = /^(?:[A-Z]{2,6}\d{1,4}(?:\s*[,/&]\s*)?)+\s*:\s*/;
/** Panel hints start with register codes ("ADM027: ..."); show only the plain words. */
const scrub = <T extends { hint?: string }>(p: T): T =>
  p.hint ? { ...p, hint: p.hint.replace(CODES, "") } : p;
const linksFor = (p: Portal) =>
  p === "admin" ? A18_LINKS : p === "student" ? STUDENT_LINKS_A24 : [];

function SpecView({ portal, slug }: { portal: Portal; slug: string }) {
  const { spec: rawSpec, err } = useSpec(slug);
  const spec = rawSpec && { ...rawSpec, ...tidy(rawSpec.title, rawSpec.blurb) };
  const [sp, setSp] = useSearchParams();
  const [rev, setRev] = useState(0);
  const tabs = useMemo(
    () => (spec?.tabs ?? []).filter((t) => !t.portals || t.portals.includes(portal)),
    [spec, portal],
  );
  const tab = tabs.find((t) => t.id === sp.get("tab")) ?? tabs[0];
  if (err) return <ErrorState message={err} />;
  if (!spec) return <LoadingState />;
  return (
    <>
      <h1 className="font-display text-2xl">{spec.title}</h1>
      <p className="mt-1 max-w-3xl text-sm text-ink/70">{spec.blurb}</p>
      <div
        role="tablist"
        aria-label={spec.title}
        className="mt-4 flex gap-1 overflow-x-auto border-b border-line"
        onKeyDown={(e) => {
          const i = tabs.indexOf(tab);
          if (i < 0) return;
          const to =
            e.key === "ArrowRight"
              ? i + 1
              : e.key === "ArrowLeft"
                ? i - 1
                : e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? tabs.length - 1
                    : -1;
          if (to < 0) return;
          e.preventDefault();
          const nt = tabs[(to + tabs.length) % tabs.length];
          setSp({ tab: nt.id });
          requestAnimationFrame(() => document.getElementById(`tab-${nt.id}`)?.focus());
        }}
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={t === tab}
            aria-controls={`panel-${t.id}`}
            tabIndex={t === tab ? 0 : -1}
            onClick={() => setSp({ tab: t.id })}
            className={`min-h-[44px] shrink-0 whitespace-nowrap px-3 py-2 text-sm ${t === tab ? "border-b-2 border-navy font-medium text-navy" : "text-ink/65 hover:text-ink"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab && (
        <div
          role="tabpanel"
          id={`panel-${tab.id}`}
          aria-labelledby={`tab-${tab.id}`}
          className="mt-4 space-y-4"
          key={tab.id}
        >
          {tab.panels.map((raw, i) => {
            const p = scrub(raw);
            return <Panel key={tab.id + i} p={p} rev={rev} bump={() => setRev((r) => r + 1)} />;
          })}
        </div>
      )}
    </>
  );
}

export default function FeaturePage({ portal }: { portal: Portal }) {
  const userName = useCurrentUserName();
  const { slug } = useParams();
  const [find, setFind] = useState("");
  const role = getRole();
  const effectiveRoles = useEffectiveRoles();
  const effectiveGrants = useEffectiveRoleGrants();
  const deniedScreens = useDeniedScreens();
  const all = FEATURE_INDEX.filter(
    (f) =>
      f.portals.includes(portal) &&
      canSeeFeaturePage(portal, role, f.slug, effectiveRoles, effectiveGrants, deniedScreens),
  ).map((f) => ({ ...f, ...tidy(f.title, f.blurb) }));
  const q = find.trim().toLowerCase();
  const list = q
    ? all.filter((f) => `${f.title} ${f.blurb} ${f.slug}`.toLowerCase().includes(q))
    : all;
  const meta = all.find((f) => f.slug === slug);
  return (
    <PortalShell role={SHELL[portal]} links={linksFor(portal)} userName={userName}>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-ink/60">
        <Link to={`/${portal}/f`} className="underline">
          More tools
        </Link>
        {meta && <> / {meta.title}</>}
      </nav>
      {!slug && (
        <>
          <h1 className="font-display text-2xl">More tools</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink/70">
            Extra screens for things you may need now and then, grouped by what you want to do.
          </p>
          <label className="mt-4 block max-w-md text-sm">
            <span className="sr-only">Find a feature page</span>
            <input
              type="search"
              className="input w-full"
              placeholder={`Find among ${all.length} pages, e.g. quiz, exam, attendance`}
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
          </label>
          <p className="mt-2 text-xs text-ink/60" role="status">
            {q ? `${list.length} of ${all.length} pages match` : `${all.length} pages`}
          </p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((f) => (
              <li key={f.slug}>
                <Link
                  to={`/${portal}/f/${f.slug}`}
                  className="block h-full border border-line bg-white p-4 hover:border-navy"
                >
                  <span className="font-display text-base">{f.title}</span>
                  <span className="mt-1 block text-sm text-ink/65">{f.blurb}</span>
                </Link>
              </li>
            ))}
          </ul>
          {!list.length && (
            <EmptyState
              title={q ? "No page matches that search" : "No feature pages for this portal yet"}
            />
          )}
        </>
      )}
      {slug && !meta && (
        <ErrorState message="That page does not exist or is not part of your portal." />
      )}
      {slug && meta && <SpecView key={slug} portal={portal} slug={slug} />}
    </PortalShell>
  );
}
