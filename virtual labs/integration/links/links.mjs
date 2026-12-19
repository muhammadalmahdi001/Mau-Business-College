// @ts-check
// INT-154 (PRD-UXA-06): contextual lab switching. A unit, a VTL service or a VBL page becomes a plain deep link; no state is shared
// between the labs. VTL opens a service when the URL hash is its service id (vtl/web/app.js); VBL routes on "#/path" (static/app/app.js).
// Only relative targets inside /app and /vtl/ are ever produced, so this can never be used as an open redirect.
import { HttpError } from "../sso/sso.mjs";
import { list } from "../data-exchange/exchange.mjs";
export const VTL_SERVICE = /^[A-Z]{2,6}-\d{3}$/,
  VBL_PAGE = /^[a-z][a-z0-9-]{0,40}(\/[A-Za-z0-9_-]{1,64}){0,2}$/;
/** @param {{lab?: string, service?: string, page?: string, id?: string}} [q] */
export function resolveLink({ lab, service, page, id } = {}) {
  if (lab === "vtl") {
    if (service === undefined || service === "") return { lab, path: "/vtl/" };
    if (!VTL_SERVICE.test(String(service)))
      throw new HttpError(400, "service must look like EVL-004");
    return { lab, path: `/vtl/#${service}` };
  }
  if (lab === "vbl") {
    if (!page) return { lab, path: "/app" };
    const pg = String(page);
    if (!VBL_PAGE.test(pg) || pg.includes(".."))
      throw new HttpError(400, "page is not a valid Business Lab page");
    if (id !== undefined && id !== "") {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(id))) throw new HttpError(400, "id is not valid");
      return { lab, path: `/app#/${pg}/${id}` };
    }
    return { lab, path: `/app#/${pg}` };
  }
  throw new HttpError(400, "lab must be vbl or vtl");
}
/** Where a unit's practical work lives: lab_features are VTL service ids (EVL-004) or Business Lab pages written "vbl.assessments". */
export function unitLinks(store, p, unitCode) {
  const u = list(store, p, "reference", { limit: 500 })
    .map((r) => r.data)
    .find((d) => d.code === unitCode && Array.isArray(d.labs));
  if (!u) throw new HttpError(404, `unit ${unitCode} is not in the loaded unit list`);
  const links = [];
  for (const lab of u.labs) {
    const feats = (u.lab_features || []).filter((f) =>
      lab === "vtl" ? VTL_SERVICE.test(f) : f.startsWith("vbl."),
    );
    if (!feats.length)
      links.push({
        lab,
        ...resolveLink({ lab }),
        title: lab === "vtl" ? "Virtual Technology Lab" : "Virtual Business Lab",
      });
    for (const f of feats)
      links.push({
        lab,
        ...(lab === "vtl"
          ? resolveLink({ lab, service: f })
          : resolveLink({ lab, page: f.slice(4) })),
        title: f,
      });
  }
  return {
    unit: { code: u.code, title: u.title ?? null, programme_code: u.programme_code ?? null },
    links,
  };
}
