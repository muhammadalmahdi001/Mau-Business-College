import crypto from 'node:crypto';
import fs from 'node:fs';
import { canonical, sha256 } from '../core/util.js';
export default {
  id: 'evidence-export',
  order: 68,
  codes: {
    'LC-319': ['B', 'Evidence export bundle with integrity manifest and verification instructions'],
    'LC-320': ['B', 'Chain-of-custody events recorded for each export'],
    'LC-321': ['B', 'Evidence export restricted to auditors/admins, with purpose, and audited'],
  },
  init(ctx) {
    const custody = () => ctx.db.t('custody');
    ctx.route('POST', '/api/v1/admin/evidence/:sid', { need: 'any', roles: ['auditor', 'admin'] }, r => {
      const s = ctx.db.t('sessions').get(r.params.sid);
      if (!s) throw new ctx.HttpError(404, 'session_not_found');
      const b = ctx.validate(r.body, { purpose: 'str:10..300' });
      const T = n => ctx.db.t(n);
      const cls = T('classes').get(s.classId);
      const sections = {
        session: { session: s, class: { ...cls, policy: cls.policy } },
        ledger: ctx.audit.read().filter(e => e.sessionId === s.id),
        membershipEvents: T('mevents').where(e => e.sessionId === s.id),
        attendance: T('attendance').where(a => a.sessionId === s.id),
        corrections: T('att_corrections').where(c => c.sessionId === s.id),
        moderation: T('moderation').where(m => m.sessionId === s.id),
        recordings: T('recordings')
          .where(x => x.sessionId === s.id)
          .map(x => ({
            id: x.id,
            state: x.state,
            sha256: x.sha256,
            bytes: x.bytes,
            missing: x.missing,
            startedBy: x.startedBy,
            authorization: x.authorization,
          })),
        materials: T('materials')
          .where(m => m.sessionId === s.id)
          .map(m => ({
            id: m.id,
            title: m.title,
            status: m.status,
            versions: m.versions.map(v => ({ v: v.v, sha256: v.sha256, at: v.at })),
          })),
      };
      const manifest = {
        exportedAt: new Date().toISOString(),
        sessionId: s.id,
        purpose: b.purpose,
        exportedBy: r.user.id,
        ledgerTip: ctx.audit.tip(),
        sections: Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, sha256(canonical(v))])),
        verification:
          'Recompute SHA-256 of canonical JSON (sorted keys) for each section and compare with manifest.sections; verify ledger section chain (prevHash/hash) and signed checkpoints with tools/verify-ledger.js; compare recording sha256 against stored files.',
      };
      const bundle = { manifest, bundleHash: sha256(canonical(manifest)), sections };
      const entry = custody().insert({
        sessionId: s.id,
        action: 'export',
        actor: r.user.id,
        purpose: b.purpose,
        bundleHash: bundle.bundleHash,
        at: Date.now(),
      });
      ctx.audit.append({
        type: 'evidence.exported',
        sessionId: s.id,
        actorId: r.user.id,
        actorRole: r.user.role,
        targetId: entry.id,
        correlationId: r.correlationId,
        payload: { purpose: b.purpose, bundleHash: bundle.bundleHash },
      });
      return {
        __raw: {
          body: JSON.stringify(bundle, null, 1),
          headers: {
            'content-type': 'application/json',
            'content-disposition': `attachment; filename="evidence-${s.id}.json"`,
          },
        },
      };
    });
    ctx.route('GET', '/api/v1/admin/evidence-custody', { need: 'any', roles: ['auditor', 'admin'] }, () => ({
      custody: custody().all(),
    }));
  },
};
