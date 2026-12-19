import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { keysFor, seal, readMaybeEncrypted } from './atrest.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export function loadConfig() {
  const dataDir = process.env.LC_DATA_DIR || path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const sf = path.join(dataDir, 'secrets.json');
  let secrets = {};
  const ark = keysFor(dataDir); // the secrets file is encrypted too when LC_AT_REST_KEY is set (B12-003)
  if (fs.existsSync(sf)) {
    const r = readMaybeEncrypted(sf, dataDir);
    secrets = JSON.parse(r.text);
    if (ark.on && (!r.encrypted || r.usedPrevious))
      fs.writeFileSync(sf, seal(JSON.stringify(secrets), ark.current, 'secrets.json'), { mode: 0o600 });
  } else {
    secrets = {
      tokenSecret: crypto.randomBytes(32).toString('hex'),
      inviteSecret: crypto.randomBytes(32).toString('hex'),
      linkSecret: crypto.randomBytes(32).toString('hex'),
    };
    fs.writeFileSync(
      sf,
      ark.on ? seal(JSON.stringify(secrets), ark.current, 'secrets.json') : JSON.stringify(secrets),
      { mode: 0o600 },
    );
  }
  return {
    root,
    dataDir,
    frontendDir: path.join(root, 'frontend'),
    port: process.env.PORT === undefined ? 4300 : +process.env.PORT,
    hardLimit: 21,
    largeClassMax: +process.env.LC_LARGE_MAX || 70,
    env: process.env.LC_ENV || 'development',
    allowedOrigins: (process.env.LC_ORIGINS || '').split(',').filter(Boolean),
    tokenTtlSec: +process.env.LC_TOKEN_TTL || 8 * 3600,
    portalAdapter: process.env.LC_PORTAL || 'sim',
    policyVersion: '2026.1',
    secrets: {
      tokenSecret: process.env.LC_TOKEN_SECRET || secrets.tokenSecret,
      inviteSecret: secrets.inviteSecret,
      linkSecret: secrets.linkSecret,
      previous: secrets.previous && secrets.previous.until > Date.now() ? secrets.previous : null,
    },
  }; // previous = the token secret before the last rotation, accepted until it expires (B12-017)
}
