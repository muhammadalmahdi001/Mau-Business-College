import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    exportLogId: string;
    confirmation?: { reference: string; confirmedBy: string; confirmedAt: string; channel: string };
  },
  { status: "not_submitted" | "submitted_confirmed"; reference?: string }
>(
  {
    code: "POE-CDACC-029",
    name: "Record actual submission references only when a submission is confirmed",
    roles: ["registrar", "programme_coordinator", "centre_manager"],
  },
  ({ confirmation: c }) => {
    if (!c) return { status: "not_submitted" };
    ensure(
      c.reference.trim().length >= 3 && c.confirmedBy.trim() && c.confirmedAt && c.channel.trim(),
      "reference, confirmer, date and channel are all required",
    );
    return { status: "submitted_confirmed", reference: c.reference.trim() };
  },
);
