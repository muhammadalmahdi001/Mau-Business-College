import { defineService } from "../../core/service";
export default defineService<
  {
    drawings: Array<{
      number: string;
      revision: string;
      approved: boolean;
      sheet?: string;
      issuedOn: string;
    }>;
    taskReferences: Array<{ taskId: string; drawingNumber: string; revision: string }>;
  },
  {
    latest: Record<string, string>;
    stale: Array<{ taskId: string; uses: string; latest: string }>;
    unapproved: string[];
    unknown: string[];
  }
>(
  {
    code: "POE-NITA-018",
    name: "Support technical drawings and specifications where applicable",
    roles: ["internal_assessor", "trainer", "qa_officer"],
  },
  ({ drawings, taskReferences }) => {
    const latest: Record<string, { rev: string; on: string }> = {};
    for (const d of drawings.filter((x) => x.approved)) {
      const c = latest[d.number];
      if (!c || d.issuedOn > c.on) latest[d.number] = { rev: d.revision, on: d.issuedOn };
    }
    const stale: Array<{ taskId: string; uses: string; latest: string }> = [];
    const un = new Set<string>();
    const unk: string[] = [];
    for (const t of taskReferences) {
      const d = drawings.find((x) => x.number === t.drawingNumber && x.revision === t.revision);
      if (!d) {
        unk.push(t.taskId);
        continue;
      }
      if (!d.approved) un.add(t.taskId);
      const l = latest[t.drawingNumber];
      if (l && l.rev !== t.revision)
        stale.push({ taskId: t.taskId, uses: t.revision, latest: l.rev });
    }
    return {
      latest: Object.fromEntries(Object.entries(latest).map(([k, v]) => [k, v.rev])),
      stale,
      unapproved: [...un],
      unknown: unk,
    };
  },
);
