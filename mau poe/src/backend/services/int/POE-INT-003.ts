import { defineService, needRt } from "../../core/service";
import { C2 } from "../../runtime/collections";
import { pull, type FieldMap } from "./sync-core";
/** Competency registry integration: pulls competency standards (code, title, level, version, status) and, where the registry links them to curriculum criteria, records the link on the criterion as `competencyCode` so reports and awarding-body exports can name the competency. Withdrawn standards are kept (history) but flagged. Complete code; verified only against a mock server. */
export const COMPETENCY_MAP: FieldMap = {
  id: "id",
  code: "code",
  title: "title",
  level: "level",
  version: "version",
  status: "status",
  criterionIds: "criterionIds",
};
export default defineService<{ map?: FieldMap }, any>(
  {
    code: "POE-INT-003",
    name: "Integrate with the competency registry",
    roles: ["system_admin", "institution_admin", "programme_coordinator", "qa_officer"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    let linked = 0;
    const res = await pull(rt, {
      integration: "lms",
      entity: "competency",
      pathKey: "competencies",
      defaultPath: "competencies",
      idPath: "id",
      versionPath: "version",
      map: i.map ?? COMPETENCY_MAP,
      required: ["code", "title"],
      naturalKey: (r) => String(r.code),
      findByNaturalKey: (k) =>
        rt.store.list<{ code: string }>("curriculum.competencies", (c) => c.code === k)[0]?.id ??
        null,
      upsert: (r, local) => {
        const id = local ?? `CP-${String(r.code).replace(/[^A-Za-z0-9]/g, "")}`;
        rt.store.put("curriculum.competencies", id, {
          id,
          code: String(r.code),
          title: String(r.title),
          level: r.level ? String(r.level) : undefined,
          version: r.version ? String(r.version) : undefined,
          withdrawn: String(r.status ?? "").toLowerCase() === "withdrawn",
        });
        for (const cid of Array.isArray(r.criterionIds)
          ? (r.criterionIds as unknown[]).map(String)
          : []) {
          const c = rt.store.get<Record<string, unknown>>(C2.criteria, cid);
          if (c) {
            rt.store.put(C2.criteria, cid, { ...c, competencyCode: String(r.code) });
            linked++;
          }
        }
        return { localId: id, changed: true };
      },
    });
    return { ...res, criteriaLinked: linked };
  },
);
