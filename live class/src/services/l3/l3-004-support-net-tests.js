// L3-004: connection tests a learner chooses to share, so a trainer can help someone whose video keeps failing.
// The test itself stays private (L2-010). Sharing is a switch the learner turns on, per person, off by default; it
// can be turned off again at any time, which hides the results from that moment. Staff of a class see the latest
// shared test of each learner who is in that class, with a plain verdict and a suggested first step.
import { l3Service } from '../../lib/l3.js';

export const SHARE_DEFAULT = false;

// A short plain-language reading of one report, for the trainer (the learner screen has its own wording).
export function readReport(rep) {
  if (!rep)
    return {
      level: 'none',
      hint: 'No test yet. Ask the learner to run the connection test from the Help screen.',
    };
  const { rttMs, jitterMs, downKbps, upKbps, verdict, candidates } = rep;
  if (candidates && !candidates.srflx && !candidates.relay)
    return {
      level: 'problem',
      hint: 'Direct connections are blocked here. Video may not connect; suggest audio only or another network.',
    };
  if (
    verdict === 'poor' ||
    verdict === 'bad' ||
    (downKbps != null && downKbps < 400) ||
    (rttMs != null && rttMs > 600)
  )
    return {
      level: 'problem',
      hint: 'The connection is too slow for video. Suggest audio only, or moving closer to the router or to a place with better signal.',
    };
  if (verdict === 'fair' || (jitterMs != null && jitterMs > 80) || (upKbps != null && upKbps < 300))
    return {
      level: 'watch',
      hint: 'It works for audio. Video may stutter; suggest turning the camera off when it does.',
    };
  return {
    level: 'ok',
    hint: 'The connection looks fine. If there are problems, try another browser or restarting the phone.',
  };
}

export default l3Service({
  id: 'l3-support-net-tests',
  code: 'L3-004',
  order: 7104,
  text: 'Opt-in sharing of connection tests with class staff: learner switch (off by default), staff list of latest shared tests with a plain reading',
  routes(ctx, T) {
    const shareOf = uid => T('net_share').find(x => x.userId === uid);
    const isSharing = uid => (shareOf(uid) ? !!shareOf(uid).on : SHARE_DEFAULT);

    ctx.route('GET', '/api/v1/learner/net/share', { need: 'any', roles: ['student'] }, r => ({
      sharing: isSharing(r.user.id),
      since: shareOf(r.user.id)?.at || null,
    }));
    ctx.route('PUT', '/api/v1/learner/net/share', { need: 'any', roles: ['student'] }, r => {
      const b = ctx.validate(r.body, { sharing: 'bool' });
      const row = shareOf(r.user.id);
      if (row) T('net_share').update(row.id, { on: b.sharing, at: Date.now() });
      else T('net_share').insert({ userId: r.user.id, on: b.sharing, at: Date.now() });
      return { sharing: b.sharing };
    });

    ctx.route('GET', '/api/v1/sessions/:sid/l3/net-tests', { need: 'staff' }, r => {
      const roster = ctx.kit.rosterOf(r.session);
      const rows = [];
      let notSharing = 0;
      for (const id of roster) {
        if (!isSharing(id)) {
          notSharing++;
          continue;
        }
        const last = ctx.db
          .t('l2_net_reports')
          .where(x => x.userId === id)
          .sort((a, b) => b.at - a.at)[0];
        rows.push({
          id,
          name: ctx.kit.userName(id),
          at: last?.at || null,
          report: last
            ? {
                rttMs: last.rttMs,
                jitterMs: last.jitterMs,
                downKbps: last.downKbps,
                upKbps: last.upKbps,
                verdict: last.verdict,
                effectiveType: last.effectiveType,
              }
            : null,
          ...readReport(last),
        });
      }
      const order = { problem: 0, watch: 1, none: 2, ok: 3 };
      rows.sort((a, b) => order[a.level] - order[b.level] || a.name.localeCompare(b.name));
      return { sharing: rows.length, notSharing, learners: rows };
    });
  },
});
