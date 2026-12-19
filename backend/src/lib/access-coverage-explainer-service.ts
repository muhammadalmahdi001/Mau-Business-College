// A32 ACL013 — "why can (or can't) this person do that?": names the grant, and whether it was inherited from a parent scope.
import { ancestryOf, listAllGrants } from "./access-scope-service.js";
import { explainCoverage } from "./access-ops-rules.js";
import { noInheritIds } from "./access-inheritance-service.js";
import { loadDenyRules } from "./access-deny-rule-service.js";
import { deniedBy } from "./access-ops-rules.js";
import type { Permission, ScopeType } from "./access-scope-rules.js";

export async function explain(
  userId: string,
  type: ScopeType,
  id: string,
  need: Permission,
  studentUserId?: string | null,
) {
  const ancestry = await ancestryOf(type, id, studentUserId);
  const denial = deniedBy(await loadDenyRules(userId), { type, id, ancestry }, need, new Date());
  if (denial)
    return {
      allowed: false,
      via: null,
      reason: "An explicit denial blocks this.",
      denialId: (denial as { id?: string }).id ?? null,
    };
  return {
    ...explainCoverage(
      await listAllGrants(userId),
      new Date(),
      { type, id, ancestry },
      need,
      await noInheritIds(userId),
    ),
    denialId: null,
  };
}
