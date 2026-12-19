// A21 (TST031, INTG045/046) — how an inbound event is treated given what the ledger already holds for its eventId. Pure.
//   none        -> "new":       first delivery, record it and process it
//   RECEIVED    -> "duplicate": already applied, acknowledge without applying again (status DUPLICATE_IGNORED in reports)
//   anything else (PROCESSING, FAILED, ...) -> "retry": the earlier attempt did not finish, so apply it again.
// Treating FAILED as a duplicate would acknowledge a retry the portal never applied: silent, permanent loss.
export type InboundDecision = "new" | "duplicate" | "retry";
export function classifyInbound(existing: { status: string } | null | undefined): InboundDecision {
  if (!existing) return "new";
  return existing.status === "RECEIVED" ? "duplicate" : "retry";
}
