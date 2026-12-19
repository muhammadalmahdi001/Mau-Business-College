// @ts-check
// INT-172 / INT-173 (PRD-DAT-06, PRD-OPS-10): signed, filterable, offline-verifiable audit exports and archive segments.
// A bundle carries each audit row WITH its prev_hash and hash, so a reviewer with nothing but the file and the public key can:
//   1. recompute every row hash, 2. (for a contiguous range) check every row links to the one before, 3. check the Ed25519 signature
//   over the whole body. Archive segments are contiguous exports written to disk and registered in audit_archives; verifyArchives()
//   checks files, signatures, continuity across segments and agreement with the live chain. The live log is never pruned here.
import {
  generateKeyPairSync,
  createPrivateKey,
  createPublicKey,
  sign as edSign,
  verify as edVerify,
} from "node:crypto";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../../shared/utilities/sig.mjs";
import { HttpError } from "../sso/sso.mjs";
const GENESIS = "0".repeat(64),
  FORMAT = "mau-audit-export/1";

export function generateKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return {
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }),
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }),
  };
}
export function loadSigner(pem) {
  if (!pem) return null;
  const privateKey = createPrivateKey(
      pem.includes("\\n") && !pem.includes("\n") ? pem.replace(/\\n/g, "\n") : pem,
    ),
    pub = createPublicKey(privateKey).export({ type: "spki", format: "pem" });
  return { privateKey, publicKeyPem: pub, keyId: sha256(pub).slice(0, 16) };
}
const bodyOf = (b) =>
  JSON.stringify({
    format: b.format,
    generated_at: b.generated_at,
    filter: b.filter,
    contiguous: b.contiguous,
    rows: b.rows,
  });
const rowHash = (r) =>
  sha256([r.prev_hash, r.ts, r.actor, r.action, r.target ?? "", r.detail ?? ""].join("|"));

export function exportAudit(
  store,
  { fromSeq = 0, toSeq = null, action = null, actor = null, target = null, limit = 20000 } = {},
  signer,
  { now = new Date() } = {},
) {
  if (!signer)
    throw new HttpError(409, "no audit signing key is configured (MAU_AUDIT_SIGNING_KEY)", {
      code: "signing_key_missing",
    });
  const where = ["seq>=?"],
    /** @type {(string|number)[]} */ a = [Math.max(0, +fromSeq || 0)];
  if (toSeq != null) {
    where.push("seq<=?");
    a.push(+toSeq);
  }
  for (const [c, v] of [
    ["action", action],
    ["actor", actor],
    ["target", target],
  ])
    if (v) {
      where.push(`${c}=?`);
      a.push(String(v));
    }
  const rows = store.all(
    `SELECT seq, ts, actor, action, target, detail, prev_hash, hash FROM audit_log WHERE ${where.join(" AND ")} ORDER BY seq LIMIT ?`,
    ...a,
    Math.min(100000, +limit || 20000),
  );
  const contiguous =
    !action && !actor && !target && rows.every((r, i) => i === 0 || r.seq === rows[i - 1].seq + 1);
  const b = {
    format: FORMAT,
    generated_at: now.toISOString(),
    filter: { from_seq: fromSeq, to_seq: toSeq, action, actor, target },
    contiguous,
    count: rows.length,
    first_seq: rows[0]?.seq ?? null,
    last_seq: rows.at(-1)?.seq ?? null,
    head_hash: rows.at(-1)?.hash ?? null,
    rows,
  };
  b.body_sha256 = sha256(bodyOf(b));
  b.signature = {
    alg: "ed25519",
    key_id: signer.keyId,
    value: edSign(null, Buffer.from(b.body_sha256), signer.privateKey).toString("base64"),
  };
  return b;
}

