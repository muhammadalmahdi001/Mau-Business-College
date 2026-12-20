import { createHash } from "node:crypto";
import { defineService, ensure, needRt, PoeError } from "../../core/service";
import { checkSample, validShape, type Shape } from "../../core/contract";
import { callIntegration, loadIntegration } from "../../runtime/integration";
import { C3 } from "../../runtime/collections";
import vbl009 from "../int/POE-INT-009";

/** The interface the subsystem needs from the Virtual Business Lab: what POE-INT-009 reads from each completed activity. */
export const VBL_ACTIVITY_SHAPE: Shape = {
  id: "string",
  title: "string",
  completedAt: "date",
  score: "?number",
  url: "?string",
  criterionIds: "?array",
};
export interface VblLink {
  id: "current";
  documentedBy: string;
  documentVersion: string;
  shape: Shape;
  verifiedAt?: string;
  verifiedBy?: string;
  status: "documented" | "verified" | "mismatch" | "unreachable";
  problems: string[];
  sampleChecked?: number;
  lastSyncAt?: string;
  lastSync?: { created: number; unchanged: number; skipped: number };
}
type In =
  | { op: "document"; documentedBy: string; documentVersion: string; shape?: Shape }
  | { op: "verify"; registrationNo: string }
  | { op: "sync"; portfolioId?: string }
  | { op: "status" };
/**
 * Integration with the existing Virtual Business Lab through its DOCUMENTED interface, never by guessing. `document` records which
 * document describes the lab's activity feed (title and version) and the fields relied on; `verify` fetches a real sample for a named
 * learner and compares every item with the documented fields; `sync` pulls evidence (POE-INT-009) only while the contract is verified,
 * and a later mismatch stops it. Written against a mock lab; it has not been run against the real VBL, so it is marked black.
 */
export default defineService<In, any>(
  {
    code: "POE-VBL-001",
    name: "Integrate with the existing VBL using documented interfaces",
    roles: ["system_admin", "institution_admin", "programme_coordinator"],
    covers: ["POE-INT-009"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const get = () => rt.store.get<VblLink>(C3.vblLinks, "current");
    const put = (l: VblLink) => rt.store.put(C3.vblLinks, "current", l);
    if (i.op === "status") return { link: get() };
    if (i.op === "document") {
      ensure(
        i.documentedBy.trim().length >= 5 && i.documentVersion.trim().length >= 1,
        "name the VBL's interface document and its version",
      );
      const shape = i.shape ?? VBL_ACTIVITY_SHAPE;
      ensure(validShape(shape), "the field list is not valid");
      for (const k of ["id", "title", "completedAt"])
        ensure(
          k in shape && !shape[k].startsWith("?"),
          `the field '${k}' is needed by the subsystem and must be required`,
        );
      const l: VblLink = {
        id: "current",
        documentedBy: i.documentedBy.trim(),
        documentVersion: i.documentVersion.trim(),
        shape,
        status: "documented",
        problems: [],
      };
      put(l);
      rt.audit({
        actor: ctx.actor.id,
        action: "vbl.interface_documented",
        entity: "integration",
        entityId: "vbl",
        data: { documentedBy: l.documentedBy, version: l.documentVersion },
      });
      return { link: l };
    }
    const link = get();
    if (!link)
      throw new PoeError(
        "CONTRACT_NOT_DOCUMENTED",
        "record the VBL interface document first (op: document)",
        409,
      );
    loadIntegration(rt, "vbl");
    if (i.op === "verify") {
      ensure(
        !!i.registrationNo,
        "give the registration number of a learner who has completed lab activities",
      );
      const r = await callIntegration<any>(rt, "vbl", {
        path: "activities",
        query: { registrationNo: i.registrationNo, status: "completed" },
      });
      if (!r.ok) {
        const l = {
          ...link,
          status: "unreachable" as const,
          problems: [`the lab answered HTTP ${r.status}${r.error ? `: ${r.error}` : ""}`],
        };
        put(l);
        return { link: l };
      }
      const items: unknown[] = Array.isArray(r.body)
        ? r.body
        : Array.isArray(r.body?.items)
          ? r.body.items
          : [];
      const res = checkSample(items, link.shape);
      const l: VblLink = {
        ...link,
        status: res.ok ? "verified" : "mismatch",
        problems: res.problems,
        sampleChecked: res.checked,
        verifiedAt: res.ok ? ctx.now().toISOString() : undefined,
        verifiedBy: res.ok ? ctx.actor.id : undefined,
      };
      put(l);
      rt.audit({
        actor: ctx.actor.id,
        action: res.ok ? "vbl.contract_verified" : "vbl.contract_mismatch",
        entity: "integration",
        entityId: "vbl",
        data: {
          checked: res.checked,
          problems: res.problems.length,
          sha: createHash("sha256")
            .update(JSON.stringify(items.slice(0, 20)))
            .digest("hex"),
        },
      });
      return { link: l };
    }
    if (link.status !== "verified")
      throw new PoeError(
        "CONTRACT_NOT_VERIFIED",
        `the VBL interface is ${link.status}; verify it against a real sample before syncing${link.problems.length ? ` (${link.problems[0]})` : ""}`,
        409,
      );
    let out;
    try {
      out = await vbl009.execute({ portfolioId: i.portfolioId }, ctx);
    } catch (e: any) {
      put({ ...link, status: "unreachable", problems: [String(e?.message ?? e).slice(0, 200)] });
      throw e;
    }
    const done = out as { created: number; unchanged: number; skipped: unknown[] };
    const upd: VblLink = {
      ...link,
      lastSyncAt: ctx.now().toISOString(),
      lastSync: { created: done.created, unchanged: done.unchanged, skipped: done.skipped.length },
    };
    put(upd);
    return { link: upd, ...done };
  },
);
