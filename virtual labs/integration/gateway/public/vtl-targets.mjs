export const VTL_AREA_CODES = Object.freeze([
  "AILAB", "ATTLAB", "AUTLAB", "BNKLAB", "CYBLAB", "EVLAB", "FSSLAB", "GDLAB", "ICTL",
  "INSLAB", "IPLAB", "OFFLAB", "PADLAB", "PTLLAB", "RMLAB", "SDLAB", "SIMCORE", "STATLAB",
]);
const VTL_AREAS = new Set(VTL_AREA_CODES);

const FIXED_TARGETS = Object.freeze({
  library: "/vtl/learner/#/labs",
  "ai-console": "/vtl/ailab/ui/",
  "network-console": "/vtl/netlab/ui/",
  "network-projects": "/vtl/netlab/ui/#/projects",
  "trainer-learners": "/vtl/netlab/ui/#/trainer/learners",
  terminal: "/vtl/learner/#/terminal",
  "lab-terminal": "/vtl/learner/#/terminal/labs",
});

export function resolveVtlTarget(target) {
  if (typeof target !== "string") return null;
  if (Object.hasOwn(FIXED_TARGETS, target)) return FIXED_TARGETS[target];
  if (target.startsWith("lab:") && VTL_AREAS.has(target.slice(4))) {
    return `/vtl/learner/#/labs/${target.slice(4)}`;
  }
  return null;
}
