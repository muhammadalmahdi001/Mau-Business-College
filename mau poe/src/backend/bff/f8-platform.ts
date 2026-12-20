import { PoeError } from "../core/service";
import { dispatch, type RouteModule } from "./dash-kit";
import { SettingsError, SETTING_KINDS, type SettingKind } from "../platform/settings/types";
import { KIND_SPECS } from "../platform/settings/kinds";
import type { Ctx } from "./learner";
import { FORBIDDEN_KEY_ROLES } from "../platform/apikeys";
import { ALL_ROLES } from "../core/types";
import { personasFor } from "./personas";
import { loadFacts, myPortfolio, declarationSigned } from "./learner";
import { templateStatus } from "../platform/settings/portfolio-template";

/** Setting, key and webhook errors are written for the person who sees them, so they keep their own status and wording. */
const asPoe = (e: unknown): never => {
  if (e instanceof SettingsError)
    throw new PoeError(
      e.code,
      e.message,
      e.status,
      e.problems ? { problems: e.problems } : undefined,
    );
  throw e;
};
const wrap = async <T>(fn: () => T | Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    return asPoe(e);
  }
};
const kindOf = (v: string | null | undefined): SettingKind | undefined => {
  if (!v) return undefined;
  if (!SETTING_KINDS.includes(v as SettingKind))
    throw new PoeError("VALIDATION", `unknown kind '${v}'`, 422);
  return v as SettingKind;
};
const isAdmin = (c: Ctx) =>
  c.actor.roles.some((r) => r === "system_admin" || r === "institution_admin");
const needAdmin = (c: Ctx) => {
  if (!isAdmin(c)) throw new PoeError("FORBIDDEN", "only administrators can manage this", 403);
  if (c.actor.id.startsWith("svc:"))
    throw new PoeError("FORBIDDEN", "a machine key cannot manage keys or subscriptions", 403);
};
const staff = (c: Ctx) => personasFor(c.actor).some((p) => p !== "learner");

/**
 * Batch F8 routes: the settings centre (draft, check, submit, approve, history, restore), accommodations, evidence-quality checks,
 * and the platform screens for administrators (machine keys, webhooks, system status).
 */
