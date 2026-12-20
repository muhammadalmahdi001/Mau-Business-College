import { forbidden, notFound } from "../core/service";
import { dispatch, requireRole, type RouteModule } from "./dash-kit";
import { personasFor } from "./personas";
import { lookupsFor } from "./f5/lookups";
import { FEATURES } from "./f5/registry";
import {
  autoSummary,
  coerce,
  F5,
  requirePersona,
  X,
  type Feature,
  type RunDoc,
  type Summary,
} from "./f5/kit";
import { NAV_F5, SCREEN_BY_ID, SCREENS } from "./f5/screens";
import { routes as extraRoutes } from "./f5/extras";
import type { Ctx } from "./learner";

export { NAV_F5 as NAV_F4 };

/* ------------------------------------------------------------------------------------------------
 * Batch F5 routes. `/f5/screen/:id` describes one task screen for the signed-in person; `/f5/run/:code` runs one
 * feature. The rules stay in the services: this file only decides who may open a screen, turns a form into typed
 * values, calls the service as the person, writes the run to the history and builds the plain answer.
 * ---------------------------------------------------------------------------------------------- */

const visible = (c: Ctx, f: Feature): boolean => {
  const mine = personasFor(c.actor);
  return f.personas.some((p) => mine.includes(p));
};

const forPersona = (c: Ctx, screenId: string): Feature[] =>
  [...FEATURES.values()].filter((f) => f.screen === screenId && visible(c, f));

function runsOf(c: Ctx, code: string | null, subject: string | null, limit = 12): RunDoc[] {
  const isLearner = personasFor(c.actor)[0] === "learner";
  return c.app.store
    .list<RunDoc>(
      F5.run,
      (r) =>
        (!code || r.code === code) &&
        (!subject || r.subject === subject) &&
        (!isLearner || r.by === c.actor.id),
    )
    .map((r) => r.doc)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

export function hub(c: Ctx) {
  const x = new X(c);
  const runs = runsOf(c, null, null, 500);
  const week = x.now.getTime() - 7 * 86_400_000;
  const screens = SCREENS.map((s) => {
    const feats = forPersona(c, s.id);
    return {
      id: s.id,
      title: s.title,
      purpose: s.purpose,
      icon: s.icon,
      features: feats.length,
      groups: s.groups.filter((g) => feats.some((f) => f.group === g.id)).length,
      runsThisWeek: runs.filter(
        (r) => feats.some((f) => f.code === r.code) && Date.parse(r.at) >= week,
      ).length,
    };
  }).filter((s) => s.features > 0);
  return {
    screens,
    totalFeatures: screens.reduce((n, s) => n + s.features, 0),
    recent: runs.slice(0, 8).map((r) => ({
      ...r,
      title: FEATURES.get(r.code)?.title ?? r.code,
      screen: FEATURES.get(r.code)?.screen ?? null,
    })),
  };
}

export function screenView(c: Ctx, id: string) {
  const s = SCREEN_BY_ID.get(id);
  if (!s) throw notFound("That screen was not found");
  const feats = forPersona(c, id);
  if (!feats.length) throw forbidden("this screen is for another role");
  const x = new X(c);
  const lookups = lookupsFor(c, x);
  const last = new Map<string, RunDoc>();
  for (const r of runsOf(c, null, null, 800)) if (!last.has(r.code)) last.set(r.code, r);
  return {
    screen: { id: s.id, title: s.title, purpose: s.purpose, icon: s.icon },
    groups: s.groups
      .filter((g) => feats.some((f) => f.group === g.id))
      .map((g) => ({ ...g, count: feats.filter((f) => f.group === g.id).length })),
    features: feats.map((f) => ({
      code: f.code,
      group: f.group,
      title: f.title,
      purpose: f.purpose,
      fields: f.fields,
      last: last.get(f.code)
        ? {
            at: last.get(f.code)!.at,
            tone: last.get(f.code)!.tone,
            headline: last.get(f.code)!.headline,
          }
        : null,
    })),
    lookups,
  };
}

export async function runFeature(c: Ctx, code: string, body: any) {
  const f = FEATURES.get(code);
  if (!f) throw notFound("That task was not found");
  requirePersona(c, f.personas);
  const x = new X(c);
  const lookups = lookupsFor(c, x);
  const values = coerce(f.fields, body?.values ?? body ?? {}, lookups);
  const subject = f.subject
    ? f.subject(values)
    : ((values.portfolioId as string | undefined) ??
      (values.learnerId as string | undefined) ??
      null);
  const seq = c.app.store.nextSeq("f5.seq.run");
  const base = {
    id: `RUN-${seq}`,
    code,
    by: c.actor.id,
    at: x.now.toISOString(),
    subject: subject ?? null,
    values: trimValues(values),
  };
  let out: any;
  let summary: Summary;
  try {
    const input = await f.build(values, x);
    out = await c.app.rt.call(code, input, c.actor);
    summary = f.summarise ? f.summarise(out, values, x) : autoSummary(out);
    if (f.save) await f.save(out, values, x);
  } catch (e: any) {
    c.app.store.put(F5.run, base.id, {
      ...base,
      tone: "danger",
      headline: String(e?.message ?? "failed").slice(0, 200),
    } satisfies RunDoc);
    throw e;
  }
  const run: RunDoc = { ...base, tone: summary.tone, headline: summary.headline };
  c.app.store.put(F5.run, run.id, run);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "f5.run",
    entity: "feature",
    entityId: code,
    data: { subject: run.subject, tone: run.tone },
  });
  return {
    code,
    title: f.title,
    summary,
    run: { id: run.id, at: run.at, tone: run.tone, headline: run.headline },
  };
}

