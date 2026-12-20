import { defineService } from "../../core/service";
export default defineService<
  {
    recorded: Array<{ evidenceId: string; versionNo: number; sha256: string }>;
    observed: Array<{ evidenceId: string; versionNo: number; sha256: string | null }>;
  },
  {
    intact: number;
    tampered: Array<{ evidenceId: string; versionNo: number }>;
    missingFiles: Array<{ evidenceId: string; versionNo: number }>;
    unrecorded: Array<{ evidenceId: string; versionNo: number }>;
  }
>(
  {
    code: "POE-AUD-012",
    name: "Detect unexpected changes to stored evidence",
    roles: ["qa_officer", "system_admin", "auditor", "internal_verifier"],
  },
  ({ recorded, observed }) => {
    const k = (x: { evidenceId: string; versionNo: number }) => `${x.evidenceId}#${x.versionNo}`;
    const rec = new Map(recorded.map((r) => [k(r), r]));
    const out = {
      intact: 0,
      tampered: [] as Array<{ evidenceId: string; versionNo: number }>,
      missingFiles: [] as Array<{ evidenceId: string; versionNo: number }>,
      unrecorded: [] as Array<{ evidenceId: string; versionNo: number }>,
    };
    for (const o of observed) {
      const r = rec.get(k(o));
      if (!r) out.unrecorded.push({ evidenceId: o.evidenceId, versionNo: o.versionNo });
      else if (o.sha256 === null)
        out.missingFiles.push({ evidenceId: o.evidenceId, versionNo: o.versionNo });
      else if (o.sha256 !== r.sha256)
        out.tampered.push({ evidenceId: o.evidenceId, versionNo: o.versionNo });
      else out.intact++;
    }
    for (const r of recorded)
      if (!observed.some((o) => k(o) === k(r)))
        out.missingFiles.push({ evidenceId: r.evidenceId, versionNo: r.versionNo });
    return out;
  },
);
