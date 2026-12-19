import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User";
export default svc({
  id: "PTL-201",
  lab: "PTLLAB",
  title:
    "SCIM 2.0 user provisioning: payload validation (RFC 7643/7644) and mapping to the VTL directory",
  summary:
    "Validates SCIM User resources sent by the portal or identity provider (required schema URN, userName, emails with a single primary, active flag, name and group structure), returns errors in the SCIM error format, maps valid users to VTL directory records with the role derived from group membership and reports operations (create, update, deactivate) given the current directory.",
  actor: "admin",
  fields: [
    f("resources", "json", [
      {
        schemas: [SCHEMA],
        externalId: "P-1001",
        userName: "amina.k",
        name: { givenName: "Amina", familyName: "Kamau" },
        emails: [{ value: "amina@college.example", primary: true }],
        active: true,
        groups: [{ display: "Students-ICT-1" }],
      },
      {
        schemas: [SCHEMA],
        externalId: "P-1002",
        userName: "otieno.t",
        name: { formatted: "Tom Otieno" },
        emails: [{ value: "otieno@college.example", primary: true }],
        active: true,
        groups: [{ display: "Trainers" }],
      },
      {
        schemas: [SCHEMA],
        userName: "bad user!",
        emails: [
          { value: "nope" },
          { value: "x@y.zz", primary: true },
          { value: "z@y.zz", primary: true },
        ],
        active: "yes",
      },
    ]),
    f(
      "groupRoles",
      "json",
      { Trainers: "trainer", Admins: "admin" },
      'group name to VTL role; "Students-*" prefix = student',
    ),
    f("directory", "json", { "amina.k": { active: false, role: "student" } }),
  ],
  run(i) {
    need(
      Array.isArray(i.resources) && i.resources.length >= 1 && i.resources.length <= 500,
      "1-500 SCIM resources",
    );
    const out = i.resources.map((r, n) => {
      const errs = [];
      if (!Array.isArray(r.schemas) || !r.schemas.includes(SCHEMA))
        errs.push({ scimType: "invalidSyntax", detail: `schemas must include ${SCHEMA}` });
      if (!r.userName || !/^[A-Za-z0-9._@-]{3,64}$/.test(r.userName))
        errs.push({
          scimType: "invalidValue",
          detail: "userName required, 3-64 chars of letters, digits . _ @ -",
        });
      if (r.active !== undefined && typeof r.active !== "boolean")
        errs.push({ scimType: "invalidValue", detail: "active must be a boolean, not a string" });
      const em = r.emails || [];
      if (em.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.value || "")))
        errs.push({ scimType: "invalidValue", detail: "emails[].value must be a valid address" });
      if (em.filter((e) => e.primary).length > 1)
        errs.push({ scimType: "invalidValue", detail: "only one email may be primary" });
      if (!r.name || !(r.name.formatted || r.name.givenName))
        errs.push({
          scimType: "invalidValue",
          detail: "name.formatted or name.givenName required",
        });
      if (errs.length)
        return {
          index: n,
          userName: r.userName ?? null,
          valid: false,
          error: {
            schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
            status: "400",
            scimType: errs[0].scimType,
            detail: errs.map((e) => e.detail).join("; "),
          },
        };
      const groups = (r.groups || []).map((g) => g.display),
        role =
          groups
            .map((g) => i.groupRoles[g] || (/^Students-/.test(g) ? "student" : null))
            .find(Boolean) || "student",
        cohort = groups.find((g) => /^Students-/.test(g))?.slice(9) || null,
        primary = em.find((e) => e.primary) || em[0],
        cur = i.directory[r.userName],
        op = !cur
          ? "CREATE"
          : r.active === false && cur.active !== false
            ? "DEACTIVATE"
            : (cur.active === false && r.active !== false) || cur.role !== role
              ? "UPDATE"
              : "NO-OP";
      return {
        index: n,
        userName: r.userName,
        valid: true,
        operation: op,
        vtlRecord: {
          id: r.userName,
          name: r.name.formatted || `${r.name.givenName} ${r.name.familyName || ""}`.trim(),
          email: primary?.value || null,
          role,
          cohort,
          active: r.active !== false,
          externalId: r.externalId || null,
        },
      };
    });
    return {
      received: out.length,
      valid: out.filter((x) => x.valid).length,
      invalid: out.filter((x) => !x.valid).length,
      operations: Object.fromEntries(
        ["CREATE", "UPDATE", "DEACTIVATE", "NO-OP"].map((o) => [
          o,
          out.filter((x) => x.operation === o).length,
        ]),
      ),
      results: out,
      note: "SCIM deprovisioning sets active=false rather than deleting, so learner records and assessment evidence are retained. Role is derived only from group names the institution maps explicitly: unknown groups never grant privilege.",
    };
  },
});
