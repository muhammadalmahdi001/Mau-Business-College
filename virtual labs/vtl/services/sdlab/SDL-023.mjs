import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-023",
  lab: "SDLAB",
  title: "API contract & status-code checker",
  summary:
    "Compares observed HTTP exchanges against a declared API contract: status semantics, required fields, types, error-body shape and undocumented behaviour.",
  fields: [
    f("contract", "json", [
      {
        method: "GET",
        path: "/students/:id",
        responses: {
          200: { required: ["id", "name"], types: { id: "number", name: "string" } },
          404: { required: ["error"] },
        },
      },
      {
        method: "POST",
        path: "/students",
        responses: {
          201: { required: ["id"], types: { id: "number" } },
          400: { required: ["error"] },
        },
      },
    ]),
    f("observed", "json", [
      { method: "GET", path: "/students/:id", status: 200, body: { id: "7", name: "Amina" } },
      { method: "POST", path: "/students", status: 200, body: { id: 8 } },
      { method: "GET", path: "/students/:id", status: 500, body: "oops" },
      { method: "DELETE", path: "/students/:id", status: 204 },
      { method: "POST", path: "/students", status: 400, body: { message: "bad" } },
    ]),
  ],
  run(i) {
    const V = [];
    i.observed.forEach((o, k) => {
      const e = i.contract.find((c) => c.method === o.method && c.path === o.path),
        add = (sev, msg) =>
          V.push({ exchange: k + 1, call: `${o.method} ${o.path} → ${o.status}`, sev, msg });
      if (!e) return add("error", "Endpoint/method not in the contract");
      const r = e.responses[o.status];
      if (!r) {
        if (o.status >= 500)
          add(
            "error",
            "5xx leaked to client: handle errors and return a documented 4xx/5xx JSON error",
          );
        else if (o.method === "POST" && o.status === 200 && e.responses[201])
          add("error", "Creation should return 201 Created, got 200");
        else add("error", `Status ${o.status} is not documented for this endpoint`);
        return;
      }
      const b = o.body;
      for (const fld of r.required || [])
        if (typeof b !== "object" || b === null || !(fld in b))
          add("error", `Response is missing required field "${fld}"`);
      for (const [fld, t] of Object.entries(r.types || {}))
        if (b && typeof b === "object" && fld in b && typeof b[fld] !== t)
          add("error", `Field "${fld}" should be ${t} but is ${typeof b[fld]}`);
    });
    const used = new Set(i.observed.map((o) => `${o.method} ${o.path} ${o.status}`));
    const untested = i.contract
      .flatMap((c) => Object.keys(c.responses).map((s) => `${c.method} ${c.path} ${s}`))
      .filter((x) => !used.has(x));
    return {
      compliant: !V.some((v) => v.sev === "error"),
      violations: V,
      untestedResponses: untested,
    };
  },
});
