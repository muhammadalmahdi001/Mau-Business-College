import { defineService, conflict } from "../../core/service";
const FLOW: Record<string, string[]> = {
  registered: ["scheduled", "withdrawn"],
  scheduled: ["tested", "absent", "withdrawn"],
  tested: ["result_pending_review"],
  absent: ["scheduled"],
  result_pending_review: ["result_verified", "tested"],
  result_verified: ["result_reconciled"],
  result_reconciled: ["certificate_ref_recorded"],
  certificate_ref_recorded: [],
  withdrawn: [],
};
export default defineService<
  { status: string; to: string; certificateRef?: string },
  { status: string }
>(
  {
    code: "POE-NITA-030",
    name: "Support candidate result-status tracking",
    roles: ["registrar", "centre_manager", "programme_coordinator"],
    covers: ["POE-NITA-031"],
  },
  ({ status, to, certificateRef }) => {
    if (!(FLOW[status] ?? []).includes(to)) throw conflict(`status cannot move ${status} -> ${to}`);
    if (to === "certificate_ref_recorded" && !certificateRef?.trim())
      throw conflict(
        "a certificate reference can only be recorded when one has been officially issued and supplied",
      );
    return { status: to };
  },
);
