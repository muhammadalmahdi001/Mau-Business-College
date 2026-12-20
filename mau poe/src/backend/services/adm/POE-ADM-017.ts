import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
export interface A11yOptions {
  textScale: number;
  highContrast: boolean;
  reducedMotion: boolean;
  dyslexiaFont: boolean;
  captionsDefault: boolean;
  extraTimeFactor: number;
  language: string;
}
const DEFAULTS: A11yOptions = {
  textScale: 1,
  highContrast: false,
  reducedMotion: false,
  dyslexiaFont: false,
  captionsDefault: true,
  extraTimeFactor: 1,
  language: "en",
};
type In =
  | { op: "get"; userId?: string }
  | { op: "set"; scope: "institution" | "user"; userId?: string; options: Partial<A11yOptions> };
/** Accessibility options: institution defaults, overridden per user. Bounded (text scale 0.8-2, extra-time 1-2). Users may change only their own; extra-time factor is an adjustment granted by staff, so users cannot raise it themselves. */
export default defineService<In, { effective: A11yOptions; problems?: string[] }>(
  { code: "POE-ADM-017", name: "Configure accessibility options", roles: "any" },
  (i, ctx) => {
    const rt = needRt(ctx);
    const inst = rt.store.get<Partial<A11yOptions>>(C.config, "a11y.institution") ?? {};
    const staff = ctx.actor.roles.some((r) =>
      ["institution_admin", "system_admin", "programme_coordinator"].includes(r),
    );
    const forUser = (id: string) => ({
      ...DEFAULTS,
      ...inst,
      ...(rt.store.get<Partial<A11yOptions>>("a11y.users", id) ?? {}),
    });
    if (i.op === "get") {
      const uid = i.userId ?? ctx.actor.id;
      ensure(uid === ctx.actor.id || staff, "you can only read your own settings");
      return { effective: forUser(uid) };
    }
    const o = i.options;
    const p: string[] = [];
    if (o.textScale !== undefined && !(o.textScale >= 0.8 && o.textScale <= 2))
      p.push("text scale must be 0.8-2");
    if (o.extraTimeFactor !== undefined && !(o.extraTimeFactor >= 1 && o.extraTimeFactor <= 2))
      p.push("extra time factor must be 1-2");
    if (o.language !== undefined && !/^[a-z]{2}(-[A-Z]{2})?$/.test(o.language))
      p.push("language must look like en or sw-KE");
    ensure(!p.length, p.join("; "));
    if (i.scope === "institution") {
      ensure(
        ctx.actor.roles.some((r) => ["institution_admin", "system_admin"].includes(r)),
        "only an administrator sets institution defaults",
      );
      rt.store.put(C.config, "a11y.institution", { ...inst, ...o });
      rt.audit({
        actor: ctx.actor.id,
        action: "a11y.institution_changed",
        entity: "config",
        entityId: "a11y",
      });
      return { effective: { ...DEFAULTS, ...inst, ...o } };
    }
    const uid = i.userId ?? ctx.actor.id;
    ensure(uid === ctx.actor.id || staff, "you can only change your own settings");
    ensure(
      !("extraTimeFactor" in o) || staff,
      "extra time is granted by staff and cannot be self-assigned",
    );
    const cur = rt.store.get<Partial<A11yOptions>>("a11y.users", uid) ?? {};
    rt.store.put("a11y.users", uid, { ...cur, ...o });
    if ("extraTimeFactor" in o)
      rt.audit({
        actor: ctx.actor.id,
        action: "a11y.extra_time_granted",
        entity: "person",
        entityId: uid,
        data: { factor: o.extraTimeFactor },
      });
    return { effective: forUser(uid) };
  },
);
