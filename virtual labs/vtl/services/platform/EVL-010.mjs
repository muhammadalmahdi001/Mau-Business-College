import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
import { SECRET } from "../../core/auth.mjs";
const merkle = (hs) => {
  if (!hs.length) return sha("");
  let L = hs.map((h) => sha(h));
  while (L.length > 1) {
    const n = [];
    for (let k = 0; k < L.length; k += 2) n.push(sha(L[k] + (L[k + 1] || L[k])));
    L = n;
  }
  return L[0];
};
export default svc({
  id: "EVL-010",
  lab: "EVLAB",
  title: "Portfolio evidence manifest (Merkle root, signed)",
  summary:
    "Exports the learner's registered evidence and submission versions as a signed manifest with a Merkle root, and verifies a manifest later: detects altered, removed or forged entries.",
  stateful: true,
  fields: [
    f("action", "text", "export", "export | verify"),
    f("manifest", "json", null, "for verify"),
  ],
  run(i, ctx) {
    const items = (ctx.ws.get("svc:EVL-005:list") || []).map((e) => ({
        kind: "evidence",
        ref: e.name,
        sha256: e.sha256,
      })),
      subs = ctx.ws.keys("svc:EVL-004:").flatMap((k) => {
        const s = ctx.ws.get(k);
        return s.versions.map((v) => ({
          kind: "submission",
          ref: `${k.slice(12)}#v${v.v}`,
          sha256: v.sha,
          status: v.v === s.versions.length ? s.status : "superseded",
        }));
      }),
      all = [...items, ...subs].sort((a, b) => a.ref.localeCompare(b.ref));
    if (i.action === "export") {
      need(all.length, "No evidence or submissions to export yet");
      const body = {
        learner: ctx.user.id,
        generatedAt: ctx.now().toISOString(),
        entries: all,
        merkleRoot: merkle(all.map((e) => e.sha256)),
      };
      const sig = hmac(SECRET, JSON.stringify(body));
      ctx.audit("manifest.export", ctx.user.id, {
        root: body.merkleRoot.slice(0, 12),
        n: all.length,
      });
      return { manifest: { ...body, signature: sig }, entries: all.length };
    }
    need(i.action === "verify" && i.manifest?.entries, "verify needs a manifest");
    const { signature, ...body } = i.manifest,
      sigOk = hmac(SECRET, JSON.stringify(body)) === signature,
      rootOk = merkle(body.entries.map((e) => e.sha256)) === body.merkleRoot;
    const mine = body.learner === ctx.user.id || ["trainer", "admin"].includes(ctx.user.role);
    forbid(mine, "Cannot verify another learner's manifest");
    const owner = body.learner === ctx.user.id ? ctx.ws : ctx.wsOf(body.learner),
      cur = [
        ...(owner.get("svc:EVL-005:list") || []).map((e) => e.sha256),
        ...owner.keys("svc:EVL-004:").flatMap((k) => owner.get(k).versions.map((v) => v.sha)),
      ],
      missing = body.entries.filter((e) => !cur.includes(e.sha256)).map((e) => e.ref);
    return {
      signatureValid: sigOk,
      merkleRootValid: rootOk,
      entriesNotFoundInWorkspace: missing,
      verdict:
        sigOk && rootOk && !missing.length
          ? "AUTHENTIC and consistent with stored evidence"
          : "FAILED: " +
            [
              !sigOk && "signature invalid (manifest altered or forged)",
              !rootOk && "Merkle root mismatch (entries changed)",
              missing.length && "entries missing from workspace",
            ]
              .filter(Boolean)
              .join("; "),
    };
  },
});
