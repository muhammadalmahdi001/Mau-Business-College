// B14-001: Virtual Labs inside a live class. The trainer presents the labs to the room; everyone (trainer and learners)
// opens them in a panel of the room, signed in through the portal with a one-time link. The labs themselves belong to
// the Virtual Labs platform; nothing about them is copied here.
//   GET  /api/v1/sessions/:sid/lab          what the room is showing
//   POST /api/v1/sessions/:sid/lab/present  (staff) tell the room the labs are open
//   POST /api/v1/sessions/:sid/lab/close    (staff) close them for the room
//   POST /api/v1/sessions/:sid/lab/launch   (member) get this person's own sign-in link to the labs
// LC_LAB_FRAME=1 shows the labs inside the room; by default they open in their own window (the labs do not allow framing
// until their frame-ancestors policy is widened for this origin) and the trainer shares that window to demonstrate.
// Needs: LC_PORTAL_URL + LC_PORTAL_KEY (the portal mints the link), LC_LAB_ORIGINS (origins allowed to be framed).
const ROLES = new Set(['student', 'trainer']);
export default {
  id: 'lab-bridge',
  order: 213,
  group: 'integration',
  codes: {
    'B14-001': [
      'P',
      'Virtual Labs in the room: trainer presents, everyone opens the labs in a room panel, signed in through the portal',
      'Needs the portal launch endpoint and labs that allow framing from this origin; the trainer\u2019s clicks are not mirrored to learners (use screen share to demonstrate)',
    ],
  },
  init(ctx) {
    const origins = (process.env.LC_LAB_ORIGINS || '')
      .split(',')
      .map(s => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    // let the room frame the labs (and nothing else new)
    if (origins.length) {
      const k = 'content-security-policy';
      const csp = ctx.secHeaders[k] || '';
      ctx.secHeaders[k] = csp.replace("frame-src 'self' blob:", "frame-src 'self' blob: " + origins.join(' '));
    }
    const base = (process.env.LC_PORTAL_URL || '').replace(/\/$/, '');
    const key = process.env.LC_PORTAL_KEY || '';
    const configured = () => Boolean(base && key && origins.length);
    const st = sid => ctx.sstate(sid, 'lab', { open: false, by: null, at: null });
    const need = r => {
      if (!ctx.rbac.isStaff(r)) throw new ctx.HttpError(403, 'staff_only');
    };
    ctx.route('GET', '/api/v1/sessions/:sid/lab', { need: 'member' }, r => ({ ...st(r.session.id), configured: configured(), frame: process.env.LC_LAB_FRAME === '1' }));
    ctx.route('POST', '/api/v1/sessions/:sid/lab/present', { need: 'member' }, r => {
      need(r);
      if (!configured()) throw new ctx.HttpError(503, 'labs_not_configured');
      const s = st(r.session.id);
      s.open = true;
      s.by = r.member.displayName;
      s.at = Date.now();
      ctx.save();
      ctx.rt.publish(r.session.id, 'lab.state', { open: true, by: s.by, at: s.at });
      ctx.log.audit(r, 'lab.present', {});
      return s;
    });
    ctx.route('POST', '/api/v1/sessions/:sid/lab/close', { need: 'member' }, r => {
      need(r);
      const s = st(r.session.id);
      s.open = false;
      ctx.save();
      ctx.rt.publish(r.session.id, 'lab.state', { open: false, by: s.by, at: Date.now() });
      ctx.log.audit(r, 'lab.close', {});
      return s;
    });
    ctx.route('POST', '/api/v1/sessions/:sid/lab/launch', { need: 'member' }, async r => {
      if (!configured()) throw new ctx.HttpError(503, 'labs_not_configured');
      if (!ROLES.has(r.user.role)) throw new ctx.HttpError(403, 'labs_for_students_and_trainers_only');
      let res;
      try {
        res = await fetch(base + '/labs/launch', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-portal-key': key },
          body: JSON.stringify({ externalId: r.user.externalId }),
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        throw new ctx.HttpError(502, 'portal_unreachable');
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.url) throw new ctx.HttpError(res.status === 403 ? 403 : 502, 'labs_launch_refused');
      // only ever hand out a link to an origin we were told to trust
      if (!origins.includes(new URL(j.url).origin)) throw new ctx.HttpError(502, 'lab_origin_not_allowed');
      ctx.log.audit(r, 'lab.launch', {});
      return { url: j.url, expiresAt: j.expiresAt };
    });
  },
};
