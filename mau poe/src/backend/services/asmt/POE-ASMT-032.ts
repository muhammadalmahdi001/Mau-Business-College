import { defineService } from "../../core/service";
export interface Slot {
  id: string;
  start: string;
  end: string;
  learnerIds: string[];
  assessorId: string;
  venueId: string;
  venueCapacity?: number;
}
export default defineService<
  { slots: Slot[] },
  {
    clashes: Array<{
      a: string;
      b: string;
      kind: "assessor" | "venue" | "learner";
      subject: string;
    }>;
    overCapacity: string[];
    valid: boolean;
  }
>(
  {
    code: "POE-ASMT-032",
    name: "Support assessment scheduling references",
    roles: ["programme_coordinator", "centre_manager", "trainer", "internal_assessor"],
  },
  ({ slots }) => {
    const clashes: Array<{
      a: string;
      b: string;
      kind: "assessor" | "venue" | "learner";
      subject: string;
    }> = [];
    const over: string[] = [];
    const ov = (x: Slot, y: Slot) => x.start < y.end && y.start < x.end;
    for (let i = 0; i < slots.length; i++) {
      const x = slots[i];
      if (x.venueCapacity !== undefined && x.learnerIds.length > x.venueCapacity) over.push(x.id);
      if (x.end <= x.start)
        clashes.push({ a: x.id, b: x.id, kind: "venue", subject: "end not after start" });
      for (let j = i + 1; j < slots.length; j++) {
        const y = slots[j];
        if (!ov(x, y)) continue;
        if (x.assessorId === y.assessorId)
          clashes.push({ a: x.id, b: y.id, kind: "assessor", subject: x.assessorId });
        if (x.venueId === y.venueId)
          clashes.push({ a: x.id, b: y.id, kind: "venue", subject: x.venueId });
        for (const l of x.learnerIds.filter((l) => y.learnerIds.includes(l)))
          clashes.push({ a: x.id, b: y.id, kind: "learner", subject: l });
      }
    }
    return { clashes, overCapacity: over, valid: !clashes.length && !over.length };
  },
);
