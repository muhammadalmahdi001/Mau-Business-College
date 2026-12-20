import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";
export default defineService<
  {
    kind: "submission" | "export";
    portfolioId: string;
    contentSha256: string;
    recipient?: { name: string; organisation: string };
    method?: string;
    versionNo?: number;
  },
  {
    entry: {
      at: string;
      by: string;
      kind: string;
      portfolioId: string;
      contentSha256: string;
      recipient?: string;
      method?: string;
      versionNo?: number;
      eventId: string;
    };
  }
>(
  { code: "POE-AUD-010", name: "Record portfolio submissions and exports", roles: "any" },
  (i, ctx) => {
    const at = ctx.now().toISOString();
    return {
      entry: {
        at,
        by: ctx.actor.id,
        kind: i.kind,
        portfolioId: i.portfolioId,
        contentSha256: i.contentSha256,
        recipient: i.recipient ? `${i.recipient.name} (${i.recipient.organisation})` : undefined,
        method: i.method,
        versionNo: i.versionNo,
        eventId: sha256Hex(
          `${i.kind}|${i.portfolioId}|${i.contentSha256}|${at}|${ctx.actor.id}`,
        ).slice(0, 20),
      },
    };
  },
);
