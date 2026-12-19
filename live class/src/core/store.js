import fs from 'node:fs';
import path from 'node:path';
import { uid } from './util.js';
import { keysFor, seal, readMaybeEncrypted, shred } from './atrest.js';
export class Table {
  constructor(name, rows, dirty) {
    this.name = name;
    this.m = new Map(rows.map(r => [r.id, r]));
    this.dirty = dirty;
    this.prefix = name.slice(0, 3);
  }
  insert(row) {
    row.id ??= uid(this.prefix);
    row.createdAt ??= Date.now();
    this.m.set(row.id, row);
    this.dirty();
    return row;
  }
  get(id) {
    return this.m.get(id) || null;
  }
  update(id, patch) {
    const r = this.m.get(id);
    if (!r) return null;
    Object.assign(r, patch);
    this.dirty();
    return r;
  }
  remove(id) {
    const x = this.m.delete(id);
    this.dirty();
    return x;
  }
  where(f) {
    const o = [];
    for (const r of this.m.values()) if (f(r)) o.push(r);
    return o;
  }
  find(f) {
    for (const r of this.m.values()) if (f(r)) return r;
    return null;
  }
  all() {
    return [...this.m.values()];
  }
  count(f) {
    return f ? this.where(f).length : this.m.size;
  }
}
export class Store {
  constructor(file) {
    this.file = file;
    this.tables = {};
    this.timer = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // a rollback requested through the admin API is applied here, before any data is read (B11-078)
    const marker = path.join(path.dirname(file), 'ROLLBACK_PENDING');
    if (fs.existsSync(marker)) {
      try {
        const m = JSON.parse(fs.readFileSync(marker, 'utf8'));
        const snap = path.join(path.dirname(file), 'migrations', path.basename(m.snapshot));
        if (fs.existsSync(snap)) {
          if (fs.existsSync(file)) fs.copyFileSync(file, file + '.before-rollback-' + Date.now());
          fs.copyFileSync(snap, file);
        }
        fs.unlinkSync(marker);
      } catch (e) {
        console.error('rollback_marker_failed', e.message);
      }
    }
    // encryption at rest (B12-003): with LC_AT_REST_KEY set the file is an AES-256-GCM envelope; a plaintext file found at start is encrypted on the first flush and the plaintext copy is shredded
    {
      const tmp0 = file + '.tmp';
      if (!fs.existsSync(file) && fs.existsSync(tmp0)) {
        try {
          fs.renameSync(tmp0, file);
        } catch {}
      }
    } // a crash between shredding the old plaintext and the rename leaves a complete encrypted .tmp
    this.keys = keysFor(path.dirname(file));
    this.atRest = {
      on: this.keys.on,
      fileWasEncrypted: false,
      migratedFromPlaintext: false,
      usedPreviousKey: false,
      lastEncryptedWriteAt: null,
    };
    if (fs.existsSync(file)) {
      const r = readMaybeEncrypted(file, path.dirname(file));
      this.atRest.fileWasEncrypted = r.encrypted;
      this.atRest.usedPreviousKey = !!r.usedPrevious;
      this.raw = JSON.parse(r.text);
      if (this.keys.on && !r.encrypted) this.atRest.migratedFromPlaintext = true;
      if (!this.keys.on && r.encrypted) throw new Error('at_rest_key_missing');
    } else this.raw = {};
    if (this.keys.on && (this.atRest.migratedFromPlaintext || this.atRest.usedPreviousKey)) {
      try {
        this.flush();
      } catch (e) {
        console.error('at_rest_first_flush_failed', e.message);
      }
    }
  }
  t(name) {
    return (this.tables[name] ??= new Table(name, this.raw[name] || [], () => this.dirty()));
  }
  dirty() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 250);
    this.timer.unref?.();
  }
  flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    } // a stopped store must not flush again later over a newer file (found while testing B12-003)
    const out = { ...this.raw };
    /* keep tables nobody touched in this run (found by B7-014: they used to be dropped on flush) */ for (const [
      k,
      t,
    ] of Object.entries(this.tables))
      out[k] = t.all();
    const tmp = this.file + '.tmp';
    const text = JSON.stringify(out);
    if (this.keys.on) {
      fs.writeFileSync(tmp, seal(text, this.keys.current, path.basename(this.file)), { mode: 0o600 });
      this.atRest.lastEncryptedWriteAt = Date.now();
      if (this.atRest.migratedFromPlaintext && !this.atRest.plaintextShredded) {
        shred(this.file);
        this.atRest.plaintextShredded = true;
      }
    } else fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, this.file);
    try {
      this.afterFlush?.(text);
    } catch {}
  }
}
