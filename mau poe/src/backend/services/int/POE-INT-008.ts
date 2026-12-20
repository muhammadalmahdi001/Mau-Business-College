import { defineService, needRt } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PersonDoc, StaffDoc } from "../../runtime/domain";
import { pull, type FieldMap } from "./sync-core";
export interface Placement {
  id: string;
  learnerId: string;
  employer: string;
  supervisorId: string | null;
  supervisorName: string | null;
  supervisorEmail: string | null;
  startDate: string;
  endDate: string | null;
  status: "planned" | "active" | "completed" | "withdrawn";
  site?: string;
}
export const PLACEMENT_MAP: FieldMap = {
  id: "id",
  registrationNo: "student.registrationNumber",
  employer: "employer.name",
  supervisorId: "supervisor.id",
  supervisorName: "supervisor.name",
  supervisorEmail: "supervisor.email",
  startDate: "startDate",
  endDate: "endDate",
  status: "status",
  site: "site",
};
/** Industrial-attachment integration: pulls placements (learner, employer, workplace supervisor, dates) from the attachment system. Learner is found by registration number; a supervisor not yet known becomes an external-supervisor record (role attachment_supervisor, no portal login created); placements whose learner is unknown are skipped and reported, never stored orphaned. Dates are validated (end after start). Verified only against a mock server. */
export default defineService<{ map?: FieldMap }, any>(
  {
    code: "POE-INT-008",
    name: "Integrate with industrial attachment",
    roles: ["system_admin", "institution_admin", "programme_coordinator", "registrar"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const learner = (reg: string) =>
      rt.store.list<PersonDoc>(
        C.person,
        (p) => p.registrationNo?.toLowerCase() === reg.toLowerCase(),
      )[0];
    return pull(rt, {
      integration: "attachment",
      entity: "placement",
      pathKey: "placements",
      defaultPath: "placements",
      idPath: "id",
      versionPath: "updatedAt",
      map: i.map ?? PLACEMENT_MAP,
      required: ["registrationNo", "employer", "startDate", "status"],
      validate: (r) =>
        !learner(String(r.registrationNo))
          ? `learner ${r.registrationNo} is not in the directory`
          : r.endDate && String(r.endDate) < String(r.startDate)
            ? "end date is before start date"
            : !["planned", "active", "completed", "withdrawn"].includes(String(r.status))
              ? `unknown status '${r.status}'`
              : null,
      upsert: (r, local) => {
        const p = learner(String(r.registrationNo))!;
        const id =
          local ??
          `PL-${String(r.registrationNo).replace(/[^A-Za-z0-9]/g, "")}-${rt.store.nextSeq("placement.seq")}`;
        let supId: string | null = r.supervisorId ? `SUP-${String(r.supervisorId)}` : null;
        if (supId && !rt.store.get(C.staff, supId))
          rt.store.put(C.staff, supId, {
            id: supId,
            name: String(r.supervisorName ?? "Workplace supervisor"),
            roles: ["attachment_supervisor"],
            active: true,
            capacity: 0,
            email: r.supervisorEmail ? String(r.supervisorEmail) : undefined,
          } satisfies StaffDoc);
        rt.store.put("attachment.placements", id, {
          id,
          learnerId: p.id,
          employer: String(r.employer),
          supervisorId: supId,
          supervisorName: r.supervisorName ? String(r.supervisorName) : null,
          supervisorEmail: r.supervisorEmail ? String(r.supervisorEmail) : null,
          startDate: String(r.startDate).slice(0, 10),
          endDate: r.endDate ? String(r.endDate).slice(0, 10) : null,
          status: String(r.status),
          site: r.site ? String(r.site) : undefined,
        } as Placement);
        return { localId: id, changed: true };
      },
    });
  },
);
