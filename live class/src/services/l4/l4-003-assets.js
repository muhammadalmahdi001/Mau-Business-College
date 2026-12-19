// L4-003: pictures on the board. A teacher adds a photo or a scanned drawing; the browser shrinks it first, and the server checks
// the file really is a JPEG, PNG, WebP or GIF (by its first bytes, not its name), limits the size and count, stores it outside
// the database and serves it only to people in the class. SVG is refused because it can carry scripts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { l4Service } from '../../lib/l4.js';

export const MAX_ASSET = 1_500_000;
export const MAX_PER_SESSION = 60;
export const sniff = b => {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  return null;
};
export default l4Service({
  id: 'l4-assets',
  code: 'L4-003',
  order: 7203,
  text: 'Board pictures: content-sniffed JPEG/PNG/WebP/GIF upload with size and count limits, stored outside the database, served to the class only',
  routes(ctx, T) {
    const dir = sid => path.join(ctx.cfg.dataDir, 'board-assets', sid);
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/l4/assets',
      { need: 'teaching', raw: true, maxBytes: MAX_ASSET + 1000, status: 201 },
      r => {
        const buf = r.raw;
        if (!buf?.length) throw new ctx.HttpError(400, 'empty_file');
        if (buf.length > MAX_ASSET)
          throw new ctx.HttpError(413, 'picture_too_large', { maxBytes: MAX_ASSET });
        const mime = sniff(buf);
        if (!mime)
          throw new ctx.HttpError(415, 'picture_type_not_allowed', {
            allowed: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
          });
        if (T('assets').count(a => a.sessionId === r.session.id) >= MAX_PER_SESSION)
          throw new ctx.HttpError(409, 'too_many_pictures');
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        const dup = T('assets').find(a => a.sessionId === r.session.id && a.sha === sha);
        if (dup) return { asset: dup.id, mime: dup.mime, size: dup.size, reused: true };
        const id = 'a' + crypto.randomBytes(8).toString('hex');
        fs.mkdirSync(dir(r.session.id), { recursive: true });
        fs.writeFileSync(path.join(dir(r.session.id), id), buf, { mode: 0o640 });
        T('assets').insert({ id, sessionId: r.session.id, mime, size: buf.length, sha, by: r.user.id });
        return { asset: id, mime, size: buf.length };
      },
    );
    ctx.route('GET', '/api/v1/sessions/:sid/l4/assets/:aid', { need: 'member' }, r => {
      const a = T('assets').get(r.params.aid);
      if (!a || a.sessionId !== r.session.id || !/^a[0-9a-f]{16}$/.test(a.id))
        throw new ctx.HttpError(404, 'picture_not_found');
      const f = path.join(dir(a.sessionId), a.id);
      if (!fs.existsSync(f)) throw new ctx.HttpError(404, 'picture_missing');
      return {
        __raw: {
          body: fs.readFileSync(f),
          headers: {
            'content-type': a.mime,
            'cache-control': 'private, max-age=3600',
            'x-content-type-options': 'nosniff',
            'content-disposition': 'inline',
          },
        },
      };
    });
    ctx.assetBytes = (sid, id) => {
      const a = T('assets').get(id);
      if (!a || a.sessionId !== sid) return null;
      const f = path.join(dir(sid), id);
      return fs.existsSync(f) ? { data: fs.readFileSync(f), mime: a.mime } : null;
    };
  },
});
