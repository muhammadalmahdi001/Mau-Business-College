import { defineService } from "../../core/service";
export default defineService<
  {
    portfolios: Array<{ id: string; curriculumVersion: string; state: string }>;
    versions: Array<{
      version: string;
      status: "approved" | "retired" | "draft";
      effectiveTo?: string;
      supersededBy?: string;
    }>;
    asOf: string;
  },
  {
    onCurrent: string[];
    onSuperseded: Array<{
      id: string;
      version: string;
      supersededBy?: string;
      migrationRequired: boolean;
    }>;
    unknownVersion: string[];
  }
>(
  {
    code: "POE-MAP-019",
    name: "Track curriculum version against each portfolio",
    roles: ["programme_coordinator", "qa_officer", "registrar", "institution_admin"],
  },
  ({ portfolios, versions, asOf }) => {
    const v = new Map(versions.map((x) => [x.version, x]));
    const cur: string[] = [];
    const sup: Array<{
      id: string;
      version: string;
      supersededBy?: string;
      migrationRequired: boolean;
    }> = [];
    const unk: string[] = [];
    for (const p of portfolios) {
      const x = v.get(p.curriculumVersion);
      if (!x) {
        unk.push(p.id);
        continue;
      }
      const ended = x.status === "retired" || (x.effectiveTo && x.effectiveTo < asOf);
      if (ended)
        sup.push({
          id: p.id,
          version: x.version,
          supersededBy: x.supersededBy,
          migrationRequired: !["verified", "archived", "withdrawn"].includes(p.state),
        });
      else cur.push(p.id);
    }
    return { onCurrent: cur, onSuperseded: sup, unknownVersion: unk };
  },
);
