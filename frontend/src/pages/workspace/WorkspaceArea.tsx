// A47 — /student|trainer|admin/workspace[/area]: the hub lists every feature area, an area lists its register features and opens each as a working screen.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import PortalShell from "../../components/portal/PortalShell";
import { PortalSection } from "../../components/portal/Primitives";
import { EmptyState, ErrorState, LoadingState } from "../../components/portal/StateViews";
import SectionView from "../../components/workspace/SectionView";
import { useCurrentUserName } from "../../lib/api";
import { A18_LINKS } from "../../lib/a18-links";
import { STUDENT_LINKS_A24 } from "../../lib/student-links";
import { loadWorkspaceModule, WORKSPACE_MODULES } from "../../lib/workspace-index";
import type { WSection } from "../../lib/workspace-types";

type Portal = "student" | "trainer" | "admin";
const SHELL: Record<Portal, string> = {
  student: "Student portal",
  trainer: "Trainer portal",
  admin: "Admin portal",
};
const NAME: Record<Portal, string> = {
  student: "Student features",
  trainer: "Trainer features",
  admin: "Staff features",
};
export const workspaceLinks = (p: Portal) => [{ to: `/${p}/workspace`, label: "All Features" }];

export default function WorkspaceArea({ portal }: { portal: Portal }) {
  const userName = useCurrentUserName();
  const { area, code } = useParams();
  const nav = useNavigate();
  const mods = useMemo(() => WORKSPACE_MODULES.filter((m) => m.portals.includes(portal)), [portal]);
  const [secs, setSecs] = useState<WSection[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const links =
    portal === "admin"
      ? [...A18_LINKS, ...workspaceLinks(portal)]
      : portal === "student"
        ? [...STUDENT_LINKS_A24, ...workspaceLinks(portal)]
        : workspaceLinks(portal);
  useEffect(() => {
    setSecs(null);
    setErr("");
    if (!area) return;
    let live = true;
    loadWorkspaceModule(area)
      .then((s) => live && setSecs(s.filter((x) => x.ops.some((o) => o.pt.includes(portal)))))
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
  }, [area, portal]);
  const meta = mods.find((m) => m.slug === area);
  const shown = (secs ?? []).filter(
    (s) => !q || (s.code + " " + s.title).toLowerCase().includes(q.toLowerCase()),
  );
  const current = secs?.find((s) => s.code === code) ?? null;
  return (
    <PortalShell role={SHELL[portal]} links={links} userName={userName}>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-ink/60">
        <Link to={`/${portal}/workspace`} className="underline">
          {NAME[portal]}
        </Link>
        {meta && (
          <>
            {" "}
            /{" "}
            <Link to={`/${portal}/workspace/${meta.slug}`} className="underline">
              {meta.name}
            </Link>
          </>
        )}
        {current && <> / {current.code}</>}
      </nav>
      {!area && (
        <>
          <h1 className="font-display text-2xl">{NAME[portal]}</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink/70">
            Every feature of the learning system that you may use, grouped by area. Open an area,
            pick a feature and use it on the page. What you can change depends on your role; the
            system tells you if something is not allowed.
          </p>
          <label className="mt-4 block max-w-sm text-sm font-medium">
            Find an area
            <input
              className="input mt-1"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="For example library or backups"
            />
          </label>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {mods
              .filter((m) => !q || m.name.toLowerCase().includes(q.toLowerCase()))
              .map((m) => (
                <li key={m.slug}>
                  <Link
                    to={`/${portal}/workspace/${m.slug}`}
                    className="block h-full border border-line bg-white p-4 hover:bg-cream"
                  >
                    <span className="font-mono text-xs uppercase text-ink/50">{m.slug}</span>
                    <span className="mt-1 block font-display text-base">{m.name}</span>
                    <span className="mt-2 block text-xs text-ink/60">
                      {m.sections} feature{m.sections === 1 ? "" : "s"}
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
          {!mods.length && <EmptyState title="No feature areas for this portal" />}
        </>
      )}
      {area && !meta && (
        <ErrorState message="That area does not exist or is not part of your portal." />
      )}
      {area && meta && (
        <>
          <h1 className="font-display text-2xl">{meta.name}</h1>
          {err && <ErrorState message={err} />}
          {!secs && !err && <LoadingState />}
          {secs && (
            <div className="mt-4 grid gap-4 lg:grid-cols-[18rem_1fr]">
              <div>
                <label className="block text-sm font-medium">
                  Filter
                  <input className="input mt-1" value={q} onChange={(e) => setQ(e.target.value)} />
                </label>
                <ul
                  className="mt-2 max-h-[70vh] divide-y divide-line overflow-y-auto border border-line bg-white text-sm"
                  aria-label="Features"
                >
                  {shown.map((s) => (
                    <li key={s.code}>
                      <button
                        type="button"
                        aria-current={s.code === code}
                        onClick={() => nav(`/${portal}/workspace/${meta.slug}/${s.code}`)}
                        className={`block w-full px-3 py-2 text-left ${s.code === code ? "bg-cream font-medium" : "hover:bg-cream"}`}
                      >
                        <span className="text-xs text-ink/55">{s.code}</span>
                        <br />
                        {s.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                {current ? (
                  <SectionView key={current.code} section={current} portal={portal} />
                ) : (
                  <PortalSection title="Choose a feature">
                    <p className="text-sm text-ink/70">
                      Pick a feature from the list to see its records and use it.
                    </p>
                  </PortalSection>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </PortalShell>
  );
}
