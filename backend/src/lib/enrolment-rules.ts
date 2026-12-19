// Pure enrolment rules (no database imports).
/** A4 (ACL010): a completed or failed student can still revisit content; a withdrawn one no longer has access. */
export function enrollmentGrantsAccess(status: string | null | undefined): boolean {
  return (status ?? "").toLowerCase() !== "withdrawn";
}
