import { defineService, needRt } from "../../core/service";
/** Verifies protection in transit and at rest from the running system, not from claims: samples stored blobs (decrypt+hash check, confirm the on-disk form is not plaintext), checks that the configured public URL is HTTPS in production, that key ids are current, and reports blobs still wrapped by an old key (needing rewrap). */
export default defineService<
  { sample?: number; currentKeyId?: string },
  {
    atRest: {
      checked: number;
      ok: number;
      failures: Array<{ key: string; reason: string }>;
      oldKeyIds: Record<string, number>;
    };
    inTransit: {
      publicUrl: string | null;
      https: boolean | null;
      productionRequiresHttps: boolean;
      ok: boolean;
    };
    ok: boolean;
    recommendations: string[];
  }
>(
  {
    code: "POE-SEC-016",
    name: "Protect evidence in transit and at rest",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const all = rt.blobs.list();
    const n = Math.min(i.sample ?? 25, 200);
    const step = Math.max(1, Math.floor(all.length / Math.max(1, n)));
    const picked = all.filter((_, k) => k % step === 0).slice(0, n);
    const fails: Array<{ key: string; reason: string }> = [];
    let ok = 0;
    for (const b of picked) {
      const v = await rt.blobs.verify(b.key);
      if (v.ok) ok++;
      else fails.push({ key: b.key, reason: v.reason ?? "verification failed" });
    }
    const old: Record<string, number> = {};
    for (const b of all)
      if (i.currentKeyId && b.keyId !== i.currentKeyId) old[b.keyId] = (old[b.keyId] ?? 0) + 1;
    const url = rt.config.publicBaseUrl ?? null;
    const https = url ? url.startsWith("https://") : null;
    const prodNeeds = rt.config.nodeEnv === "production";
    const transitOk = !prodNeeds || https === true;
    const rec: string[] = [];
    if (!transitOk)
      rec.push(
        "set the public URL to an https:// address (or terminate TLS at a reverse proxy and say so in the config)",
      );
    if (fails.length)
      rec.push(`${fails.length} sampled file(s) failed verification; restore them from backup`);
    if (Object.keys(old).length) rec.push("run key rewrap for files still wrapped by an old key");
    return {
      atRest: { checked: picked.length, ok, failures: fails, oldKeyIds: old },
      inTransit: { publicUrl: url, https, productionRequiresHttps: prodNeeds, ok: transitOk },
      ok: transitOk && !fails.length,
      recommendations: rec,
    };
  },
);
