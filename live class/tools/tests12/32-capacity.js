// B12-009 (LC-559): many classes at once, real sockets.
import { model } from '../../src/services/b12/613-arch/b12-009-capacity-drill.js';
export default async function (t, W) {
  const { call, ok } = t;
  const { adm, st1 } = W;
  const t0 = Date.now();
  const r = await call(adm.token, 'POST', '/api/v1/b12/arch/capacity-drill', {});
  const rows = r.j.rows || r.j.result?.rows || [];
  const failed = rows.filter(x => x.pass === false);
  ok(
    r.s === 200 && rows.length >= 10 && failed.length === 0,
    `B12-009 thirty classes at once with live streams (${rows.length} checks, ${Date.now() - t0} ms)${
      failed.length
        ? ' FAILED: ' + failed.map(f => f.check + ' → ' + f.actual).join('; ')
        : ' — ' +
          rows
            .filter(x => /p95|slowest|growth|event-loop/.test(x.check))
            .map(x => x.check + ' ' + x.actual)
            .join(', ')
    }`,
  );
  const m = model({ classes: 10, perClass: 21 });
  ok(
    m.people === 210 &&
      m.publishers === 10 &&
      m.ingressMbps === 15 &&
      m.egressMbps === 10 * 20 * 0.8 &&
      m.recordingGbPerHour === 5.4,
    'B12-009 the planning model: 10 classes → 210 people, 15 Mbps in, 160 Mbps out, 5.4 GB of recordings per hour',
  );
  const big = model({ classes: 100 });
  ok(big.egressMbps === 1600 && big.mediaCores > m.mediaCores, 'B12-009 the model scales with class count');
  const g = await call(
    adm.token,
    'GET',
    '/api/v1/b12/arch/capacity-model?classes=50&perClass=15&viewerKbps=600',
  );
  ok(
    g.s === 200 && g.j.result.people === 750 && g.j.result.assumptions.viewerKbps === 600,
    'B12-009 the admin page serves the model with the administrator’s own numbers',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b12/arch/capacity-model')).s === 403,
    'B12-009 students cannot read it',
  );
}
