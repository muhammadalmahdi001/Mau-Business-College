import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
/** Records who received an authorised export and when, with the export's hash and purpose, and chains each entry to the previous one so the list of disclosures cannot be edited quietly. Also lists disclosures for a portfolio. */
export interface Disclosure {
  seq: number;
  portfolioId: string;
  exportSha256: string;
  recipientName: string;
  recipientOrg: string;
  purpose: string;
  authorisedBy: string;
  recordedBy: string;
  at: string;
  prev: string;
  hash: string;
}
import { createHash } from "node:crypto";
type In =
  | {
      op: "record";
      portfolioId: string;
      exportSha256: string;
      recipientName: string;
      recipientOrg: string;
      purpose: string;
      authorisedBy: string;
    }
  | { op: "list"; portfolioId: string }
  | { op: "verify" };
export default defineService<In, any>(
  {
    code: "POE-CDACC-027",
    name: "Record the date and recipient of an authorised export",
    roles: ["registrar", "programme_coordinator", "qa_officer", "institution_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const all = () =>
      rt.store
        .list<Disclosure>("export.disclosure")
        .map((x) => x.doc)
        .sort((a, b) => a.seq - b.seq);
    const h = (d: Omit<Disclosure, "hash">) =>
      createHash("sha256")
        .update(
          JSON.stringify([
            d.seq,
            d.portfolioId,
            d.exportSha256,
            d.recipientName,
            d.recipientOrg,
            d.purpose,
            d.authorisedBy,
            d.recordedBy,
            d.at,
            d.prev,
          ]),
        )
        .digest("hex");
    if (i.op === "list")
      return { disclosures: all().filter((d) => d.portfolioId === i.portfolioId) };
    if (i.op === "verify") {
      let prev = "GENESIS";
      for (const d of all()) {
        if (d.prev !== prev || h(d) !== d.hash) return { intact: false, brokenAt: d.seq };
        prev = d.hash;
      }
      return { intact: true, count: all().length };
    }
    ensure(/^[a-f0-9]{64}$/i.test(i.exportSha256), "export hash must be a SHA-256");
    ensure(
      !!i.recipientName.trim() && !!i.recipientOrg.trim(),
      "recipient name and organisation are required",
    );
    ensure(i.purpose.trim().length >= 5, "state the purpose");
    ensure(!!rt.store.get(C.portfolio, i.portfolioId), "portfolio not found");
    ensure(
      i.authorisedBy !== ctx.actor.id || ctx.actor.roles.includes("institution_admin"),
      "someone else must authorise this disclosure",
    );
    const list = all();
    const last = list[list.length - 1];
    const base = {
      seq: (last?.seq ?? 0) + 1,
      portfolioId: i.portfolioId,
      exportSha256: i.exportSha256.toLowerCase(),
      recipientName: i.recipientName.trim(),
      recipientOrg: i.recipientOrg.trim(),
      purpose: i.purpose.trim(),
      authorisedBy: i.authorisedBy,
      recordedBy: ctx.actor.id,
      at: ctx.now().toISOString(),
      prev: last?.hash ?? "GENESIS",
    };
    const d: Disclosure = { ...base, hash: h(base) };
    rt.store.put("export.disclosure", String(d.seq).padStart(8, "0"), d);
    rt.audit({
      actor: ctx.actor.id,
      action: "export.disclosed",
      entity: "portfolio",
      entityId: i.portfolioId,
      data: { seq: d.seq, org: d.recipientOrg },
    });
    return { recorded: true, disclosure: d };
  },
);
