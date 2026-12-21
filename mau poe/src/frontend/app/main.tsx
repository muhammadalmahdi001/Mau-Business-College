import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ErrorState, ToastProvider, Button } from "./design";
import "./design/index.css";
import "./app.css";
import "./staff.css";
import { I18nProvider, useT } from "./i18n/i18n";
import { RouterProvider, matchRoute, useLocation } from "./router";
import { SessionProvider, useSession } from "./session";
import { Shell } from "./shell";
import { LoginPage } from "./pages/login";
import { PageSkeleton } from "./ui";
import { startSsoCheck } from "./api";
import { LearnerGate, GATE_EXEMPT } from "./f6/LearnerGate";
import { AccessDenied, NotFound, Redirect } from "./access/pages";
import { TITLES, fallbackFor, ownersOf, routesFor } from "./routing";

/**
 * Every signed-in screen goes through here. A person only ever gets their own role's screens:
 *  1. a path their workspace has renders;
 *  2. an old or mistyped link to something their workspace has is redirected to it;
 *  3. a path that belongs to another role says so, in plain words (and offers the workspace when they hold that role);
 *  4. anything else lands on the nearest real screen, or a helpful not-found page with their own menu.
 */
function Routes() {
  const t = useT();
  const { session } = useSession();
  const loc = useLocation();
  const persona = session!.persona ?? "";
  const routes = routesFor(persona);
  const m = matchRoute(routes, loc.path);
  useEffect(() => {
    const k =
      (persona === "assessor" && loc.path === "/"
        ? "nav.review_queue"
        : persona !== "learner" &&
            persona !== "trainer" &&
            persona !== "verifier" &&
            loc.path === "/"
          ? "nav.overview"
          : null) ??
      TITLES[loc.path] ??
      (loc.path.startsWith("/evidence/")
        ? "nav.portfolio"
        : loc.path.startsWith("/review/")
          ? "nav.review_queue"
          : null);
    document.title = `${k ? t(k as any) : t("app.name")} · ${session!.brand.name}`;
  }, [loc.path, t, session, persona]);

  let body;
  if (m)
    body =
      persona === "learner" && !GATE_EXEMPT.has(m.route.pattern) ? (
        <LearnerGate key={m.route.pattern}>{m.route.render(m.params)}</LearnerGate>
      ) : (
        m.route.render(m.params)
      );
  else {
    const query = loc.query.toString();
    const near = fallbackFor(persona, loc.path);
    const owners = ownersOf(loc.path).filter((o) => o !== persona);
    const alias = near && !owners.length ? near : null;
    if (alias) body = <Redirect to={alias.includes("?") || !query ? alias : `${alias}?${query}`} />;
    else if (owners.length) body = <AccessDenied owners={owners} />;
    else if (near) body = <Redirect to={near} />;
    else body = <NotFound />;
  }
  return <Shell>{body}</Shell>;
}

function Gate() {
  const t = useT();
  const { state, error, refresh, signOut } = useSession();
  if (state === "out") return <LoginPage />;
  if (state === "loading")
    return (
      <div className="poe-boot" role="status" aria-live="polite">
        <PageSkeleton />
        <span className="poe-sr-only">{t("app.loading")}</span>
      </div>
    );
  if (state === "error")
    return (
      <div className="poe-boot">
        <ErrorState
          title={error?.title ?? t("error.title")}
          why={error?.why ?? t("error.why")}
          next={error?.next ?? t("error.next")}
          reference={error?.reference || undefined}
          onRetry={() => void refresh()}
          retryLabel={t("error.retry")}
          extra={
            <Button variant="tertiary" onClick={signOut}>
              {t("profile.sign_out")}
            </Button>
          }
        />
      </div>
    );
  return <Routes />;
}

startSsoCheck(); // a sign-in that came back from the main portal is picked up before the session starts
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <ToastProvider>
        <RouterProvider>
          <SessionProvider>
            <Gate />
          </SessionProvider>
        </RouterProvider>
      </ToastProvider>
    </I18nProvider>
  </StrictMode>,
);
