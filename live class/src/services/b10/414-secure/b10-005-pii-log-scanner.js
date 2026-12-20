// B10-005: scans the request log and the audit ledger for personal data that should never be there (LC-395).
import fs from 'node:fs';
import path from 'node:path';
import { drillSvc } from '../../../lib/b10.js';
export const PATTERNS = [
  ['e-mail address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['Kenyan phone number', /(?:\+254|\b0)[17]\d{8}\b/g],
  ['national ID-like number (8 digits)', /\b\d{8}\b/g],
  ['bearer token', /Bearer\s+[A-Za-z0-9._~+/=-]{20,}/g],
  ['password field', /"(?:password|passwd|pwd)"\s*:\s*"[^"]+"/gi],
  ['card-like number', /\b(?:\d[ -]?){13,16}\b/g],
];
const luhn = d => {
  let s = 0,
    alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = +d[i];
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    s += n;
    alt = !alt;
  }
  return s % 10 === 0;
};
export const scanText = (text, maxHits = 5) => {
  const out = [];
  for (const [name, re] of PATTERNS) {
    let m = [...text.matchAll(re)];
    if (name === 'card-like number')
      m = m.filter(x => {
        const d = x[0].replace(/\D/g, '');
        return d.length >= 13 && d.length <= 16 && luhn(d) && !/^(17|16)\d{11}$/.test(d);
      });
    if (m.length)
      out.push({ kind: name, count: m.length, example: m[0][0].replace(/(.{3}).+(.{2})/, '$1…$2') });
  }
  return out.slice(0, maxHits * 2);
};
export default drillSvc({
  id: 'pii-log-scanner',
  code: 'B10-005',
  group: 'secure10',
  order: 4005,
  st: 'B',
  noGuard: true,
  path: '/api/v1/b10/sec/pii-scan',
  label: 'Scan logs now',
  name: 'Personal-data scan of the request log and audit ledger',
  closes: {
    'LC-395': [
      'B',
      'Logs and the ledger are scanned for e-mail addresses, phone numbers, ID-like numbers, tokens, passwords and card-like numbers; findings are listed with masked examples',
    ],
  },
  summary:
    'Reads the request log and the audit ledger (the last 2 MB of each) and looks for e-mail addresses, Kenyan phone numbers, 8-digit ID-like numbers, bearer tokens, password fields and card-like numbers. Every hit is reported with a masked example and the file it was found in; the check passes only when nothing is found. Contents are never copied into the report.',
  run(ctx, r, chk) {
    const dir = ctx.cfg.dataDir;
    const files = [
      ['request log', path.join(dir, 'logs', 'requests.jsonl')],
      ['audit ledger', ctx.audit?.file || path.join(dir, 'ledger', 'ledger.jsonl')],
    ];
    for (const [label, f] of files) {
      if (!fs.existsSync(f)) {
        chk(`${label} present`, 'file exists', 'missing', false);
        continue;
      }
      const st = fs.statSync(f);
      const fd = fs.openSync(f, 'r');
      const len = Math.min(st.size, 2 * 1024 * 1024);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.size - len);
      fs.closeSync(fd);
      const hits = scanText(buf.toString('utf8'));
      chk(
        `${label}: no personal data patterns in the last ${Math.round(len / 1024)} KB`,
        'no hits',
        hits.length ? hits.map(h => `${h.kind} ×${h.count} (${h.example})`).join('; ') : 'no hits',
        hits.length === 0,
      );
    }
  },
});