/** Offline verification: needs only the bundle and the public key (PEM). */
export function verifyAuditExport(b, publicKeyPem) {
  const errors = [];
  if (!b || b.format !== FORMAT || !Array.isArray(b.rows))
    return { ok: false, errors: ["not an audit export"], rows_checked: 0 };
  if (sha256(bodyOf(b)) !== b.body_sha256)
    errors.push("body hash does not match: the export was altered");
  let sigOk = false;
  try {
    sigOk = edVerify(
      null,
      Buffer.from(String(b.body_sha256)),
      createPublicKey(publicKeyPem),
      Buffer.from(b.signature?.value || "", "base64"),
    );
  } catch {
    sigOk = false;
  }
  if (!sigOk) errors.push("signature invalid");
  b.rows.forEach((r, i) => {
    if (rowHash(r) !== r.hash) errors.push(`row seq ${r.seq}: hash does not match its content`);
    if (i > 0 && r.seq <= b.rows[i - 1].seq) errors.push(`row seq ${r.seq}: out of order`);
    if (
      b.contiguous &&
      i > 0 &&
      (r.prev_hash !== b.rows[i - 1].hash || r.seq !== b.rows[i - 1].seq + 1)
    )
      errors.push(`row seq ${r.seq}: does not follow the previous row`);
  });
  return {
    ok: errors.length === 0,
    errors: errors.slice(0, 20),
    rows_checked: b.rows.length,
    contiguous: !!b.contiguous,
    first_seq: b.first_seq,
    last_seq: b.last_seq,
  };
}

export function archiveAudit(
  store,
  audit,
  dir,
  signer,
  { olderThanDays = 90, uptoSeq = null, now = new Date(), actor = "gateway" } = {},
) {
  mkdirSync(dir, { recursive: true });
  const last = store.get("SELECT MAX(last_seq) m FROM audit_archives").m || 0,
    cutoff = new Date(now.getTime() - olderThanDays * 86400000).toISOString();
  const lim = uptoSeq != null ? { sql: "seq<=?", v: +uptoSeq } : { sql: "ts<?", v: cutoff },
    top = store.get(`SELECT MAX(seq) m FROM audit_log WHERE seq>? AND ${lim.sql}`, last, lim.v).m;
  if (!top) return { archived: 0, note: "nothing old enough to archive" };
  const b = exportAudit(store, { fromSeq: last + 1, toSeq: top }, signer, { now });
  if (!b.contiguous) throw new HttpError(500, "archive range is not contiguous");
  const name = `audit-${String(b.first_seq).padStart(10, "0")}-${String(b.last_seq).padStart(10, "0")}.json`,
    text = JSON.stringify(b),
    file = join(dir, name);
  writeFileSync(file, text);
  store.run(
    "INSERT INTO audit_archives(first_seq,last_seq,row_count,last_hash,file_name,file_sha256,created_at) VALUES (?,?,?,?,?,?,?)",
    b.first_seq,
    b.last_seq,
    b.count,
    b.head_hash,
    name,
    sha256(text),
    now.toISOString(),
  );
  audit.record(actor, "audit.archived", name, {
    first_seq: b.first_seq,
    last_seq: b.last_seq,
    rows: b.count,
  });
  return { archived: b.count, file: name, first_seq: b.first_seq, last_seq: b.last_seq };
}

export function verifyArchives(store, dir, publicKeyPem) {
  const segs = store.all("SELECT * FROM audit_archives ORDER BY first_seq"),
    problems = [];
  let prevSeq = 0,
    prevHash = GENESIS,
    rows = 0;
  for (const s of segs) {
    const f = join(dir, s.file_name);
    if (!existsSync(f)) {
      problems.push(`${s.file_name}: file is missing`);
      continue;
    }
    const text = readFileSync(f, "utf8");
    if (sha256(text) !== s.file_sha256) {
      problems.push(`${s.file_name}: file hash differs from the register`);
      continue;
    }
    const b = JSON.parse(text),
      v = verifyAuditExport(b, publicKeyPem);
    if (!v.ok) problems.push(`${s.file_name}: ${v.errors[0]}`);
    if (b.first_seq !== prevSeq + 1) problems.push(`${s.file_name}: gap after seq ${prevSeq}`);
    if (b.rows[0]?.prev_hash !== prevHash)
      problems.push(`${s.file_name}: does not continue from the previous segment`);
    for (const r of b.rows) {
      const live = store.get("SELECT hash FROM audit_log WHERE seq=?", r.seq);
      if (!live || live.hash !== r.hash) {
        problems.push(`${s.file_name}: seq ${r.seq} differs from the live audit log`);
        break;
      }
    }
    prevSeq = s.last_seq;
    prevHash = s.last_hash;
    rows += s.row_count;
  }
  return {
    ok: problems.length === 0,
    segments: segs.length,
    rows,
    last_archived_seq: prevSeq,
    problems,
  };
}
