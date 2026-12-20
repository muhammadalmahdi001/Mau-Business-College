/** `a.b.*` matches a.b and a.b.x.y; `*` matches everything; otherwise exact. Shared by the event bus and rule evaluation (POE-AUTO-001). */
export function topicMatches(pattern: string, type: string): boolean {
  if (pattern === "*" || pattern === type) return true;
  if (pattern.endsWith(".*")) {
    const p = pattern.slice(0, -2);
    return type === p || type.startsWith(p + ".");
  }
  return false;
}