/** Long text and big lists are kept short in the history so one run cannot fill the store. */
function trimValues(v: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, val] of Object.entries(v))
    out[k] =
      typeof val === "string" ? val.slice(0, 300) : Array.isArray(val) ? val.slice(0, 20) : val;
  return out;
}

export function coverage(c: Ctx) {
  requireRole(c, "system_admin", "institution_admin", "qa_officer", "registrar", "auditor");
  const runs = c.app.store.list<RunDoc>(F5.run).map((r) => r.doc);
  const byCode = new Map<string, { n: number; failed: number; last: string }>();
  for (const r of runs) {
    const e = byCode.get(r.code) ?? { n: 0, failed: 0, last: "" };
    e.n++;
    if (r.tone === "danger") e.failed++;
    if (r.at > e.last) e.last = r.at;
    byCode.set(r.code, e);
  }
  const rows = [...FEATURES.values()].map((f) => ({
    code: f.code,
    title: f.title,
    screen: f.screen,
    group: f.group,
    personas: f.personas,
    runs: byCode.get(f.code)?.n ?? 0,
    failed: byCode.get(f.code)?.failed ?? 0,
    last: byCode.get(f.code)?.last || null,
  }));
  return { total: rows.length, used: rows.filter((r) => r.runs > 0).length, rows };
}

export const routes: RouteModule = async (input) => {
  const own = await dispatch(input, [
    ["GET", "/f5/hub", ({ input: i }) => hub(i.c)],
    ["GET", "/f5/screen/:id", ({ params, input: i }) => screenView(i.c, params.id)],
    [
      "POST",
      "/f5/run/:code",
      async ({ params, input: i }) => runFeature(i.c, params.code, await i.body()),
    ],
    [
      "GET",
      "/f5/runs",
      ({ input: i }) => ({
        runs: runsOf(i.c, i.query.get("code"), i.query.get("subject"), 30).map((r) => ({
          ...r,
          title: FEATURES.get(r.code)?.title ?? r.code,
        })),
      }),
    ],
    ["GET", "/f5/coverage", ({ input: i }) => coverage(i.c)],
  ]);
  if (own) return own;
  return extraRoutes(input);
};
