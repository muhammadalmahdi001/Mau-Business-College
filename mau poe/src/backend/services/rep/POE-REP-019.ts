import { defineService } from "../../core/service";
export default defineService<
  {
    portfolios: Array<{ curriculumVersion: string; state: string }>;
    versions: Array<{ version: string; status: string }>;
  },
  Array<{ version: string; status: string; portfolios: number; active: number; completed: number }>
>(
  {
    code: "POE-REP-019",
    name: "Report curriculum-version coverage",
    roles: ["qa_officer", "programme_coordinator", "registrar", "institution_admin"],
  },
  ({ portfolios, versions }) => {
    const known = new Map(versions.map((v) => [v.version, v.status]));
    const all = [
      ...new Set([
        ...versions.map((v) => v.version),
        ...portfolios.map((p) => p.curriculumVersion),
      ]),
    ].sort();
    return all.map((v) => {
      const ps = portfolios.filter((p) => p.curriculumVersion === v);
      return {
        version: v,
        status: known.get(v) ?? "unregistered",
        portfolios: ps.length,
        active: ps.filter((p) =>
          ["draft", "active", "returned", "submitted", "under_review"].includes(p.state),
        ).length,
        completed: ps.filter((p) => ["verified", "archived"].includes(p.state)).length,
      };
    });
  },
);
