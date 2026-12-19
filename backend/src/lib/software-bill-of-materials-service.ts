// A44 DEV018 — software bill of materials: a CycloneDX 1.5 JSON file listing every package with its purl, scope, licence and hash; the file is checked for duplicates and gaps before it is handed out.
import { cycloneDx, sbomProblems } from "./a44-dev-rules.js";
import { NOT_DEPLOYED } from "./a44-dev-fs.js";
import { load } from "./dependency-inventory-service.js";
import { fail, audit, mustBeDev, type Actor } from "./a44-kit.js";

export async function generate(actor: Actor, opts: { includeDev?: boolean } = {}) {
  mustBeDev(actor);
  const l = load();
  if (!l) return fail(503, NOT_DEPLOYED);
  const pk = opts.includeDev ? l.packages : l.packages.filter((p) => !p.dev);
  const bom = cycloneDx(pk, { name: l.name, version: l.version, at: new Date() });
  const problems = sbomProblems(bom);
  await audit(actor.id, "dev.sbom.generate", "Sbom", bom.serialNumber, {
    components: bom.components.length,
  });
  return { bom, problems, components: bom.components.length };
}
export async function verify(actor: Actor, bom: unknown) {
  mustBeDev(actor);
  const b = bom as ReturnType<typeof cycloneDx>;
  if (!b || b.bomFormat !== "CycloneDX" || !Array.isArray(b.components))
    return { valid: false, problems: ["Not a CycloneDX document."] };
  const problems = sbomProblems(b);
  return { valid: problems.length === 0, problems, components: b.components.length };
}
