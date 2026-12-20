import type { Actor } from "../core/types";
import type { PoeApp } from "../runtime/app";
import { C } from "../runtime/collections";
import type { PersonDoc } from "../runtime/domain";
import * as L from "./learner";
import * as R from "./review";
import * as K from "./coordinator";
import * as A from "./admin";
import * as V from "./verify";
import * as T from "./trainer";
import { activePersona, navigationFor, personasFor, ROLE_KEY, CURRENT_BATCH } from "./personas";
import { plainError } from "./plain";
import type { RouteModule } from "./dash-kit";
import { routes as routesA } from "./f4a-learner";
import { routes as routesB } from "./f4b-workplace";
import { appealQueue } from "./f4b/appeals";
import { routes as routesC } from "./f4c-staff";
import { routes as routesD } from "./f4d-oversight";
import { routes as routesE } from "./f5-features";
import { routes as routesF } from "./f7-console";
import { routes as routesG } from "./f8-platform";

/** Batch F4 route modules. Each answers only the paths it owns and returns null otherwise. */
const F4_MODULES: RouteModule[] = [routesA, routesB, routesC, routesD, routesE, routesF, routesG];

export interface BffRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  readJson: () => Promise<any>;
}
export interface BffResponse {
  status: number;
  body: unknown;
}
const ok = (body: unknown, status = 200): BffResponse => ({ status, body });

/** Public, unauthenticated: what the sign-in screen needs to look like the institution. */
export function publicBrand(app: PoeApp) {
  const cfg = (app.store.get<Record<string, any>>(C.config, "brand") ?? {}) as Record<string, any>;
  return {
    name: cfg.name ?? "MAU Business College",
    tagline: cfg.tagline ?? null,
    supportEmail: cfg.supportEmail ?? null,
    supportPhone: cfg.supportPhone ?? null,
    batch: CURRENT_BATCH,
    languages: ["en", "sw"],
  };
}

function session(c: L.Ctx, requested: string | null) {
  const persona = activePersona(c.actor, requested);
  const person =
    c.app.store.get<PersonDoc>(C.person, c.actor.id) ?? c.app.store.get<any>(C.staff, c.actor.id);
  const nav = persona ? navigationFor(persona) : [];
  let feedback = 0;
  if (persona === "learner") {
    try {
      feedback = L.feedbackAndResults(c).unread;
    } catch {
      /* no portfolio yet */
    }
  }
  let queue = 0;
  if (persona === "assessor" || persona === "coordinator") {
    try {
      queue = R.reviewQueue(c, new URLSearchParams()).counts.waiting;
    } catch {
      /* not a review role */
    }
  }
  let appeals = 0;
  if (persona === "coordinator") {
    try {
      appeals = appealQueue(c).open;
    } catch {
      /* not a reviewer */
    }
  }
  const brand = publicBrand(c.app);
  return {
    user: { id: c.actor.id, name: person?.name ?? c.actor.id, roles: c.actor.roles },
    persona,
    personas: personasFor(c.actor),
    roleKey: persona ? ROLE_KEY[persona] : null,
    navigation: nav.map((n) => ({
      ...n,
      count:
        n.countKey === "feedback"
          ? feedback
          : n.countKey === "review_queue"
            ? queue
            : n.countKey === "appeals"
              ? appeals
              : null,
    })),
    brand,
    support: { email: brand.supportEmail, phone: brand.supportPhone },
  };
}

