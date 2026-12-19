// A29 (INTG029) — pure checks on a SCORM 1.2 attempt save. The package's own JavaScript talks to the API shim, so every
// value is untrusted: a package with a bug (or a student with dev tools) must not store a score of 900/100.
export type AttemptInput = {
  scoreRaw?: number | null;
  scoreMin?: number | null;
  scoreMax?: number | null;
  lessonStatus?: string;
};
export type PriorAttempt = { scoreMin: number | null; scoreMax: number | null } | null;

export function scoreProblem(d: AttemptInput, prior: PriorAttempt): string | null {
  const min = d.scoreMin !== undefined ? d.scoreMin : (prior?.scoreMin ?? 0);
  const max = d.scoreMax !== undefined ? d.scoreMax : (prior?.scoreMax ?? 100);
  for (const [n, v] of [
    ["scoreRaw", d.scoreRaw],
    ["scoreMin", d.scoreMin],
    ["scoreMax", d.scoreMax],
  ] as const) {
    if (v !== undefined && v !== null && !Number.isFinite(v)) return `${n} must be a number.`;
  }
  if (min !== null && max !== null && min > max)
    return "The package reported a minimum score above its maximum.";
  if (d.scoreRaw !== undefined && d.scoreRaw !== null) {
    if (min !== null && d.scoreRaw < min)
      return `The score ${d.scoreRaw} is below the package minimum ${min}.`;
    if (max !== null && d.scoreRaw > max)
      return `The score ${d.scoreRaw} is above the package maximum ${max}.`;
  }
  return null;
}

/** Who may open or save an attempt: an enrolled student of the package's course, never a stranger (and never an unknown package id). */
export function attemptAccessProblem(f: {
  packageExists: boolean;
  enrolled: boolean;
}): { status: number; message: string } | null {
  if (!f.packageExists) return { status: 404, message: "Package not found." };
  if (!f.enrolled)
    return { status: 403, message: "You are not enrolled in the course this package belongs to." };
  return null;
}
