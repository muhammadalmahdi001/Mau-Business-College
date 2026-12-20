import { defineService, ensure } from "../../core/service";
const MASK = (s: string) => (s.length <= 4 ? "****" : "*".repeat(s.length - 4) + s.slice(-4));
export default defineService<
  {
    learnerId: string;
    checks: Array<{
      method:
        | "national_id_sighted"
        | "student_card_sighted"
        | "host_biometric"
        | "supervisor_attestation"
        | "known_to_assessor";
      documentNo?: string;
    }>;
    highStakes: boolean;
  },
  {
    record: {
      learnerId: string;
      methods: string[];
      maskedDocuments: string[];
      confirmedBy: string;
      at: string;
    };
    sufficient: boolean;
  }
>(
  {
    code: "POE-QUAL-008",
    name: "Support authorised identity confirmation",
    roles: ["internal_assessor", "rpl_assessor", "registrar", "centre_manager"],
  },
  ({ learnerId, checks, highStakes }, ctx) => {
    ensure(checks.length > 0, "at least one identity check is required");
    const photo = checks.some((c) =>
      ["national_id_sighted", "student_card_sighted", "host_biometric"].includes(c.method),
    );
    const sufficient = highStakes
      ? photo && checks.length >= 2
      : photo || checks.some((c) => c.method === "supervisor_attestation");
    for (const c of checks)
      if (["national_id_sighted", "student_card_sighted"].includes(c.method))
        ensure((c.documentNo ?? "").trim().length >= 4, `${c.method}: document number required`);
    return {
      record: {
        learnerId,
        methods: checks.map((c) => c.method),
        maskedDocuments: checks
          .filter((c) => c.documentNo)
          .map((c) => MASK(c.documentNo as string)),
        confirmedBy: ctx.actor.id,
        at: ctx.now().toISOString(),
      },
      sufficient,
    };
  },
);