export async function handleBff(app: PoeApp, req: BffRequest, actor: Actor): Promise<BffResponse> {
  const c: L.Ctx = { app, actor };
  const p = req.path.replace(/^\/api\/poe\/v1/, "") || "/";
  const M = req.method;
  let m: RegExpExecArray | null;
  try {
    if (p === "/session" && M === "GET") return ok(session(c, req.query.get("as")));
    let cached: Promise<any> | null = null;
    const lazyBody = () => (cached ??= req.readJson());
    for (const mod of F4_MODULES) {
      const r = await mod({ c, method: M, path: p, query: req.query, body: lazyBody });
      if (r) return { status: r.status ?? 200, body: r.body };
    }
    if (M === "GET") {
      if (p === "/home") return ok(L.home(c));
      if (p === "/portfolio") return ok(L.portfolioView(c, req.query));
      if (p === "/portfolio/overview") return ok(L.portfolioOverview(c));
      if ((m = /^\/evidence\/([\w-]+)$/.exec(p))) return ok(L.evidenceDetail(c, m[1]));
      if (p === "/progress") return ok(L.progress(c));
      if (p === "/feedback") return ok(L.feedbackAndResults(c));
      if (p === "/criteria") return ok(L.criteriaPicker(c));
      if (p === "/notifications") return ok(L.notifications(c));
      if (p === "/profile") return ok(L.profile(c));
      if (p === "/search") return ok(L.search(c, req.query.get("q") ?? ""));
      if (p === "/submit/checklist") return ok(L.checklist(c));
      if ((m = /^\/uploads\/([\w-]+)$/.exec(p))) return ok(await L.uploadStatus(c, m[1]));
      if (p === "/submit/receipts") return ok(L.receipts(c));
      if (p === "/review/queue") return ok(R.reviewQueue(c, req.query));
      if ((m = /^\/review\/portfolios\/([\w-]+)$/.exec(p))) return ok(R.reviewPortfolio(c, m[1]));
      if ((m = /^\/review\/portfolios\/([\w-]+)\/handover$/.exec(p)))
        return ok(R.handoverOptions(c, m[1]));
      if (p === "/coordinator/overview") return ok(K.coordinatorOverview(c));
      if (p === "/coordinator/learners") return ok(K.coordinatorLearners(c, req.query));
      if (p === "/coordinator/assessors") return ok(K.coordinatorAssessors(c));
      if (p === "/verify/overview") return ok(V.verifierOverview(c, req.query));
      if (p === "/verify/recurring") return ok(await V.recurringIssues(c));
      if (p === "/verify/report") return ok(await V.verificationReport(c));
      if ((m = /^\/verify\/portfolios\/([\w-]+)$/.exec(p))) return ok(V.verifyPortfolio(c, m[1]));
      if (p === "/actions") return ok(await V.actionsList(c, req.query));
      if (p === "/trainer/overview") return ok(T.trainerOverview(c));
      if (p === "/trainer/learners") return ok(T.trainerLearners(c, req.query));
      if ((m = /^\/trainer\/learners\/([\w-]+)$/.exec(p))) return ok(T.trainerLearner(c, m[1]));
      if (p === "/admin/users") return ok(A.adminUsers(c, req.query));
      if (p === "/admin/audit") return ok(A.adminAudit(c, req.query));
      if (p === "/admin/health") return ok(A.adminHealth(c));
    }
    if (M === "POST") {
      const body = await lazyBody();
      if (p === "/uploads/start") return ok(await L.uploadStart(c, body));
      if ((m = /^\/uploads\/([\w-]+)\/finish$/.exec(p)))
        return ok(await L.uploadFinish(c, m[1], body ?? {}));
      if ((m = /^\/uploads\/([\w-]+)\/commit$/.exec(p)))
        return ok(await L.uploadCommit(c, m[1], body ?? {}));
      if (p === "/notifications/read") return ok(L.markNotificationsRead(c, body ?? {}));
      if (p === "/declaration") return ok(await L.signDeclaration(c, body ?? {}));
      if (p === "/submit") return ok(await L.submitPortfolio(c));
      if ((m = /^\/feedback\/([\w-]+)\/acknowledge$/.exec(p)))
        return ok(await L.acknowledgeFeedback(c, m[1], body ?? {}));
      if ((m = /^\/review\/evidence\/([\w-]+)\/decide$/.exec(p)))
        return ok(await R.actOnEvidence(c, m[1], body ?? {}));
      if (p === "/review/decisions") return ok(await R.recordDecision(c, body ?? {}));
      if ((m = /^\/review\/portfolios\/([\w-]+)\/return$/.exec(p)))
        return ok(await R.returnPortfolio(c, m[1], body ?? {}));
      if ((m = /^\/review\/portfolios\/([\w-]+)\/feedback$/.exec(p)))
        return ok(await R.giveFeedback(c, m[1], body ?? {}));
      if (p === "/review/handover") return ok(R.handOver(c, body ?? {}));
      if (p === "/verify/sample") return ok(await V.runSampling(c, body ?? {}));
      if ((m = /^\/verify\/portfolios\/([\w-]+)\/findings$/.exec(p)))
        return ok(await V.recordFinding(c, m[1], body ?? {}), 201);
      if ((m = /^\/verify\/portfolios\/([\w-]+)\/decide$/.exec(p)))
        return ok(await V.decide(c, m[1], body ?? {}));
      if (p === "/verify/actions") return ok(await V.createAction(c, body ?? {}), 201);
      if ((m = /^\/actions\/([\w.:-]+)$/.exec(p)))
        return ok(await V.updateAction(c, m[1], body ?? {}));
      if ((m = /^\/trainer\/learners\/([\w-]+)\/remind$/.exec(p)))
        return ok(T.remind(c, m[1], body ?? {}));
      if (p === "/admin/users") return ok(A.adminInvite(c, body ?? {}), 201);
      if ((m = /^\/admin\/users\/([\w.-]+)$/.exec(p)))
        return ok(A.adminUpdateUser(c, m[1], body ?? {}));
      if ((m = /^\/evidence\/([\w-]+)\/withdraw$/.exec(p)))
        return ok(await L.withdrawEvidence(c, m[1], body ?? {}));
      if ((m = /^\/evidence\/([\w-]+)\/replace$/.exec(p)))
        return ok(await L.replaceEvidence(c, m[1], body ?? {}));
      if ((m = /^\/evidence\/([\w-]+)\/criteria$/.exec(p)))
        return ok(await L.tagEvidence(c, m[1], body ?? {}));
    }
    return ok({ error: plainError(app, new Error("not found"), "route").error }, 404);
  } catch (e) {
    const r = plainError(
      app,
      e,
      `${M} ${p}`,
      /^\/(review|coordinator|admin|verify|trainer|actions|dash|f5|settings|platform|quality|accommodations)\/?/.test(
        p,
      ),
    );
    return { status: r.status, body: { error: r.error } };
  }
}
