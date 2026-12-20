import { defineService, ensure } from "../../core/service";
/** Stable human-checkable evidence id: EV-<portfolio tail>-<seq 5 digits>-<check>. Sequence supplied by the transactional counter in the DB. */
export default defineService<{ portfolioId: string; sequence: number }, { id: string }>(
  { code: "POE-EVID-045", name: "Generate a unique evidence identifier", roles: "any" },
  ({ portfolioId, sequence }) => {
    ensure(Number.isInteger(sequence) && sequence > 0 && sequence < 1e5, "sequence out of range");
    const tail = portfolioId
      .replace(/[^0-9A-Z]/gi, "")
      .slice(-6)
      .toUpperCase()
      .padStart(6, "0");
    const s = String(sequence).padStart(5, "0");
    const chk = ([...(tail + s)].reduce((a, c, i) => a + c.charCodeAt(0) * (i + 3), 0) % 36)
      .toString(36)
      .toUpperCase();
    return { id: `EV-${tail}-${s}-${chk}` };
  },
);
