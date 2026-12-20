import { defineService, ensure, forbidden } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
export default defineService<
  {
    disposal: {
      recordClass: string;
      recordIds: string[];
      retentionEndedOn: string;
      approvedBy?: string;
      legalHoldIds: string[];
      method: "secure_delete" | "anonymise" | "transfer_to_archive";
    };
    asOf: string;
  },
  {
    entry: {
      at: string;
      by: string;
      recordClass: string;
      count: number;
      idsSha256: string;
      method: string;
      approvedBy: string;
      retentionEndedOn: string;
    };
  }
>(
  {
    code: "POE-AUD-016",
    name: "Support evidence-retention and disposal audit trails",
    roles: ["registrar", "institution_admin", "qa_officer"],
  },
  ({ disposal: d, asOf }, ctx) => {
    if (d.legalHoldIds.length)
      throw forbidden(`legal hold(s) in force: ${d.legalHoldIds.join(", ")}`);
    ensure(d.retentionEndedOn <= asOf.slice(0, 10), "retention period has not ended");
    ensure(
      !!d.approvedBy && d.approvedBy !== ctx.actor.id,
      "disposal must be approved by a different officer",
    );
    ensure(d.recordIds.length > 0, "no records listed");
    return {
      entry: {
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
        recordClass: d.recordClass,
        count: d.recordIds.length,
        idsSha256: sha256Hex(canonicalJson([...d.recordIds].sort())),
        method: d.method,
        approvedBy: d.approvedBy!,
        retentionEndedOn: d.retentionEndedOn,
      },
    };
  },
);
