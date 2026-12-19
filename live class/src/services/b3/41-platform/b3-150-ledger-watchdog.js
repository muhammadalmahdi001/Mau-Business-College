// B3-150: continuously re-verifies the audit ledger's hash chain from where it last stopped (incremental, so cheap), and alerts admins at once if any event was altered, removed or reordered.
import fs from 'node:fs';
import { canonical, sha256 } from '../../../core/util.js';
import { autoUi } from '../../../core/kit.js';
const DEF = { everyMin: 5 };
export default {
  id: 'ledger-watchdog',
  order: 201.6,
  group: 'platform',
  codes: {
    'B3-150': ['B', 'Ledger watchdog: incremental hash-chain verification with immediate tamper alert'],
  },
  ui: autoUi('ledger-watchdog', {
    title: 'Ledger watchdog',
    summary:
      "Reads only the lines added since the last pass, checks each event's hash and its link to the previous one, detects the file shrinking, and re-verifies the WHOLE chain from the start once every 24 hours so edits to older, already-checked events are caught too. A rewrite of the entire chain with recomputed hashes would pass: the external checkpoints (audit checkpoint service) are the defence against that. Any break raises a high-severity alert once.",
    def: DEF,
    labels: { everyMin: 'Check every (min)' },
    who: ['admin'],
    rows: 'state',
    cols: [
      { key: 'verifiedSeq', label: 'Verified up to' },
      { key: 'verifiedBytes', label: 'Bytes verified' },
      { key: 'lastCheckAt', label: 'Last check', fmt: 'time' },
      { key: 'status', label: 'Status' },
    ],
  }),
  init(ctx) {
    const st = {
      offset: 0,
      prev: '0'.repeat(64),
      seq: 0,
      fullAt: Date.now(),
      status: 'not yet checked',
      lastCheckAt: null,
      broken: null,
    };
    const pass = () => {
      const file = ctx.audit.file;
      const size = fs.statSync(file).size;
      st.lastCheckAt = Date.now();
      if (Date.now() - st.fullAt > 86400000) {
        st.offset = 0;
        st.prev = '0'.repeat(64);
        st.seq = 0;
        st.fullAt = Date.now();
      }
      if (size < st.offset) return fail('ledger file is shorter than the verified part');
      const fd = fs.openSync(file, 'r');
      try {
        const buf = Buffer.alloc(size - st.offset);
        fs.readSync(fd, buf, 0, buf.length, st.offset);
        const text = buf.toString('utf8');
        const lastNl = text.lastIndexOf('\n');
        if (lastNl < 0) return ok();
        let n = 0;
        for (const line of text.slice(0, lastNl).split('\n')) {
          if (!line) continue;
          let e;
          try {
            e = JSON.parse(line);
          } catch {
            return fail(`unparseable line after seq ${st.seq}`);
          }
          const { hash, ...rest } = e;
          if (e.prevHash !== st.prev) return fail(`chain broken at seq ${e.seq}`);
          if (sha256(canonical(rest)) !== hash) return fail(`event hash mismatch at seq ${e.seq}`);
          if (e.seq !== st.seq + 1) return fail(`sequence gap at ${e.seq}`);
          st.prev = hash;
          st.seq = e.seq;
          n++;
        }
        st.offset += Buffer.byteLength(text.slice(0, lastNl + 1));
        return ok(n);
      } finally {
        fs.closeSync(fd);
      }
    };
    const ok = n => {
      st.status = 'intact';
      st.broken = null;
      return { verifiedNew: n || 0, seq: st.seq };
    };
    const fail = why => {
      if (st.broken !== why) {
        st.broken = why;
        ctx.kit.alert({
          kind: 'platform.ledger_broken',
          key: 'ledger:' + why,
          severity: 'high',
          audience: ctx.kit.adminIds(),
          ttlMs: 7 * 86400000,
          text: `AUDIT LEDGER INTEGRITY PROBLEM: ${why}. Preserve the file and investigate.`,
        });
      }
      st.status = 'BROKEN: ' + why;
      return { broken: why };
    };
    ctx.b3.ledgerWatch = { state: st, pass };
    ctx.kit.auto('ledger-watchdog', DEF, {
      ranges: { everyMin: '1..1440' },
      title: 'Ledger watchdog',
      every: [300000, () => pass()],
      extra: () => ({
        state: [
          { verifiedSeq: st.seq, verifiedBytes: st.offset, lastCheckAt: st.lastCheckAt, status: st.status },
        ],
      }),
    });
  },
};
