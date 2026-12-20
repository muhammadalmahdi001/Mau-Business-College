// B9-116: an evidence export carries hashes of its parts; a changed part must be detected (LC-611).
import crypto from 'node:crypto';
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall } from '../../../lib/b9.js';
import { canonical, sha256 } from '../../../core/util.js';
export default drillSvc({
  id: 'export-verification-drill',
  code: 'B9-116',
  order: 2116,
  path: '/api/v1/b9/proof/export-verification',
  closes: {
    'LC-611': [
      'B',
      'Evidence export for a drill session verified clean, then one part altered and the alteration detected',
    ],
  },
  name: 'Export verification drill: an altered evidence export must be caught',
  summary:
    'An evidence export is requested for a drill class (with its stated purpose). The manifest’s section hashes are recomputed from the bundled sections and must match. One character of one section is then changed and the comparison repeated: it must now fail, naming the section. The export request is also made as a trainer and a student and must be refused.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: ['ST007'], title: 'DRILL export verification' });
    try {
      const sid = d.session.id,
        adm = tokenFor(ctx, 'ADM001');
      const bad1 = await selfCall(ctx, tokenFor(ctx, 'TR001'), 'POST', `/api/v1/admin/evidence/${sid}`, {
        purpose: 'drill export check',
      });
      chk('trainer cannot export evidence', 403, bad1.status, bad1.status === 403);
      const bad2 = await selfCall(ctx, tokenFor(ctx, 'ST007'), 'POST', `/api/v1/admin/evidence/${sid}`, {
        purpose: 'drill export check',
      });
      chk('student cannot export evidence', 403, bad2.status, bad2.status === 403);
      const x = await selfCall(ctx, adm, 'POST', `/api/v1/admin/evidence/${sid}`, {
        purpose: 'drill export check',
      });
      chk('administrator export succeeds', 200, x.status, x.status === 200);
      const b = x.body;
      const man = b?.manifest,
        parts = b?.sections || b?.bundle || b?.data;
      chk(
        'manifest lists section hashes',
        '> 0 sections',
        Object.keys(man?.sections || {}).length,
        Object.keys(man?.sections || {}).length > 0,
      );
      if (!man || !parts) {
        chk('bundle carries the sections', 'present', 'not found in the response', false);
        return;
      }
      const h = v => sha256(canonical(v));
      const mism = n =>
        Object.entries(man.sections)
          .filter(([k, hash]) => parts[k] !== undefined && h(parts[k]) !== hash)
          .map(([k]) => k)
          .slice(0, n);
      const clean = mism(5);
      chk(
        'clean export: every section hash matches',
        'none differ',
        clean.join(', ') || 'none differ',
        !clean.length,
      );
      const k = Object.keys(man.sections).find(k => parts[k] !== undefined);
      const copy = JSON.parse(JSON.stringify(parts));
      copy[k] = typeof copy[k] === 'string' ? copy[k] + ' ' : { ...copy[k], tampered: true };
      const tampered = Object.entries(man.sections)
        .filter(([kk, hash]) => copy[kk] !== undefined && h(copy[kk]) !== hash)
        .map(([kk]) => kk);
      chk('altered section is detected', k, tampered[0] || 'not detected', tampered[0] === k);
    } finally {
      drillEnd(ctx, d.session.id);
    }
  },
});
