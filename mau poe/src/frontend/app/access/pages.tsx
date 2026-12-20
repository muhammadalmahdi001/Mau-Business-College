import { useEffect } from "react";
import { Button, EmptyState } from "../design";
import { useT } from "../i18n/i18n";
import type { Key } from "../i18n/en";
import { useNavigate, useLocation } from "../router";
import { useSession } from "../session";
import { PageSkeleton, RouteLink } from "../ui";

/** Shown for a screen that exists, but for another role. The server would refuse the data anyway; this explains it in plain words. */
export function AccessDenied({ owners }: { owners: string[] }) {
  const t = useT();
  const go = useNavigate();
  const { path, query } = useLocation();
  const { session, switchPersona } = useSession();
  const mine = session!.personas;
  const reachable = owners.find((o) => mine.includes(o) && o !== session!.persona);
  const names = owners.map((o) => t(`role.${o}` as Key));
  const why =
    owners.length > 1
      ? t("ax.denied.why_many", { roles: names.join(", ") })
      : t("ax.denied.why", { role: names[0] });
  const target = path + (query.toString() ? `?${query.toString()}` : "");
  return (
    <div className="poe-page" role="alert">
      <EmptyState
        illustration="tools"
        title={t("ax.denied.title")}
        description={`${why} ${reachable ? "" : t("ax.denied.ask")}`.trim()}
        action={
          reachable ? (
            <Button variant="primary" onClick={() => switchPersona(reachable, target)}>
              {t("ax.denied.switch", { role: t(`role.${reachable}` as Key) })}
            </Button>
          ) : (
            <Button variant="primary" onClick={() => go("/")}>
              {t("ax.denied.home")}
            </Button>
          )
        }
        secondaryAction={
          reachable ? (
            <Button variant="tertiary" onClick={() => go("/")}>
              {t("ax.denied.home")}
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}

/** A path that exists for nobody. It still lists the person's own screens so there is always a next step. */
export function NotFound() {
  const t = useT();
  const go = useNavigate();
  const { session } = useSession();
  const links = session!.navigation.filter((n) => n.route !== "/").slice(0, 8);
  return (
    <div className="poe-page">
      <EmptyState
        illustration="tools"
        title={t("ax.nf.title")}
        description={t("ax.nf.why")}
        action={
          <Button variant="primary" onClick={() => go("/")}>
            {t("ax.nf.home")}
          </Button>
        }
      />
      {links.length ? (
        <nav aria-label={t("ax.nf.pick")} className="poe-ax-links">
          <p className="poe-muted">{t("ax.nf.pick")}</p>
          <ul role="list">
            {links.map((n) => (
              <li key={n.id}>
                <RouteLink href={n.route} className="poe-textlink">
                  {t(n.labelKey as Key)}
                </RouteLink>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}

/** Replaces the address with the closest real screen; the person never sees an error for an old link. */
export function Redirect({ to }: { to: string }) {
  const t = useT();
  const go = useNavigate();
  useEffect(() => {
    go(to, { replace: true });
  }, [to, go]);
  return (
    <div role="status" aria-live="polite">
      <PageSkeleton />
      <span className="poe-sr-only">{t("ax.redirecting")}</span>
    </div>
  );
}