export const routes: RouteModule = async (input) =>
  dispatch(input, [
    /* ------------------------------------------------------------ settings */
    [
      "GET",
      "/settings/overview",
      ({ input: i }) =>
        wrap(() => {
          const s = i.c.app.settings;
          const caps = s.capabilities(i.c.actor);
          const kinds = s.kindsFor(i.c.actor);
          return {
            kinds: SETTING_KINDS.map((k) => ({
              kind: k,
              label: KIND_SPECS[k].label,
              description: KIND_SPECS[k].description,
              scopeLabel: KIND_SPECS[k].scopeLabel,
              ...caps[k],
            })).filter((k) => k.read),
            settings: s.list(i.c.actor),
            canSeeAny: kinds.length > 0,
          };
        }),
    ],
    [
      "GET",
      "/settings/starter/:kind",
      ({ params, input: i }) =>
        wrap(() => {
          const k = kindOf(params.kind)!;
          if (!i.c.app.settings.capabilities(i.c.actor)[k].edit)
            throw new SettingsError("FORBIDDEN", "your role cannot edit these settings");
          return { kind: k, content: i.c.app.settings.starter(k) };
        }),
    ],
    [
      "GET",
      "/settings/export",
      ({ input: i }) => wrap(() => i.c.app.settings.exportBundle(i.c.actor)),
    ],
    [
      "POST",
      "/settings/import",
      async ({ input: i }) =>
        wrap(async () => i.c.app.settings.importBundle(i.c.actor, await i.body())),
    ],
    [
      "POST",
      "/settings",
      async ({ input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          const v = i.c.app.settings.create(i.c.actor, {
            kind: kindOf(b.kind)!,
            scope: b.scope,
            name: b.name,
            content: b.content,
            changeNote: b.changeNote,
          });
          return { versionId: v.id, settingId: v.settingId };
        }),
      201,
    ],
    [
      "GET",
      "/settings/versions/:id",
      ({ params, input: i }) => wrap(() => i.c.app.settings.versionDetail(i.c.actor, params.id)),
    ],
    [
      "POST",
      "/settings/versions/:id",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          const v = i.c.app.settings.update(
            i.c.actor,
            params.id,
            { content: b.content, changeNote: b.changeNote, title: b.title },
            typeof b.rev === "number" ? b.rev : undefined,
          );
          return i.c.app.settings.versionDetail(i.c.actor, v.id);
        }),
    ],
    [
      "POST",
      "/settings/versions/:id/check",
      ({ params, input: i }) =>
        wrap(async () => {
          const v = await i.c.app.settings.check(i.c.actor, params.id);
          return { validation: v.validation };
        }),
    ],
    [
      "POST",
      "/settings/versions/:id/submit",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          await i.c.app.settings.submit(i.c.actor, params.id, b.note);
          return i.c.app.settings.versionDetail(i.c.actor, params.id);
        }),
    ],
    [
      "POST",
      "/settings/versions/:id/withdraw",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          i.c.app.settings.withdraw(i.c.actor, params.id, b.note);
          return i.c.app.settings.versionDetail(i.c.actor, params.id);
        }),
    ],
    [
      "POST",
      "/settings/versions/:id/approve",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          await i.c.app.settings.approve(i.c.actor, params.id, {
            effectiveFrom: b.effectiveFrom,
            note: b.note,
          });
          return i.c.app.settings.versionDetail(i.c.actor, params.id);
        }),
    ],
    [
      "POST",
      "/settings/versions/:id/reject",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          i.c.app.settings.reject(i.c.actor, params.id, b.note);
          return i.c.app.settings.versionDetail(i.c.actor, params.id);
        }),
    ],
    [
      "GET",
      "/settings/compare",
      ({ input: i }) =>
        wrap(() =>
          i.c.app.settings.compare(i.c.actor, i.query.get("from") ?? "", i.query.get("to") ?? ""),
        ),
    ],
    [
      "GET",
      "/settings/:id",
      ({ params, input: i }) => wrap(() => i.c.app.settings.detail(i.c.actor, params.id)),
    ],
    [
      "POST",
      "/settings/:id/draft",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          const v = i.c.app.settings.newDraft(i.c.actor, params.id, {
            fromVersion: b.fromVersion,
            changeNote: b.changeNote,
          });
          return { versionId: v.id };
        }),
      201,
    ],
    [
      "POST",
      "/settings/:id/rollback",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          const v = await i.c.app.settings.rollback(
            i.c.actor,
            params.id,
            Number(b.version),
            b.note,
          );
          return { versionId: v.id };
        }),
    ],
    [
      "POST",
      "/settings/:id/retire",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          i.c.app.settings.retire(i.c.actor, params.id, b.note);
          return { retired: true };
        }),
    ],

    /* ------------------------------------------------------------ accommodations */
    [
      "GET",
      "/accommodations/mine",
      ({ input: i }) => wrap(() => i.c.app.accommodations.forLearner(i.c.actor)),
    ],
    [
      "POST",
      "/accommodations/request",
      async ({ input: i }) =>
        wrap(async () => i.c.app.accommodations.request(i.c.actor, (await i.body()) ?? {})),
      201,
    ],
    [
      "POST",
      "/accommodations/requests/:id/cancel",
      ({ params, input: i }) => wrap(() => i.c.app.accommodations.cancel(i.c.actor, params.id)),
    ],
    [
      "GET",
      "/accommodations/queue",
      ({ input: i }) => wrap(() => ({ requests: i.c.app.accommodations.queue(i.c.actor) })),
    ],
    [
      "POST",
      "/accommodations/requests/:id/decide",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          return i.c.app.accommodations.decide(i.c.actor, params.id, {
            approve: b.approve === true,
            note: b.note,
            extraTimePct: b.extraTimePct,
          });
        }),
    ],
    [
      "POST",
      "/accommodations/grants/:id/revoke",
      async ({ params, input: i }) =>
        wrap(async () =>
          i.c.app.accommodations.revoke(i.c.actor, params.id, ((await i.body()) ?? {}).note),
        ),
    ],

    /* ------------------------------------------------------------ what the programme requires (learner) */
    [
      "GET",
      "/requirements",
      ({ input: i }) => {
        const p = myPortfolio(i.c);
        const f = loadFacts(i.c, p);
        const st = templateStatus(
          i.c.app.rt,
          p,
          f.evidence,
          f.links as any,
          !!declarationSigned(i.c, p),
        );
        return {
          portfolioId: p.id,
          hasTemplate: !!st.template,
          template: st.template ? { name: st.template.name, version: st.template.version } : null,
          sections: st.sections,
          requiredLeft: st.sections.filter((x) => x.required && x.satisfied === false).length,
        };
      },
    ],

    /* ------------------------------------------------------------ evidence-quality checks */
    ["GET", "/quality/queue", ({ input: i }) => wrap(() => i.c.app.quality.queue(i.c.actor))],
    [
      "GET",
      "/quality/evidence/:id",
      ({ params, input: i }) => wrap(() => i.c.app.quality.view(i.c.actor, params.id)),
    ],
    [
      "POST",
      "/quality/evidence/:id",
      async ({ params, input: i }) =>
        wrap(async () => {
          const b = (await i.body()) ?? {};
          i.c.app.quality.record(i.c.actor, params.id, {
            answers: b.answers ?? {},
            notes: b.notes,
          });
          return i.c.app.quality.view(i.c.actor, params.id);
        }),
      201,
    ],

    /* ------------------------------------------------------------ platform (administrators) */
    [
      "GET",
      "/platform/overview",
      ({ input: i }) => {
        needAdmin(i.c);
        const q = i.c.app.rt.queue.stats();
        return {
          keys: i.c.app.apiKeys.list(),
          webhooks: i.c.app.webhooks.list(),
          roles: ALL_ROLES.filter((r) => !(FORBIDDEN_KEY_ROLES as string[]).includes(r)),
          queue: q,
          events: { last: i.c.app.rt.bus.lastSeq() },
          loop: (i.c.app as any).loopStats?.() ?? null,
          uptimeSec: Math.round(process.uptime()),
          node: process.version,
          env: i.c.app.rt.config.nodeEnv,
        };
      },
    ],
    [
      "POST",
      "/platform/keys",
      async ({ input: i }) => {
        needAdmin(i.c);
        return i.c.app.apiKeys.create(i.c.actor, (await i.body()) ?? {});
      },
      201,
    ],
    [
      "POST",
      "/platform/keys/:id/revoke",
      ({ params, input: i }) => {
        needAdmin(i.c);
        return i.c.app.apiKeys.revoke(i.c.actor, params.id);
      },
    ],
    [
      "POST",
      "/platform/keys/:id/rotate",
      async ({ params, input: i }) => {
        needAdmin(i.c);
        const b = (await i.body()) ?? {};
        return i.c.app.apiKeys.rotate(
          i.c.actor,
          params.id,
          b.graceHours === undefined ? 24 : Number(b.graceHours),
        );
      },
    ],
    [
      "POST",
      "/platform/webhooks",
      async ({ input: i }) => {
        needAdmin(i.c);
        return i.c.app.webhooks.create(i.c.actor, (await i.body()) ?? {});
      },
      201,
    ],
    [
      "POST",
      "/platform/webhooks/:id",
      async ({ params, input: i }) => {
        needAdmin(i.c);
        return { sub: i.c.app.webhooks.update(i.c.actor, params.id, (await i.body()) ?? {}) };
      },
    ],
    [
      "POST",
      "/platform/webhooks/:id/delete",
      ({ params, input: i }) => {
        needAdmin(i.c);
        i.c.app.webhooks.remove(i.c.actor, params.id);
        return { deleted: true };
      },
    ],
    [
      "POST",
      "/platform/webhooks/:id/rotate",
      async ({ params, input: i }) => {
        needAdmin(i.c);
        const b = (await i.body()) ?? {};
        return i.c.app.webhooks.rotateSecret(
          i.c.actor,
          params.id,
          b.graceHours === undefined ? 24 : Number(b.graceHours),
        );
      },
    ],
    [
      "POST",
      "/platform/webhooks/:id/ping",
      ({ params, input: i }) => {
        needAdmin(i.c);
        return i.c.app.webhooks.ping(i.c.actor, params.id);
      },
    ],
    [
      "GET",
      "/platform/webhooks/:id/deliveries",
      ({ params, input: i }) => {
        needAdmin(i.c);
        return { deliveries: i.c.app.webhooks.deliveries(params.id) };
      },
    ],
    [
      "POST",
      "/platform/deliveries/:id/replay",
      ({ params, input: i }) => {
        needAdmin(i.c);
        return i.c.app.webhooks.replay(i.c.actor, params.id);
      },
    ],
    [
      "GET",
      "/platform/events/catalogue",
      ({ input: i }) => {
        if (!staff(i.c)) throw new PoeError("FORBIDDEN", "staff only", 403);
        return { events: EVENT_CATALOGUE };
      },
    ],
  ]);

/** Event names an integration can subscribe to, with a plain description. Kept next to the routes so the screen and the API agree. */
export const EVENT_CATALOGUE: Array<{ type: string; description: string }> = [
  { type: "portfolio.submitted", description: "A learner submitted a portfolio" },
  { type: "portfolio.returned", description: "A portfolio was returned to the learner" },
  { type: "portfolio.verified", description: "A portfolio passed verification" },
  { type: "decision.recorded", description: "An assessment decision was recorded" },
  { type: "evidence.accepted", description: "Evidence was accepted" },
  { type: "evidence.quarantined", description: "An upload was held for a safety check" },
  { type: "review.assigned", description: "A portfolio was assigned to an assessor" },
  { type: "export.completed", description: "An export finished" },
  { type: "settings.activated", description: "A college setting went live" },
  { type: "accommodation.decided", description: "An accommodation request was decided" },
  { type: "quality.checked", description: "An evidence-quality check was recorded" },
  { type: "*", description: "Everything except sign-in events" },
];
