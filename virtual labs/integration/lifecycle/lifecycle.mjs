// PRD-PRT-07 / INT-134: account-lifecycle sync. When the PORTAL publishes identity.provisioned / student.provisioned / trainer.provisioned
// the gateway's identity map is updated in the same transaction as the event, and a suspension or closure ends every session the
// gateway knows about for that person, in both labs, immediately:
//   * the gateway re-reads the identity row on every authenticated call, so /me, /practice/environments, /data/* answer 403 at once;
//   * every VBL and VTL token the gateway issued (or has seen) for the person is added to the revocation list, which the proxy checks
//     on every /api/v1/vtl, /vtl, /api/v1/vbl and VBL request that carries a bearer token.
// Role is NOT changed from here (VBL stays the role authority), and the immutable identity columns stay immutable.
import { HttpError } from "../sso/sso.mjs";

export const LIFECYCLE_TYPES = new Set([
  "identity.provisioned",
  "student.provisioned",
  "trainer.provisioned",
]);

export function applyLifecycle(store, audit, sso, env) {
  if (env.source !== "portal" || !LIFECYCLE_TYPES.has(env.type)) return null;
  const d = env.data,
    before = store.get("SELECT * FROM identities WHERE unified_id=?", d.unified_id);
  if (!before) return null; // checkRules already refuses unknown identities; nothing to apply
  const portalId = d.portal_user_id ?? d.portal_student_id ?? d.portal_staff_id ?? null,
    now = new Date().toISOString();
  try {
    store.run(
      "UPDATE identities SET portal_user_id=COALESCE(?,portal_user_id), registration_number=COALESCE(?,registration_number), cohort_id=COALESCE(?,cohort_id), programme_id=COALESCE(?,programme_id), account_status=COALESCE(?,account_status), updated_at=? WHERE unified_id=?",
      portalId,
      d.registration_number ?? null,
      d.cohort_id ?? null,
      d.programme_id ?? null,
      d.account_status ?? null,
      now,
      d.unified_id,
    );
  } catch (e) {
    throw new HttpError(
      409,
      `identity conflict while applying portal lifecycle event: ${e.message}`,
    );
  }
  const after = store.get("SELECT * FROM identities WHERE unified_id=?", d.unified_id);
  let revoked = 0;
  if (after.account_status !== "active") revoked = sso.revokeAllFor(d.unified_id);
  audit.record("portal", "identity.lifecycle_applied", d.unified_id, {
    type: env.type,
    from: before.account_status,
    to: after.account_status,
    sessions_revoked: revoked,
  });
  return { from: before.account_status, to: after.account_status, sessions_revoked: revoked };
}
