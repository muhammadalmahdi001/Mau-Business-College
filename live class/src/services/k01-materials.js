import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from '../core/util.js';
const MAGIC = {
  pdf: b => b.subarray(0, 4).toString() === '%PDF',
  png: b => b[0] === 0x89 && b.subarray(1, 4).toString() === 'PNG',
  jpg: b => b[0] === 0xff && b[1] === 0xd8,
  jpeg: b => b[0] === 0xff && b[1] === 0xd8,
  gif: b => b.subarray(0, 3).toString() === 'GIF',
  webp: b => b.subarray(8, 12).toString() === 'WEBP',
  pptx: b => b[0] === 0x50 && b[1] === 0x4b,
  docx: b => b[0] === 0x50 && b[1] === 0x4b,
  xlsx: b => b[0] === 0x50 && b[1] === 0x4b,
  txt: b => !b.includes(0),
  csv: b => !b.includes(0),
};
export default {
  id: 'materials',
  order: 56,
  codes: {
    'LC-323': ['B', 'Upload approved class materials'],
    'LC-324': ['B', 'File type validation by extension allow-list and magic bytes'],
    'LC-325': ['B', 'Configurable size limit'],
    'LC-327': ['B', 'Files stored under data/ outside static/executable paths'],
    'LC-329': ['B', 'Upload/replacement events recorded'],
    'LC-330': ['B', 'Versioned materials'],
    'LC-331': ['B', 'Published versions immutable; replacement = new version'],
    'LC-326': [
      'P',
      'Malware screening: EICAR signature and executable-header rejection',
      'No real AV engine (ClamAV) integrated',
    ],
    'LC-343': ['B', 'Versioned lesson resources'],
  },
  init(ctx) {
    const M = () => ctx.db.t('materials');
    const dir = (id, v) => path.join(ctx.cfg.dataDir, 'materials', id, v + '.bin');
    ctx.matDir = dir;
    const scan = b => {
      const s = b.toString('latin1');
      if (s.includes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR')) return 'eicar_signature';
      if (b[0] === 0x4d && b[1] === 0x5a) return 'windows_executable';
      if (b.subarray(0, 4).toString('latin1') === '\x7fELF') return 'elf_executable';
      if (s.startsWith('#!')) return 'script';
      return null;
    };
    const accept = (r, name) => {
      const ext = (name.split('.').pop() || '').toLowerCase();
      if (!ctx.sysconf.allowedTypes.includes(ext))
        throw new ctx.HttpError(415, 'file_type_not_allowed', { allowed: ctx.sysconf.allowedTypes });
      if (!r.raw?.length) throw new ctx.HttpError(400, 'empty_file');
      if (r.raw.length > ctx.sysconf.maxUploadMb * 1048576)
        throw new ctx.HttpError(413, 'file_too_large', { maxMb: ctx.sysconf.maxUploadMb });
      if (!MAGIC[ext](r.raw)) throw new ctx.HttpError(415, 'file_content_does_not_match_type');
      const bad = scan(r.raw);
      if (bad) {
        ctx.log.audit(r, 'material.quarantined', { reason: bad, name });
        throw new ctx.HttpError(422, 'file_rejected_by_scan', { reason: bad });
      }
      return ext;
    };
    const nm = r =>
      String(r.headers['x-file-name'] || '')
        .replace(/[^\w.\- ]/g, '_')
        .slice(0, 100);
    const store = (m, r, name, ext) => {
      const v = (m.versions.length || 0) + 1;
      fs.mkdirSync(path.dirname(dir(m.id, v)), { recursive: true });
      fs.writeFileSync(dir(m.id, v), r.raw, { mode: 0o444 });
      m.versions.push({
        v,
        name,
        ext,
        size: r.raw.length,
        sha256: sha256(r.raw.toString('latin1')),
        by: r.user.id,
        at: Date.now(),
      });
      m.currentVersion = v;
      ctx.save();
      return m.versions[v - 1];
    };
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/materials',
      { need: 'teaching', raw: true, maxBytes: 105_000_000, status: 201 },
      r => {
        const name = nm(r);
        if (!name) throw new ctx.HttpError(400, 'x-file-name_header_required');
        const ext = accept(r, name);
        const m = M().insert({
          sessionId: r.session.id,
          title: name,
          status: 'published',
          audience: 'all',
          versions: [],
          currentVersion: 0,
          createdBy: r.user.id,
        });
        const ver = store(m, r, name, ext);
        ctx.log.audit(r, 'material.uploaded', { name, sha256: ver.sha256, v: 1 }, m.id);
        ctx.bus.emit('material', m);
        return { material: m };
      },
    );
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/materials/:mid/versions',
      { need: 'teaching', raw: true, maxBytes: 105_000_000 },
      r => {
        const m = M().get(r.params.mid);
        if (!m || m.sessionId !== r.session.id || m.status === 'removed')
          throw new ctx.HttpError(404, 'material_not_found');
        const name = nm(r) || m.title;
        const ext = accept(r, name);
        const ver = store(m, r, name, ext);
        ctx.log.audit(r, 'material.replaced', { v: ver.v, sha256: ver.sha256 }, m.id);
        return { material: m };
      },
    );
  },
};
