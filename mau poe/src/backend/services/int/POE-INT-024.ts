import { defineService } from "../../core/service";
export default defineService<
  {
    local: Array<{ sourceId: string; sha256?: string; status?: string }>;
    remote: Array<{ sourceId: string; sha256?: string; status?: string }>;
  },
  {
    inSync: number;
    onlyLocal: string[];
    onlyRemote: string[];
    differing: Array<{ sourceId: string; fields: string[] }>;
  }
>(
  {
    code: "POE-INT-024",
    name: "Provide reconciliation reports for mismatched records",
    roles: ["system_admin", "qa_officer", "registrar", "programme_coordinator"],
    covers: ["POE-INT-023"],
  },
  ({ local, remote }) => {
    const r = new Map(remote.map((x) => [x.sourceId, x]));
    const l = new Map(local.map((x) => [x.sourceId, x]));
    const diff: Array<{ sourceId: string; fields: string[] }> = [];
    let ok = 0;
    for (const a of local) {
      const b = r.get(a.sourceId);
      if (!b) continue;
      const f = (["sha256", "status"] as const).filter((k) => a[k] !== b[k]);
      f.length ? diff.push({ sourceId: a.sourceId, fields: [...f] }) : ok++;
    }
    return {
      inSync: ok,
      onlyLocal: local.filter((x) => !r.has(x.sourceId)).map((x) => x.sourceId),
      onlyRemote: remote.filter((x) => !l.has(x.sourceId)).map((x) => x.sourceId),
      differing: diff,
    };
  },
);
