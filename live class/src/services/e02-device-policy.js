export default {
  id: 'device-policy',
  order: 13,
  codes: {
    'LC-075': ['B', 'Detect simultaneous connections from different devices of one account'],
    'LC-076': ['B', 'Configurable device policy: single_replace | single_reject | allow_multi'],
  },
  init(ctx) {
    ctx.rt.guards.push((c, r) => {
      const others = ctx.rt.connections(c.sid, c.userId).filter(x => x.deviceId !== c.deviceId);
      if (!others.length) return;
      ctx.seats.event(c.sid, c.userId, 'multi_device_detected', { meta: { devices: others.length + 1 } });
      const pol = r.cls.policy.devicePolicy || 'single_replace';
      if (pol === 'single_reject') throw new ctx.HttpError(409, 'another_device_active');
      if (pol === 'single_replace') others.forEach(o => ctx.rt.kickConn(o, 'replaced_by_new_device'));
    });
  },
};
