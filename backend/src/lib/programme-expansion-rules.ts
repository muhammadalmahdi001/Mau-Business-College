// A31 EXTN018 — programme expansion by cloning a template: pure rules.
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function checkClone(
  input: { name: string; slug: string; durationSemesters?: number | null },
  slugTaken: boolean,
): string | null {
  if ((input.name ?? "").trim().length < 3 || input.name.trim().length > 120)
    return "Give the new programme a name of 3 to 120 characters.";
  if (!SLUG_RE.test(input.slug ?? "") || input.slug.length > 60)
    return "The short name may use lower-case letters, numbers and single hyphens only.";
  if (slugTaken) return "A programme with that short name already exists.";
  if (
    input.durationSemesters != null &&
    (!Number.isInteger(input.durationSemesters) ||
      input.durationSemesters < 1 ||
      input.durationSemesters > 12)
  )
    return "Duration must be 1 to 12 semesters.";
  return null;
}
/** Units get a fresh code prefix so they never collide with the template's; prerequisites are remapped inside the clone. */
export function newUnitCode(oldCode: string, prefix: string): string {
  return `${prefix
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6)}-${oldCode}`.slice(0, 20);
}
export function remapPrerequisites(oldPrereqs: string[], idMap: Map<string, string>): string[] {
  return oldPrereqs.map((id) => idMap.get(id)).filter((x): x is string => !!x);
}
