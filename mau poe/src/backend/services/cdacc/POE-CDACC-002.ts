import { defineService } from "../../core/service";
export default defineService<
  {
    qualificationCode: string;
    registry: Array<{
      code: string;
      title: string;
      version: string;
      verified: boolean;
      effectiveFrom: string;
      effectiveTo?: string;
    }>;
    openedOn: string;
  },
  { found: boolean; entry?: { code: string; version: string }; warnings: string[] }
>(
  {
    code: "POE-CDACC-002",
    name: "Map portfolios to applicable CDACC qualification records",
    roles: ["programme_coordinator", "registrar", "qa_officer"],
    covers: ["POE-CDACC-003"],
  },
  ({ qualificationCode, registry, openedOn }) => {
    const c = registry
      .filter(
        (r) =>
          r.code === qualificationCode &&
          r.effectiveFrom <= openedOn &&
          (!r.effectiveTo || r.effectiveTo >= openedOn),
      )
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
    if (!c.length)
      return {
        found: false,
        warnings: ["no qualification record effective on that date in the imported registry"],
      };
    const e = c[0];
    const w: string[] = [];
    if (!e.verified) w.push("registry entry has not been verified by a reviewer");
    if (c.length > 1)
      w.push("more than one effective record; the most recent was chosen - confirm");
    return { found: true, entry: { code: e.code, version: e.version }, warnings: w };
  },
);
