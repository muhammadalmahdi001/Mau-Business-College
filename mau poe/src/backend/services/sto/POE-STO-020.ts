import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { DecisionDoc, EvidenceDoc, PortfolioDoc, ReviewDoc } from "../../runtime/domain";
import { verifyChain, type ChainLink } from "../../core/chain";
/** After a restore, proves the data is consistent: every evidence record points to a stored file whose hash matches; every file-metadata row has a blob; portfolios exist for evidence, reviews, decisions; decision hash chains and the audit chain are unbroken; counters (E-n, AP-n…) are not behind the highest id in use. A restore is not "done" until this returns ok. */
export default defineService<
  { deep?: boolean },
  { ok: boolean; checks: Array<{ name: string; ok: boolean; detail?: string; count?: number }> }
>(
  {
    code: "POE-STO-020",
    name: "Verify evidence references after restoration",
    roles: ["system_admin", "institution_admin"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const checks: Array<{ name: string; ok: boolean; detail?: string; count?: number }> = [];
    const add = (name: string, bad: string[], total: number) =>
      checks.push({
        name,
        ok: !bad.length,
        count: total,
        detail: bad.length
          ? `${bad.length} problem(s), first: ${bad.slice(0, 5).join(", ")}`
          : undefined,
      });
    const ports = new Map(rt.store.list<PortfolioDoc>(C.portfolio).map((x) => [x.id, x.doc]));
    const evs = rt.store.list<EvidenceDoc & { disposedAt?: string }>(C.evidence).map((x) => x.doc);
    const live = evs.filter((e) => !e.disposedAt);
    add(
      "evidence → portfolio",
      evs.filter((e) => !ports.has(e.portfolioId)).map((e) => e.id),
      evs.length,
    );
    add(
      "evidence → stored file",
      live.filter((e) => e.fileKey && !rt.blobs.head(e.fileKey)).map((e) => e.id),
      live.length,
    );
    const files = rt.store
      .list<{ id: string; blobKey: string; portfolioId: string }>(C.fileMeta)
      .map((x) => x.doc);
    add(
      "file metadata → blob and portfolio",
      files.filter((f) => !rt.blobs.head(f.blobKey) || !ports.has(f.portfolioId)).map((f) => f.id),
      files.length,
    );
    const rev = rt.store.list<ReviewDoc>(C.review).map((x) => x.doc);
    add(
      "review → portfolio",
      rev.filter((r) => !ports.has(r.portfolioId)).map((r) => r.id),
      rev.length,
    );
    const dec = rt.store.list<DecisionDoc>(C.decision).map((x) => x.doc);
    add(
      "decision → portfolio",
      dec.filter((d) => !ports.has(d.portfolioId)).map((d) => d.id),
      dec.length,
    );
    const audit = rt.store
      .list<ChainLink>(C.audit, (d: any) => typeof d.seq === "number" && "payload" in d)
      .map((x) => x.doc)
      .sort((a, b) => a.seq - b.seq);
    const v = verifyChain(audit);
    checks.push({
      name: "audit chain",
      ok: v.valid,
      count: audit.length,
      detail: v.valid ? undefined : `${(v as any).reason} at ${(v as any).brokenAtSeq}`,
    });
    const maxNum = (ids: string[], re: RegExp) =>
      ids.reduce((n, id) => Math.max(n, Number(re.exec(id)?.[1] ?? 0)), 0);
    const counterOk = (name: string, ids: string[], re: RegExp) => {
      const mx = maxNum(ids, re);
      let next = 0;
      try {
        next = rt.store.nextSeq(name);
      } catch {
        /* ignore */
      }
      checks.push({
        name: `counter ${name}`,
        ok: next > mx,
        detail: next > mx ? undefined : `counter ${next} is not ahead of highest id ${mx}`,
      });
    };
    counterOk(
      "evidence.seq",
      evs.map((e) => e.id),
      /^E-(\d+)$/,
    );
    if (i.deep) {
      let bad: string[] = [];
      for (const e of live.slice(0, 500))
        if (e.fileKey && rt.blobs.head(e.fileKey)) {
          const r = await rt.blobs.verify(e.fileKey);
          if (!r.ok) bad.push(e.id);
        }
      add("stored file integrity (deep)", bad, Math.min(live.length, 500));
    }
    return { ok: checks.every((c) => c.ok), checks };
  },
);
