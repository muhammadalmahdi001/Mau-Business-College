import { defineService, ensure } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
interface E {
  seq: number;
  prevHash: string;
  hash: string;
  at: string;
  by: string;
  payload: unknown;
}
const GENESIS = "0".repeat(64);
/** Audit export: refuses to export a chain that fails verification, so exports are always provably intact. Includes a seal over the exported range. */
export default defineService<
  { chain: E[]; fromSeq?: number; toSeq?: number; redactPayloadKeys?: string[] },
  { entries: E[]; sealSha256: string; chainVerified: true; range: [number, number] }
>(
  {
    code: "POE-AUD-015",
    name: "Support audit-log export for authorised reviewers",
    roles: ["auditor", "qa_officer", "institution_admin", "system_admin"],
  },
  ({ chain, fromSeq = 1, toSeq = Infinity, redactPayloadKeys = [] }) => {
    let prev = GENESIS;
    for (const e of chain) {
      const h = sha256Hex(
        canonicalJson({ prev, seq: e.seq, at: e.at, by: e.by, payload: e.payload }),
      );
      ensure(e.prevHash === prev && e.hash === h, `chain broken at seq ${e.seq}; export refused`);
      prev = e.hash;
    }
    const sel = chain
      .filter((e) => e.seq >= fromSeq && e.seq <= toSeq)
      .map((e) => {
        if (!redactPayloadKeys.length || typeof e.payload !== "object" || !e.payload) return e;
        const p = { ...(e.payload as Record<string, unknown>) };
        for (const k of redactPayloadKeys) if (k in p) p[k] = "[redacted]";
        return { ...e, payload: p };
      });
    ensure(sel.length > 0, "no entries in range");
    return {
      entries: sel,
      sealSha256: sha256Hex(canonicalJson(sel.map((e) => e.hash))),
      chainVerified: true as const,
      range: [sel[0].seq, sel[sel.length - 1].seq] as [number, number],
    };
  },
);
