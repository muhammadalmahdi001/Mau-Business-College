// A44 DEV025 — release notes generation: builds Markdown release notes from the feature-code register (by code list) plus the fixes recorded on a release, grouped by module, and stores the text on that release.
import { prisma } from "./prisma.js";
import { releaseNotes, parseCsv, semverOk } from "./a44-dev-rules.js";
import { readRel, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { fail, audit, j, mustBeDev, asArray, type Actor } from "./a44-kit.js";

export function catalogue(): Map<string, { code: string; module: string; feature: string }> | null {
  const t = readRel("docs/MEASUR_LMS_Moodle_Feature_Codes.csv");
  if (!t) return null;
  const m = new Map<string, { code: string; module: string; feature: string }>();
  for (const r of parseCsv(t).slice(1))
    if (r[0])
      m.set(r[0].replace(/^LMS-/, "").replace("-", ""), {
        code: r[0].replace(/^LMS-/, "").replace("-", ""),
        module: r[1],
        feature: r[2],
      });
  return m;
}
export async function generate(
  actor: Actor,
  input: { version: string; codes: string[]; fixes?: string[]; save?: boolean },
) {
  mustBeDev(actor);
  if (!semverOk(input.version)) fail(400, "Use a version like 1.4.0.");
  const cat = catalogue();
  if (!cat) return fail(503, NOT_DEPLOYED);
  const unknown: string[] = [];
  const items = input.codes
    .map((c) => c.toUpperCase().trim())
    .filter(Boolean)
    .flatMap((c) => {
      const x = cat.get(c);
      if (!x) {
        unknown.push(c);
        return [];
      }
      return [x];
    });
  if (!items.length) fail(400, "None of those codes are in the register.");
  const text = releaseNotes(input.version, items, input.fixes ?? [], new Date());
  if (input.save) {
    const rel = await prisma.a44Release.findFirst({
      where: { version: input.version },
      orderBy: { deployedAt: "desc" },
    });
    if (rel) {
      await prisma.a44Release.update({
        where: { id: rel.id },
        data: { notes: j([...asArray<string>(rel.notes), text]) },
      });
      await audit(actor.id, "dev.release_notes.save", "A44Release", rel.id, {
        features: items.length,
      });
    }
  }
  return { version: input.version, features: items.length, unknown, markdown: text };
}
export async function forRelease(actor: Actor, version: string) {
  mustBeDev(actor);
  const r = await prisma.a44Release.findFirst({
    where: { version },
    orderBy: { deployedAt: "desc" },
  });
  if (!r) return fail(404, "Release not found.");
  return { version, notes: asArray<string>(r.notes) };
}
