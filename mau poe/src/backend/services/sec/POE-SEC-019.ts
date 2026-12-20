import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { ChainLink } from "../../core/chain";
const PRIVILEGED = [
  "config.",
  "permissions.",
  "access.granted",
  "access.revoked",
  "user.",
  "role.",
  "retention.",
  "legal_hold.",
  "backup.restore",
  "secret.",
  "decision.alteration_blocked",
  "audit.exported",
  "job.discarded",
  "job.redriven",
  "breakglass.",
];
/** Privileged administrative actions: pulls them out of the audit chain, groups by actor, and flags unusual ones — outside Nairobi working hours (06:00-20:00), several different privileged action kinds in a short span, first-ever use by that actor. Read-only. */
export default defineService<
  { from?: string; to?: string; actor?: string; workStartHour?: number; workEndHour?: number },
  {
    actions: Array<{
      seq: number;
      at: string;
      actor: string;
      action: string;
      entity: string;
      entityId: string;
      flags: string[];
    }>;
    byActor: Array<{ actor: string; count: number; flagged: number }>;
  }
>(
  {
    code: "POE-SEC-019",
    name: "Record privileged administrative actions",
    roles: ["system_admin", "institution_admin", "qa_officer", "auditor"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const off = rt.config.tzOffsetMinutes;
    const ws = i.workStartHour ?? 6;
    const we = i.workEndHour ?? 20;
    const links = rt.store
      .list<ChainLink<any>>(C.audit, (d: any) => typeof d.seq === "number" && d.payload)
      .map((x) => x.doc)
      .sort((a, b) => a.seq - b.seq);
    const seenBefore = new Set<string>();
    const out: Array<{
      seq: number;
      at: string;
      actor: string;
      action: string;
      entity: string;
      entityId: string;
      flags: string[];
    }> = [];
    const recent = new Map<string, Array<{ t: number; kind: string }>>();
    for (const l of links) {
      const p = l.payload;
      const priv = PRIVILEGED.some((x) => String(p.action).startsWith(x));
      if (!priv) continue;
      const key = `${p.actor}|${p.action}`;
      const flags: string[] = [];
      const t = Date.parse(l.at);
      const hr = new Date(t + off * 60000).getUTCHours();
      if (hr < ws || hr >= we) flags.push("outside working hours");
      if (!seenBefore.has(key)) flags.push("first time this actor used this action");
      seenBefore.add(key);
      const r = (recent.get(p.actor) ?? []).filter((x) => t - x.t < 600_000);
      r.push({ t, kind: p.action });
      recent.set(p.actor, r);
      if (new Set(r.map((x) => x.kind)).size >= 4)
        flags.push("many different privileged actions within 10 minutes");
      if (
        (!i.from || l.at >= i.from) &&
        (!i.to || l.at <= i.to) &&
        (!i.actor || p.actor === i.actor)
      )
        out.push({
          seq: l.seq,
          at: l.at,
          actor: p.actor,
          action: p.action,
          entity: p.entity,
          entityId: p.entityId,
          flags,
        });
    }
    const g = new Map<string, { count: number; flagged: number }>();
    for (const a of out) {
      const x = g.get(a.actor) ?? { count: 0, flagged: 0 };
      x.count++;
      if (a.flags.length) x.flagged++;
      g.set(a.actor, x);
    }
    return {
      actions: out.slice(-1000),
      byActor: [...g].map(([actor, v]) => ({ actor, ...v })).sort((a, b) => b.flagged - a.flagged),
    };
  },
);
