import { defineService, needRt } from "../../core/service";
import { C2 } from "../../runtime/collections";
import { pull, type FieldMap } from "./sync-core";
import { findLink } from "../../runtime/integration";
/** Course and curriculum registry integration: pulls units of competency and their performance criteria from the host curriculum registry into `curriculum.units` / `curriculum.criteria` (what mapping, coverage and reports read). Units are matched by code so re-imports update rather than duplicate; a criterion whose unit has not been synced yet is skipped and reported, not stored orphaned. Complete code; verified only against a mock server. */
export const UNIT_MAP: FieldMap = {
  id: "id",
  code: "code",
  title: "title",
  programmeId: "programmeId",
  version: "version",
};
export const CRITERION_MAP: FieldMap = {
  id: "id",
  unitId: "unitId",
  text: "text",
  mandatory: "mandatory",
  practical: "practical",
  knowledge: "knowledge",
};
export default defineService<
  { what: "units" | "criteria" | "both"; unitMap?: FieldMap; criterionMap?: FieldMap },
  any
>(
  {
    code: "POE-INT-002",
    name: "Integrate with the course and curriculum registry",
    roles: ["system_admin", "institution_admin", "programme_coordinator", "registrar"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const resolveUnit = (ref: string): { id: string; code: string } | undefined => {
      const direct = rt.store.list<{ id: string; code: string }>(
        C2.units,
        (u) => u.id === ref || u.code === ref,
      )[0];
      if (direct) return direct.doc;
      const link = findLink(rt, "lms", "unit", ref);
      return link
        ? (rt.store.get<{ id: string; code: string }>(C2.units, link.localId) ?? undefined)
        : undefined;
    };
    const out: Record<string, unknown> = {};
    if (i.what !== "criteria")
      out.units = await pull(rt, {
        integration: "lms",
        entity: "unit",
        pathKey: "units",
        defaultPath: "curriculum/units",
        idPath: "id",
        versionPath: "version",
        map: i.unitMap ?? UNIT_MAP,
        required: ["code", "title"],
        naturalKey: (r) => String(r.code),
        findByNaturalKey: (k) =>
          rt.store.list<{ code: string }>(C2.units, (u) => u.code === k)[0]?.id ?? null,
        upsert: (r, local) => {
          const id = local ?? `U-${String(r.code)}`;
          rt.store.put(C2.units, id, {
            id,
            code: String(r.code),
            title: String(r.title),
            programmeId: r.programmeId ? String(r.programmeId) : undefined,
            version: r.version ? String(r.version) : undefined,
          });
          return { localId: id, changed: true };
        },
      });
    if (i.what !== "units")
      out.criteria = await pull(rt, {
        integration: "lms",
        entity: "criterion",
        pathKey: "criteria",
        defaultPath: "curriculum/criteria",
        idPath: "id",
        map: i.criterionMap ?? CRITERION_MAP,
        required: ["unitId", "text"],
        validate: (r) =>
          resolveUnit(String(r.unitId)) ? null : `unit ${r.unitId} has not been synced yet`,
        naturalKey: (r) => `${r.unitId}|${String(r.text).toLowerCase().trim()}`,
        findByNaturalKey: (k) => {
          const [u, t] = k.split("|");
          return (
            rt.store.list<{ unitId: string; text: string }>(
              C2.criteria,
              (c) => c.unitId === u && c.text.toLowerCase().trim() === t,
            )[0]?.id ?? null
          );
        },
        upsert: (r, local) => {
          const unit = resolveUnit(String(r.unitId))!;
          const id =
            local ?? `CR-${unit.id.replace(/^U-/, "")}-${rt.store.nextSeq("criterion.seq")}`;
          rt.store.put(C2.criteria, id, {
            id,
            unitId: unit.id,
            text: String(r.text),
            mandatory: r.mandatory === true || r.mandatory === "true",
            practical: r.practical === true || r.practical === "true",
            knowledge: r.knowledge === true || r.knowledge === "true",
          });
          return { localId: id, changed: true };
        },
      });
    return out;
  },
);
