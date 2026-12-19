// @ts-check
// INT-192 (PRD-PRT-10): ONE table that reconciles the main portal's role names with VBL roles, the neutral contract roles and VTL roles.
// Everything else (the /roles endpoint, the OIDC adapter, the portal simulator, the tests) derives from this table, so when the real
// portal's role names are known the change is one row, or MAU_PORTAL_ROLE_MAP={"portal_role":"vbl_role"} with no code change.
// Default-deny: a portal role that is not in the table maps to nothing and is refused.
export const ROLE_ROWS = [
  { vbl: 'student',           portal: ['student', 'learner'],            canonical: 'student',        subject: 'student' },
  { vbl: 'trainer',           portal: ['lecturer', 'trainer'],           canonical: 'lecturer',       subject: 'staff' },
  { vbl: 'assessor',          portal: ['assessor'],                      canonical: 'assessor',       subject: 'staff' },
  { vbl: 'institution_admin', portal: ['academic_admin', 'ict_admin'],   canonical: 'academic_admin', subject: 'staff' },
  { vbl: 'platform_admin',    portal: ['root_admin'],                    canonical: 'root_admin',     subject: 'staff' },
  { vbl: 'qa',                portal: [],                                canonical: null,             subject: 'staff' },
  { vbl: 'employer_supervisor', portal: [],                              canonical: null,             subject: 'staff' },
];
export const VBL_ROLE_SET = new Set(ROLE_ROWS.map((r) => r.vbl));

/** Builds the lookup maps; `overrides` ({portal_role: vbl_role}) adds or replaces portal names. Throws on an unknown VBL role. */
export function buildRoleMaps(overrides = {}) {
  const portalToVbl = {}, vblToPortal = {}, subject = {};
  for (const r of ROLE_ROWS) { for (const p of r.portal) { portalToVbl[p] = r.vbl; subject[p] = r.subject; } if (r.canonical) vblToPortal[r.vbl] = r.canonical; }
  for (const [p, v] of Object.entries(overrides)) {
    if (!/^[a-z][a-z0-9_]{0,47}$/.test(p)) throw new Error(`invalid portal role name "${p}"`);
    if (!VBL_ROLE_SET.has(v)) throw new Error(`override for "${p}" names an unknown VBL role "${v}"`);
    portalToVbl[p] = v; subject[p] = ROLE_ROWS.find((r) => r.vbl === v).subject; if (!vblToPortal[v]) vblToPortal[v] = p;
  }
  return { portalToVbl, vblToPortal, subject };
}
/** portal role name -> { vbl, subject } or null (default-deny). Case-insensitive. */
export function resolvePortalRole(name, overrides = {}) { const m = buildRoleMaps(overrides), k = String(name || '').toLowerCase(); return Object.hasOwn(m.portalToVbl, k) ? { vbl: m.portalToVbl[k], subject: m.subject[k] } : null; }
