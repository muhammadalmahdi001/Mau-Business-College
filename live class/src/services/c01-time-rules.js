export default {
  id: 'time-rules',
  order: 8,
  codes: {
    'LC-026': ['B', 'Date, start/end time and IANA time zone validated'],
    'LC-029': ['B', 'Min/max session duration enforced on planned and actual time'],
  },
  init(ctx) {
    ctx.timeRules = {
      parse(v) {
        const t = typeof v === 'number' ? v : Date.parse(v);
        if (!Number.isFinite(t)) throw new ctx.HttpError(400, 'invalid_datetime');
        return t;
      },
      normalize({ startAt, endAt, tz, policy }) {
        const s = this.parse(startAt),
          e = this.parse(endAt);
        try {
          new Intl.DateTimeFormat('en', { timeZone: tz });
        } catch {
          throw new ctx.HttpError(400, 'invalid_time_zone');
        }
        if (e <= s) throw new ctx.HttpError(400, 'end_before_start');
        const dur = (e - s) / 60000;
        if (dur < policy.minDurationMin)
          throw new ctx.HttpError(400, 'duration_below_minimum', { minMinutes: policy.minDurationMin });
        if (dur > policy.maxDurationMin)
          throw new ctx.HttpError(400, 'duration_above_maximum', { maxMinutes: policy.maxDurationMin });
        return { plannedStart: s, plannedEnd: e, tz };
      },
    };
  },
};
