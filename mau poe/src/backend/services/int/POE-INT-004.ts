import { defineService, needRt } from "../../core/service";
import { C2 } from "../../runtime/collections";
import { pull, type FieldMap } from "./sync-core";
/** Assessment-tool subsystem integration: pulls tool definitions (checklists, marking guides, question sets) from the assessment-tool service into the tool register as UNAPPROVED entries. They cannot be used for decisions until a coordinator or QA officer approves them through POE-ASMT-038, so an upstream change never silently changes how learners are assessed. A new upstream version of an approved tool arrives as a new, unapproved version. */
export const TOOL_MAP: FieldMap = {
  id: "id",
  name: "name",
  version: "version",
  method: "method",
  documentRef: "documentUrl",
};
export default defineService<{ map?: FieldMap }, any>(
  {
    code: "POE-INT-004",
    name: "Integrate with the assessment-tool subsystem",
    roles: ["system_admin", "institution_admin", "programme_coordinator", "qa_officer"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    return pull(rt, {
      integration: "assessment_tools",
      entity: "tool",
      pathKey: "tools",
      defaultPath: "tools",
      idPath: "id",
      versionPath: "version",
      map: i.map ?? TOOL_MAP,
      required: ["id", "name", "version", "method"],
      validate: (r) =>
        /^[A-Za-z0-9._-]{2,40}$/.test(String(r.id)) && /^[\w.-]{1,20}$/.test(String(r.version))
          ? null
          : "tool id or version has an unexpected format",
      upsert: (r) => {
        const k = `${r.id}@${r.version}`;
        const cur = rt.store.get<Record<string, unknown>>(C2.tools, k);
        rt.store.put(C2.tools, k, {
          ...(cur ?? {}),
          id: String(r.id),
          name: String(r.name),
          version: String(r.version),
          method: String(r.method),
          documentRef: r.documentRef ? String(r.documentRef) : undefined,
        });
        return { localId: k, changed: true };
      },
    });
  },
);
