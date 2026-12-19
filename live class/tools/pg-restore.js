#!/usr/bin/env node
// Restores data/db.json from the PostgreSQL snapshot written by B11-076, for a standby that is taking over:
//   LC_PG_URL=postgres://user:pw@host/db node tools/pg-restore.js data/db.json
import fs from 'node:fs';
import { PgClient } from '../src/services/b7/124-platform/b7-105-pg-wire-client.js';
const file = process.argv[2];
if (!file || !process.env.LC_PG_URL) {
  console.error('usage: LC_PG_URL=… node tools/pg-restore.js <db.json>');
  process.exit(2);
}
const c = await new PgClient(process.env.LC_PG_URL).connect();
const r = await c.query("SELECT version, ts, data::text AS data FROM lc_snapshot WHERE id = 'main'");
c.close();
if (!r.rows.length) {
  console.error('no snapshot in the database');
  process.exit(1);
}
JSON.parse(r.rows[0].data);
fs.writeFileSync(file + '.tmp', r.rows[0].data);
fs.renameSync(file + '.tmp', file);
console.log('restored snapshot version', r.rows[0].version, 'written', r.rows[0].ts);
