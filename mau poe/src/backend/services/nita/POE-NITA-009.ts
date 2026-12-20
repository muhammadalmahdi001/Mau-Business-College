import { defineService } from "../../core/service";
export interface Doc {
  key: string;
  label: string;
  mandatory: boolean;
  validityDays?: number;
}
export default defineService<
  {
    checklist: Doc[];
    provided: Array<{ key: string; issuedOn?: string; verifiedBy?: string }>;
    asOf?: string;
  },
  {
    items: Array<{ key: string; label: string; status: "ok" | "missing" | "unverified" | "stale" }>;
    eligibleToBook: boolean;
  }
>(
  {
    code: "POE-NITA-009",
    name: "Support candidate registration-document checklists",
    roles: ["centre_manager", "registrar", "programme_coordinator"],
    covers: ["POE-NITA-010"],
  },
  ({ checklist, provided, asOf }, ctx) => {
    const now = new Date(asOf ?? ctx.now().toISOString()).getTime();
    const items = checklist.map((d) => {
      const p = provided.find((x) => x.key === d.key);
      let status: "ok" | "missing" | "unverified" | "stale" = "ok";
      if (!p) status = "missing";
      else if (!p.verifiedBy) status = "unverified";
      else if (
        d.validityDays &&
        p.issuedOn &&
        now - new Date(p.issuedOn).getTime() > d.validityDays * 86400000
      )
        status = "stale";
      return { key: d.key, label: d.label, status };
    });
    return {
      items,
      eligibleToBook: checklist.every((d, i) => !d.mandatory || items[i].status === "ok"),
    };
  },
);
