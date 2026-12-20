import { defineService } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
export default defineService<
  {
    reportCode: string;
    parameters: Record<string, unknown>;
    rowCount: number;
    includesProvisional: boolean;
    official: boolean;
    recipients?: string[];
  },
  {
    entry: {
      at: string;
      by: string;
      roles: string[];
      reportCode: string;
      parametersSha256: string;
      rowCount: number;
      includesProvisional: boolean;
      official: boolean;
      recipients: string[];
    };
  }
>(
  { code: "POE-REP-028", name: "Support report generation audit records", roles: "any" },
  (i, ctx) => ({
    entry: {
      at: ctx.now().toISOString(),
      by: ctx.actor.id,
      roles: ctx.actor.roles,
      reportCode: i.reportCode,
      parametersSha256: sha256Hex(canonicalJson(i.parameters)),
      rowCount: i.rowCount,
      includesProvisional: i.includesProvisional,
      official: i.official && !i.includesProvisional,
      recipients: i.recipients ?? [],
    },
  }),
);
