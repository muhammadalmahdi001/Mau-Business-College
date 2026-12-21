// A44 MOB — mounted at /api/registry-mob44. Mobile security controls, local-data protection and remote wipe, offline content expiry, offline assessment restrictions, device compatibility probes and privacy-safe usage analytics.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as security from "../lib/mobile-security-controls-service.js";
import * as local from "../lib/local-data-protection-service.js";
import * as expiry from "../lib/offline-content-expiry-service.js";
import * as offlineAssess from "../lib/offline-assessment-restrictions-service.js";
import * as compat from "../lib/supported-device-compatibility-service.js";
import * as analytics from "../lib/mobile-usage-analytics-service.js";

export const registryMob44Router = Router();
const R = registryMob44Router; const STAFF = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"] as const; const ADM = ["SUPER_ADMIN", "ICT_ADMIN"] as const;
const hits = new Map<string, { n: number; at: number }>();
const limited = (ip: string, max = 30) => { const now = Date.now(); const h = hits.get(ip); if (!h || now - h.at > 60_000) { hits.set(ip, { n: 1, at: now }); return false; } h.n++; return h.n > max; };
/* MOB025/026 */
ep(R, "post", "/devices", [], z.object({ deviceId: z.string().max(80), platform: z.string().max(10), appVersion: z.string().max(20).optional(), flags: z.array(z.string().max(20)).max(10).optional(), osMajor: z.number().int().optional() }), ({ actor, body }) => security.register(actor, body), 200);
ep(R, "get", "/devices", [], null, ({ actor }) => security.mine(actor));
ep(R, "get", "/devices/:id/status", [], null, ({ actor, id }) => security.status(actor, id));
ep(R, "put", "/devices/:id/trust", [], z.object({ trusted: z.boolean() }), ({ actor, id, body }) => security.trust(actor, id, body.trusted), 200);
ep(R, "put", "/devices/:id/lock-timeout", [], z.object({ seconds: z.number().int() }), ({ actor, id, body }) => security.setLockTimeout(actor, id, body.seconds), 200);
ep(R, "post", "/devices/:id/sign-out", [], z.object({ userId: z.string().max(40).optional() }), ({ actor, id, body }) => security.signOutDevice(actor, id, body.userId), 200);
ep(R, "get", "/devices/:id/key-material", [], null, ({ actor, id }) => local.keyMaterial(actor, id));
ep(R, "post", "/devices/:id/local-audit", [], z.object({ items: z.array(z.object({ name: z.string().max(80), encrypted: z.boolean(), ageDays: z.number() })).max(100) }), ({ actor, id, body }) => local.auditStored(actor, id, body.items), 200);
ep(R, "post", "/devices/:id/wipe", [], z.object({ userId: z.string().max(40).optional() }), ({ actor, id, body }) => local.requestWipe(actor, id, body.userId), 200);
ep(R, "get", "/devices/:id/wipe-check", [], null, ({ actor, id }) => local.wipeCheck(actor, id));
ep(R, "post", "/devices/:id/wipe-confirm", [], null, ({ actor, id }) => local.confirmWipe(actor, id), 200);
ep(R, "get", "/wipes/overdue", ADM, null, ({ actor }) => local.overdueWipes(actor));
/* MOB027/028 */
ep(R, "get", "/offline/expiry-policy", [], null, async () => expiry.policy());
ep(R, "get", "/courses/:id/offline/expiry", [], null, ({ actor, id, q }) => expiry.status(actor, id, q("deviceId") ?? ""));
ep(R, "get", "/courses/:id/offline/may-open", [], null, ({ actor, id, q }) => expiry.mayOpen(actor, id, q("deviceId") ?? "", q("kind") ?? "lesson", q("online") === "1"));
ep(R, "get", "/offline/expiring", [], null, ({ actor, q }) => expiry.expiring(actor, Number(q("hours") ?? 48)));
ep(R, "post", "/offline/expiry-sweep", ADM, null, async () => expiry.sweep(), 200);
ep(R, "get", "/assessments/:id/offline-check", [], null, ({ actor, id }) => offlineAssess.check(actor, id));
ep(R, "get", "/courses/:id/offline/assessments", [], null, ({ actor, id }) => offlineAssess.list(actor, id));
ep(R, "post", "/assessments/:id/offline-sync-check", ["STUDENT"], z.object({ startedAt: z.string().datetime().transform((v) => new Date(v)), finishedAt: z.string().datetime().transform((v) => new Date(v)), attemptsUsed: z.number().int().min(0).max(50) }), ({ actor, id, body }) => offlineAssess.judgeSync(actor, id, body, body.attemptsUsed), 200);
/* MOB029/030 — the probe and the counters are open so they work before sign-in; they store no identity and are rate limited per address */
R.get("/compatibility/requirements", (_req, res) => { res.json(compat.requirements()); });
R.post("/compatibility/probe", async (req, res) => { try { if (limited(req.ip ?? "x", 10)) { res.status(429).json({ message: "Too many probes. Try again in a minute." }); return; } const p = z.object({ features: z.record(z.boolean()) }).safeParse(req.body ?? {}); if (!p.success) { res.status(400).json({ message: "Send a features map of true/false values." }); return; } res.status(201).json(await compat.submitProbe(String(req.header("user-agent") ?? ""), p.data.features)); } catch (e) { const s = (e as { status?: number }).status ?? 500; res.status(s).json({ message: (e as Error).message }); } });
R.post("/analytics/track", async (req, res) => { try { if (limited(req.ip ?? "x", 120)) { res.status(204).end(); return; } const p = z.object({ event: z.string().max(30), platform: z.string().max(10), screen: z.string().max(20).optional(), optOut: z.boolean().optional() }).safeParse(req.body ?? {}); if (!p.success) { res.status(400).json({ message: "Invalid event." }); return; } const r = await analytics.track(p.data.event, p.data.platform, p.data.screen ?? "all", { dnt: req.header("dnt"), optOut: p.data.optOut }); res.status(r.recorded ? 202 : 204).end(); } catch { res.status(204).end(); } });
ep(R, "get", "/compatibility/matrix", STAFF, null, ({ actor, q }) => compat.matrix(actor, Number(q("days") ?? 30)));
ep(R, "get", "/compatibility/gaps", STAFF, null, ({ actor, q }) => compat.commonGaps(actor, Number(q("days") ?? 30)));
ep(R, "get", "/analytics/report", STAFF, null, ({ actor, q }) => analytics.report(actor, Number(q("days") ?? 14)));
ep(R, "get", "/analytics/funnel", STAFF, null, ({ actor, q }) => analytics.funnels(actor, q("steps") ? q("steps")!.split(",") : undefined, Number(q("days") ?? 14)));
ep(R, "get", "/analytics/daily", STAFF, null, ({ actor, q }) => analytics.daily(actor, q("event") ?? "app_open", Number(q("days") ?? 14)));
