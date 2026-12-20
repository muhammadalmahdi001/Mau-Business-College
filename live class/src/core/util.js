import crypto from 'node:crypto';
export class HttpError extends Error {
  constructor(status, msg, extra) {
    super(msg);
    this.status = status;
    this.extra = extra;
  }
}
export const uid = (p = 'id') => p + '_' + crypto.randomBytes(9).toString('base64url');
export const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
export const canonical = v => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return (
    '{' +
    Object.keys(v)
      .filter(k => v[k] !== undefined)
      .sort()
      .map(k => JSON.stringify(k) + ':' + canonical(v[k]))
      .join(',') +
    '}'
  );
};
export const b64u = b => Buffer.from(b).toString('base64url');
export function validate(src, schema) {
  const out = {},
    errs = [];
  src = src && typeof src === 'object' ? src : {};
  for (const [k, spec] of Object.entries(schema)) {
    let s = spec,
      opt = false;
    if (s.endsWith('?')) {
      opt = true;
      s = s.slice(0, -1);
    }
    const v = src[k];
    if (v === undefined || v === null || v === '') {
      if (!opt) errs.push(k + ' required');
      continue;
    }
    const [t, arg] = s.split(':');
    const [lo, hi] = (arg || '').split('..').map(Number);
    if (t === 'str') {
      if (typeof v !== 'string' || v.trim().length < (lo || 0) || (hi && v.length > hi))
        errs.push(k + ' invalid string');
      else out[k] = v.trim();
    } else if (t === 'int' || t === 'num') {
      const n = Number(v);
      if (!Number.isFinite(n) || (t === 'int' && !Number.isInteger(n)) || (arg && (n < lo || n > hi)))
        errs.push(k + ' invalid number');
      else out[k] = n;
    } else if (t === 'bool') {
      if (v === 'true' || v === 'false') out[k] = v === 'true';
      else if (typeof v !== 'boolean') errs.push(k + ' must be boolean');
      else out[k] = v;
    } else if (t === 'enum') {
      if (!arg.split('|').includes(v)) errs.push(k + ' must be one of ' + arg);
      else out[k] = v;
    } else if (t === 'arr') {
      if (!Array.isArray(v) || (hi && v.length > hi)) errs.push(k + ' invalid array');
      else out[k] = v;
    } else if (t === 'obj') {
      if (typeof v !== 'object' || Array.isArray(v)) errs.push(k + ' invalid object');
      else out[k] = v;
    }
  }
  if (errs.length) throw new HttpError(400, 'validation failed', { errors: errs });
  return out;
}
