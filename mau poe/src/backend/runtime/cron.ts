/**
 * Five-field cron (minute hour day-of-month month day-of-week) with lists, ranges, steps and names, evaluated in a fixed
 * UTC offset (Kenya has no daylight saving; the offset is configuration, default +180 minutes = Africa/Nairobi).
 * Day-of-month and day-of-week follow the classic rule: when BOTH are restricted, either may match.
 */
export interface CronSpec {
  minutes: Set<number>;
  hours: Set<number>;
  dom: Set<number>;
  months: Set<number>;
  dow: Set<number>;
  domStar: boolean;
  dowStar: boolean;
  source: string;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DOWS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function field(
  src: string,
  min: number,
  max: number,
  names?: string[],
): { set: Set<number>; star: boolean } {
  const out = new Set<number>();
  let star = false;
  for (const part of src.toLowerCase().split(",")) {
    const [rangePart, stepPart] = part.split("/");
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step < 1) throw new Error(`bad step in '${src}'`);
    let lo: number, hi: number;
    const num = (t: string) => {
      const i = names ? names.indexOf(t) : -1;
      const n = i >= 0 ? i + (names === MONTHS ? 1 : 0) : Number(t);
      if (!Number.isInteger(n)) throw new Error(`bad value '${t}'`);
      return n;
    };
    if (rangePart === "*") {
      lo = min;
      hi = max;
      if (stepPart === undefined) star = true;
    } else if (rangePart.includes("-")) {
      const [a, b] = rangePart.split("-");
      lo = num(a);
      hi = num(b);
    } else {
      lo = num(rangePart);
      hi = stepPart === undefined ? lo : max;
    }
    if (names === DOWS && hi === 7) hi = 7;
    if (lo < min || hi > (names === DOWS ? 7 : max) || lo > hi)
      throw new Error(`value out of range in '${src}'`);
    for (let v = lo; v <= hi; v += step) out.add(names === DOWS && v === 7 ? 0 : v);
  }
  return { set: out, star };
}

export function parseCron(expr: string): CronSpec {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5)
    throw new Error("cron needs 5 fields: minute hour day-of-month month day-of-week");
  const m = field(f[0], 0, 59),
    h = field(f[1], 0, 23),
    d = field(f[2], 1, 31),
    mo = field(f[3], 1, 12, MONTHS),
    w = field(f[4], 0, 6, DOWS);
  return {
    minutes: m.set,
    hours: h.set,
    dom: d.set,
    months: mo.set,
    dow: w.set,
    domStar: d.star,
    dowStar: w.star,
    source: expr.trim(),
  };
}

function parts(utcMs: number, offsetMin: number) {
  const d = new Date(utcMs + offsetMin * 60000);
  return {
    min: d.getUTCMinutes(),
    hour: d.getUTCHours(),
    dom: d.getUTCDate(),
    mon: d.getUTCMonth() + 1,
    dow: d.getUTCDay(),
    y: d.getUTCFullYear(),
  };
}
export function cronMatches(spec: CronSpec, utcMs: number, offsetMin = 180): boolean {
  const p = parts(utcMs, offsetMin);
  if (!spec.minutes.has(p.min) || !spec.hours.has(p.hour) || !spec.months.has(p.mon)) return false;
  const domOk = spec.dom.has(p.dom),
    dowOk = spec.dow.has(p.dow);
  if (!spec.domStar && !spec.dowStar) return domOk || dowOk;
  return domOk && dowOk;
}

/** Next fire time strictly after `afterMs` (minute resolution). Throws if nothing matches within ~5 years (e.g. 31 Feb). */
export function nextRun(spec: CronSpec | string, afterMs: number, offsetMin = 180): number {
  const s = typeof spec === "string" ? parseCron(spec) : spec;
  let t = Math.floor(afterMs / 60000) * 60000 + 60000;
  const limit = afterMs + 5 * 366 * 86400000;
  while (t <= limit) {
    const p = parts(t, offsetMin);
    if (!s.months.has(p.mon)) {
      t = Date.UTC(p.mon === 12 ? p.y + 1 : p.y, p.mon === 12 ? 0 : p.mon, 1) - offsetMin * 60000;
      continue;
    }
    const dayOk =
      !s.domStar && !s.dowStar
        ? s.dom.has(p.dom) || s.dow.has(p.dow)
        : s.dom.has(p.dom) && s.dow.has(p.dow);
    if (!dayOk) {
      t = Date.UTC(p.y, p.mon - 1, p.dom + 1) - offsetMin * 60000;
      continue;
    }
    if (!s.hours.has(p.hour)) {
      t += (60 - p.min) * 60000;
      continue;
    }
    if (!s.minutes.has(p.min)) {
      t += 60000;
      continue;
    }
    return t;
  }
  throw new Error(`cron '${s.source}' never fires`);
}
