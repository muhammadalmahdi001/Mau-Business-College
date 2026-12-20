import { defineService } from "../../core/service";
export default defineService<
  {
    profile: { id: string; removeFields: string[]; maskFields?: string[]; dropFiles?: string[] };
    record: Record<string, unknown>;
    files: Array<{ path: string; kind: string }>;
  },
  {
    record: Record<string, unknown>;
    files: Array<{ path: string; kind: string }>;
    applied: { removed: string[]; masked: string[]; droppedFiles: number };
  }
>(
  {
    code: "POE-STO-013",
    name: "Support configurable export redaction",
    roles: ["registrar", "programme_coordinator", "institution_admin"],
    covers: ["POE-STO-024"],
  },
  ({ profile, record, files }) => {
    const out = { ...record };
    const removed: string[] = [];
    const masked: string[] = [];
    for (const f of profile.removeFields)
      if (f in out) {
        delete out[f];
        removed.push(f);
      }
    for (const f of profile.maskFields ?? [])
      if (typeof out[f] === "string") {
        const s = out[f] as string;
        out[f] = s.length <= 4 ? "****" : s.slice(0, 2) + "*".repeat(s.length - 4) + s.slice(-2);
        masked.push(f);
      }
    const keep = files.filter((x) => !(profile.dropFiles ?? []).includes(x.kind));
    return {
      record: out,
      files: keep,
      applied: { removed, masked, droppedFiles: files.length - keep.length },
    };
  },
);
