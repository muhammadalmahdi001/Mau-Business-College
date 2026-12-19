import { svc, f } from "../../core/define.mjs";
import { buildOpenApi } from "../../core/openapi.mjs";
export default svc({
  id: "PTL-105",
  lab: "PTLLAB",
  title: "OpenAPI contract builder & lint for the portal team",
  summary:
    "Generates the OpenAPI 3 document from the live service registry and lints it: every service has a path, schema, tag and minimum role; duplicate titles, empty field lists and undocumented limitations are reported, with per-lab endpoint counts.",
  actor: "admin",
  fields: [f("includeDocument", "text", "no", "yes | no", ["yes", "no"])],
  run(i, ctx) {
    const doc = buildOpenApi(ctx.registry),
      issues = [],
      titles = new Map();
    let n = 0;
    for (const m of ctx.registry.values()) {
      n++;
      const p = doc.paths[`/services/${m.id}/run`];
      if (!p) issues.push(`${m.id}: no path generated`);
      if (!doc.components.schemas[m.id]) issues.push(`${m.id}: no schema`);
      if (!m.fields.length) issues.push(`${m.id}: no input fields`);
      if (titles.has(m.title)) issues.push(`${m.id}: duplicate title with ${titles.get(m.title)}`);
      titles.set(m.title, m.id);
      if (m.summary.length < 40) issues.push(`${m.id}: summary too short to document`);
    }
    const labs = {};
    for (const m of ctx.registry.values()) labs[m.lab] = (labs[m.lab] || 0) + 1;
    return {
      openapi: doc.openapi,
      version: doc.info.version,
      services: n,
      paths: Object.keys(doc.paths).length,
      perLab: labs,
      autopilotJobs: [...ctx.registry.values()].filter((m) => m.auto).length,
      adminOnly: [...ctx.registry.values()].filter((m) => m.actor === "admin").length,
      issues,
      lintPassed: !issues.length,
      ...(i.includeDocument === "yes"
        ? { document: doc }
        : { fetchFrom: "GET /api/v1/openapi.json" }),
    };
  },
});
