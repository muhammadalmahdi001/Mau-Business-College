import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PersonDoc } from "../../runtime/domain";
import { pull, type FieldMap } from "./sync-core";
/** Student registry integration. Pulls learners from the host portal's registry into the local directory mirror (`poe.person`) using a configurable field mapping: nothing about the host's JSON shape is assumed. Existing local people are matched by registration number so they are linked, not duplicated. Runs from the scheduler (incrementally, cursor-based) or on demand. The code is complete and exercised only against a mock server here; it has not been run against the real LMS. */
export const DEFAULT_MAP: FieldMap = {
  id: "id",
  name: "fullName",
  email: "email",
  phone: "phone",
  registrationNo: "registrationNumber",
  programmeId: "programmeId",
};
export default defineService<{ map?: FieldMap; maxPages?: number }, any>(
  {
    code: "POE-INT-001",
    name: "Integrate with the existing LMS student registry",
    roles: ["system_admin", "institution_admin", "registrar"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const byReg = (k: string) =>
      rt.store.list<PersonDoc>(
        C.person,
        (p) => p.registrationNo?.toLowerCase() === k.toLowerCase(),
      )[0]?.id ?? null;
    return pull(rt, {
      integration: "lms",
      entity: "student",
      pathKey: "students",
      defaultPath: "students",
      idPath: i.map?.id ?? "id",
      versionPath: "updatedAt",
      map: i.map ?? DEFAULT_MAP,
      required: ["name", "registrationNo"],
      maxPages: i.maxPages,
      validate: (r) =>
        typeof r.registrationNo === "string" &&
        /^[A-Z0-9][A-Z0-9/._-]{3,29}$/i.test(r.registrationNo)
          ? null
          : "registration number has an unexpected format",
      naturalKey: (r) => String(r.registrationNo ?? ""),
      findByNaturalKey: byReg,
      upsert: (r, local) => {
        const id = local ?? `S-${String(r.registrationNo).replace(/[^A-Za-z0-9]/g, "")}`;
        const prev = rt.store.get<PersonDoc>(C.person, id);
        const doc: PersonDoc = {
          ...(prev ?? {}),
          id,
          name: String(r.name),
          email: r.email ? String(r.email) : prev?.email,
          phone: r.phone ? String(r.phone) : prev?.phone,
          kind: "student",
          registrationNo: String(r.registrationNo),
          programmeId: r.programmeId ? String(r.programmeId) : prev?.programmeId,
        };
        rt.store.put(C.person, id, doc);
        return { localId: id, changed: true };
      },
    });
  },
);
