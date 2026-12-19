// B6-020: recomputes the hashes of a derivative, its link to the previous one and (while it still exists) its source, and says exactly what no longer matches.
import { svc, get, kv, F, sha } from '../../../lib/b6.js';
export default svc({
  id: 'provenance-verifier',
  code: 'B6-020',
  group: 'storage6',
  order: 619,
  who: ['trainer', 'admin', 'auditor'],
  name: 'Provenance verifier: derivative hash, chain link and source check',
  closes: { 'LC-268': ['B', 'Provenance of edited derivatives can be verified independently'] },
  summary:
    'Recomputes the derived hash from the stored cues, rules and previous hash; checks that the previous link exists and matches; compares the stored source hash with the transcript as it is now (a disposed source is reported as such, not as a failure).',
  actions: [
    get('Verify derivative', '/api/v1/b6/derivatives/:id/verify', kv(), {
      fields: [F.text('id', 'Derivative id', { optional: false })],
    }),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b6/derivatives/:id/verify',
      { need: 'any', roles: ['trainer', 'admin', 'auditor'] },
      r => {
        const D = ctx.db.t('b6_derivatives');
        const d = D.get(r.params.id);
        if (!d) throw new ctx.HttpError(404, 'derivative_not_found');
        if (r.user.role === 'trainer' && !ctx.kit.isStaffRel(ctx.kit.relationOf(r.user, d.sessionId)))
          throw new ctx.HttpError(403, 'staff_only');
        const f = [];
        if (sha(JSON.stringify({ s: d.sourceHash, c: d.cues, p: d.prevHash, r: d.rules })) !== d.derivedHash)
          f.push('derived_hash_does_not_match_stored_cues');
        if (d.prevHash) {
          const p = D.find(x => x.sourceId === d.sourceId && x.derivedHash === d.prevHash);
          if (!p) f.push('previous_derivative_missing');
        }
        const src = ctx.db.t('captions').get(d.sourceId);
        let source = 'present';
        if (!src || src.disposed) source = 'disposed';
        else if (ctx.b6deriv.cuesHash(src.cues) !== d.sourceHash) {
          source = 'changed';
          f.push('source_transcript_changed_since_derivative');
        }
        const led = ctx.audit
          .read()
          .some(e => e.type === 'b6.derivative.created' && e.payload?.derivedHash === d.derivedHash);
        if (!led) f.push('creation_not_found_in_ledger');
        return { ok: !f.length, findings: f, source, derivedHash: d.derivedHash, ledgerRecorded: led };
      },
    );
  },
});
