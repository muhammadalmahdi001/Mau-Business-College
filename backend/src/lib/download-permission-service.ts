// A36 LIB034 — download permissions. Each resource carries a policy: allowed, view_only (only library staff get the file link; readers use the in-browser viewer) or staff_only. The policy is enforced where resources are delivered to readers (applyLibraryPolicies, called by redactForUser) and by an explicit check for direct file requests.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { downloadPolicyProblem, mayDownload } from "./a36-lib-rules.js";
import {
  metaOfResource,
  resourceOf,
  staffOnly,
  touchMeta,
  type Actor,
} from "./library-policy-core.js";
export async function setDownloadPolicy(actor: Actor, resourceId: string, policy: string) {
  staffOnly(actor);
  await resourceOf(resourceId);
  const bad = downloadPolicyProblem(policy);
  if (bad) return fail(400, bad);
  const m = await metaOfResource(resourceId);
  const r = await prisma.libraryResourceMeta.update({
    where: { id: m.id },
    data: { downloadPolicy: policy, ...touchMeta() },
  });
  await audit(actor.id, "LIBRARY_DOWNLOAD_POLICY_SET", "LibraryResource", resourceId, { policy });
  return { resourceId, policy: r.downloadPolicy };
}
export async function checkDownload(actor: Actor, resourceId: string) {
  const m = await metaOfResource(resourceId);
  const ok = mayDownload(m.downloadPolicy, actor.role);
  await prisma.libraryUsageEvent
    .create({ data: { resourceId, userId: actor.id, action: ok ? "checkout" : "view" } })
    .catch(() => undefined);
  return {
    allowed: ok,
    policy: m.downloadPolicy,
    message: ok
      ? null
      : m.downloadPolicy === "staff_only"
        ? "This resource can only be downloaded by library staff."
        : "This resource can be read online but not downloaded.",
  };
}
export async function policySummary(actor: Actor) {
  staffOnly(actor);
  const g = await prisma.libraryResourceMeta.groupBy({
    by: ["downloadPolicy"],
    _count: { _all: true },
  });
  return g.map((x) => ({ policy: x.downloadPolicy, resources: x._count._all }));
}
