import { defineService } from "../../core/service";
export default defineService<
  {
    actions: Array<{
      at: string;
      kind: "archived" | "disposed" | "legal_hold_placed" | "legal_hold_released" | "restored";
      recordCount: number;
      approvedBy?: string;
    }>;
    from: string;
    to: string;
  },
  {
    totals: Record<string, { events: number; records: number }>;
    disposalsWithoutApproval: number;
    period: string;
  }
>(
  {
    code: "POE-REP-020",
    name: "Report retention and archival actions",
    roles: ["qa_officer", "auditor", "institution_admin", "registrar"],
  },
  ({ actions, from, to }) => {
    const inR = actions.filter((a) => a.at.slice(0, 10) >= from && a.at.slice(0, 10) <= to);
    const t: Record<string, { events: number; records: number }> = {};
    for (const a of inR) {
      const x = (t[a.kind] ??= { events: 0, records: 0 });
      x.events++;
      x.records += a.recordCount;
    }
    return {
      totals: t,
      disposalsWithoutApproval: inR.filter((a) => a.kind === "disposed" && !a.approvedBy).length,
      period: `${from} to ${to}`,
    };
  },
);
