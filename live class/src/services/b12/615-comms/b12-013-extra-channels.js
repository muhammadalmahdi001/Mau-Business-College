// B12-013 (LC-356): optional extra notification channels, only when the institution has approved them: SMS (Africa's Talking style API) and WhatsApp (Meta Cloud API style). A person receives messages on a channel only if (1) an administrator approved the channel and gave its provider settings, (2) the person added a phone number and (3) proved it with a one-time code sent through that channel. Sensitive notification types never put details in a message. Delivery status is written to the notification record; failures retry through the job queue.
import crypto from 'node:crypto';
import { multi, sget, act } from '../../../lib/b12.js';
const SENSITIVE = ['attendance.dispute', 'attendance.dispute.decision', 'admission.rejected'];
const E164 = /^\+[1-9]\d{7,14}$/;
const CH = ['sms', 'whatsapp'];
const DAILY_CAP = 10;
const timeout = () => AbortSignal.timeout(10000);
export const adapters = {
  async sms(cfg, to, text) {
    const r = await fetch(cfg.baseUrl.replace(/\/$/, '') + '/version1/messaging', {
      method: 'POST',
      headers: {
        apiKey: cfg.apiKey,
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        username: cfg.username,
        to,
        message: text,
        ...(cfg.sender ? { from: cfg.sender } : {}),
      }),
      signal: timeout(),
    });
    const j = await r.json().catch(() => ({}));
    const rec = j?.SMSMessageData?.Recipients?.[0];
    if (
      !r.ok ||
      !rec ||
      (!/^(Success|Sent)/i.test(rec.status || '') && ![100, 101, 102].includes(rec.statusCode))
    )
      throw new Error('sms_provider_rejected:' + (rec?.status || r.status));
    return { providerId: rec.messageId || null };
  },
  async whatsapp(cfg, to, text) {
    const body = cfg.templateName
      ? {
          messaging_product: 'whatsapp',
          to: to.slice(1),
          type: 'template',
          template: {
            name: cfg.templateName,
            language: { code: cfg.language || 'en' },
            components: [{ type: 'body', parameters: [{ type: 'text', text }] }],
          },
        }
      : { messaging_product: 'whatsapp', to: to.slice(1), type: 'text', text: { body: text } };
    const r = await fetch(
      `${cfg.baseUrl.replace(/\/$/, '')}/${encodeURIComponent(cfg.phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: { authorization: 'Bearer ' + cfg.accessToken, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: timeout(),
      },
    );
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.messages?.[0]?.id)
      throw new Error('whatsapp_provider_rejected:' + (j?.error?.message || r.status));
    return { providerId: j.messages[0].id };
  },
};
const need = {
  sms: ['baseUrl', 'username', 'apiKey'],
  whatsapp: ['baseUrl', 'phoneNumberId', 'accessToken'],
};
export default multi({
  id: 'extra-channels',
  code: 'B12-013',
  group: 'comms12',
  order: 6013,
  who: ['admin', 'student', 'trainer'],
  st: 'K',
  closes: {
    'LC-356': [
      'K',
      'SMS and WhatsApp channels behind an institutional approval switch, with per-person verified numbers, retries, delivery status and a daily cap; proved against stand-in provider servers; real operator delivery needs live provider accounts (black box)',
    ],
  },
  name: 'Extra notification channels: SMS and WhatsApp (institution-approved)',
  limit:
    'Proved against stand-in provider servers that follow the Africa’s Talking and WhatsApp Cloud API request shapes; delivery through the real operators needs live accounts and is not tested here.',
  summary:
    'An administrator approves a channel and enters the provider settings (the secret is stored but never shown again). Each person adds a phone number and confirms it with a six-digit code sent through the channel; only then do class notifications also arrive as a short message. Messages for sensitive topics never include details, each person receives at most 10 a day, and every attempt is recorded on the notification. Email and the portal remain the default.',
  actions: [
    sget(
      'My channels',
      '/api/v1/b12/channels/me',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['student', 'trainer', 'admin'] },
    ),
    act(
      'set',
      'Add my phone',
      'PUT',
      '/api/v1/b12/channels/me',
      { type: 'kv', path: 'result' },
      {
        who: ['student', 'trainer', 'admin'],
        fields: [
          { name: 'phone', type: 'text', label: 'Phone in +254… format' },
          { name: 'sms', type: 'bool', label: 'Use SMS' },
          { name: 'whatsapp', type: 'bool', label: 'Use WhatsApp' },
        ],
      },
    ),
    act(
      'verify',
      'Confirm code',
      'POST',
      '/api/v1/b12/channels/me/verify',
      { type: 'kv', path: 'result' },
      {
        who: ['student', 'trainer', 'admin'],
        fields: [
          { name: 'channel', type: 'text', label: 'sms or whatsapp' },
          { name: 'code', type: 'text', label: '6-digit code' },
        ],
      },
    ),
    sget(
      'Channel settings',
      '/api/v1/b12/channels/config',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const C = () => ctx.db.t('b12_channel_contacts');
    const cfgKv = ctx.kit.cfg('extra-channels', { sms: { approved: false }, whatsapp: { approved: false } });
    const sent = () => ctx.db.t('b12_channel_log');
    const hash = (uid, ch, code) =>
      crypto
        .createHash('sha256')
        .update(`${uid}|${ch}|${code}|${ctx.cfg.secrets?.tokenSecret || ''}`)
        .digest('hex');
    const ready = ch => {
      const c = cfgKv.get()[ch];
      return !!c?.approved && need[ch].every(k => c[k]);
    };
    const deliver = async (ch, userId, text) => {
      const c = cfgKv.get()[ch];
      const ct = C().find(x => x.userId === userId);
      return adapters[ch](c, ct.phone, text);
    };
    const todayCount = userId =>
      sent().count(x => x.userId === userId && x.status === 'sent' && x.at > Date.now() - 86400000);
    ctx.jobs.handle('channel', async p => {
      const ct = C().find(x => x.userId === p.userId);
      if (!ct || !ct.verified?.[p.channel] || !ready(p.channel)) {
        if (p.notificationId) {
          const n = ctx.db.t('notifications').get(p.notificationId);
          if (n)
            ctx.db.t('notifications').update(n.id, { channels: { ...n.channels, [p.channel]: 'skipped' } });
        }
        return;
      }
      try {
        const out = await deliver(p.channel, p.userId, p.text);
        sent().insert({
          userId: p.userId,
          channel: p.channel,
          status: 'sent',
          at: Date.now(),
          notificationId: p.notificationId || null,
          kind: p.kind || 'notification',
        });
        if (p.notificationId) {
          const n = ctx.db.t('notifications').get(p.notificationId);
          if (n)
            ctx.db.t('notifications').update(n.id, { channels: { ...n.channels, [p.channel]: 'delivered' } });
        }
        return out;
      } catch (e) {
        sent().insert({
          userId: p.userId,
          channel: p.channel,
          status: 'failed',
          at: Date.now(),
          error: String(e.message).slice(0, 120),
          notificationId: p.notificationId || null,
        });
        if (p.notificationId) {
          const n = ctx.db.t('notifications').get(p.notificationId);
          if (n)
            ctx.db.t('notifications').update(n.id, { channels: { ...n.channels, [p.channel]: 'retrying' } });
        }
        throw e;
      }
    });
    ctx.bus.on('notification.created', ({ id, userId, type }) => {
      const ct = C().find(x => x.userId === userId);
      if (!ct) return;
      const n = ctx.db.t('notifications').get(id);
      if (!n) return;
      for (const ch of CH) {
        if (!ct.wants?.[ch] || !ct.verified?.[ch] || !ready(ch)) continue;
        if (todayCount(userId) >= DAILY_CAP) {
          ctx.db.t('notifications').update(id, { channels: { ...n.channels, [ch]: 'capped' } });
          continue;
        }
        const text = SENSITIVE.includes(type)
          ? 'MAU Business College Live Class: you have a new notification. Open the portal to view it.'
          : `MAU Business College Live Class: ${n.title}. ${n.body}`.slice(0, 300);
        ctx.db.t('notifications').update(id, { channels: { ...n.channels, [ch]: 'queued' } });
        ctx.jobs.enqueue('channel', { channel: ch, userId, notificationId: id, text });
      }
    });
    const mask = c => {
      const o = { ...c };
      for (const k of ['apiKey', 'accessToken']) if (o[k]) o[k] = '••••' + String(o[k]).slice(-3);
      return o;
    };
    ctx.route('GET', '/api/v1/b12/channels/config', { need: 'admin' }, () => {
      const c = cfgKv.get();
      return {
        result: {
          sms: mask(c.sms),
          whatsapp: mask(c.whatsapp),
          ready: { sms: ready('sms'), whatsapp: ready('whatsapp') },
        },
      };
    });
    ctx.route('PUT', '/api/v1/b12/channels/config', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        channel: 'enum:sms|whatsapp',
        approved: 'bool',
        baseUrl: 'str:8..200?',
        username: 'str:1..80?',
        apiKey: 'str:4..200?',
        sender: 'str:1..20?',
        phoneNumberId: 'str:1..60?',
        accessToken: 'str:4..400?',
        templateName: 'str:1..80?',
        language: 'str:2..10?',
      });
      const { channel, ...rest } = b;
      if (rest.baseUrl && !/^https?:\/\//.test(rest.baseUrl)) throw new ctx.HttpError(400, 'bad_base_url');
      const cur = cfgKv.get()[channel] || {};
      const next = { ...cur, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) };
      if (next.approved && !need[channel].every(k => next[k]))
        throw new ctx.HttpError(400, 'provider_settings_incomplete', { needed: need[channel] });
      cfgKv.set({ [channel]: next });
      ctx.log.audit(r, 'channel.config', { channel, approved: !!next.approved });
      return { result: { channel, approved: !!next.approved, ready: ready(channel) } };
    });
    const mine = u => {
      const c = C().find(x => x.userId === u.id);
      return {
        phone: c ? c.phone.replace(/\d(?=\d{3})/g, '•') : null,
        wants: c?.wants || { sms: false, whatsapp: false },
        verified: c?.verified || {},
        available: { sms: ready('sms'), whatsapp: ready('whatsapp') },
        sentToday: todayCount(u.id),
        dailyCap: DAILY_CAP,
      };
    };
    ctx.route('GET', '/api/v1/b12/channels/me', { need: 'any' }, r => ({ result: mine(r.user) }));
    ctx.route('PUT', '/api/v1/b12/channels/me', { need: 'any' }, async r => {
      const b = ctx.validate(r.body, { phone: 'str:8..20?', sms: 'bool?', whatsapp: 'bool?' });
      let c = C().find(x => x.userId === r.user.id);
      if (b.phone !== undefined) {
        if (!E164.test(b.phone))
          throw new ctx.HttpError(400, 'phone_must_be_e164', { example: '+254712345678' });
        if (!c || c.phone !== b.phone) {
          c = c
            ? C().update(c.id, { phone: b.phone, verified: {}, otp: null })
            : C().insert({
                userId: r.user.id,
                phone: b.phone,
                wants: { sms: false, whatsapp: false },
                verified: {},
                otp: null,
              });
        }
      }
      if (!c) throw new ctx.HttpError(400, 'add_a_phone_first');
      const wants = {
        ...c.wants,
        ...(b.sms !== undefined ? { sms: b.sms } : {}),
        ...(b.whatsapp !== undefined ? { whatsapp: b.whatsapp } : {}),
      };
      c = C().update(c.id, { wants });
      const pending = [];
      for (const ch of CH) {
        if (!wants[ch] || c.verified?.[ch]) continue;
        if (!ready(ch)) {
          pending.push({ channel: ch, state: 'not_approved_by_institution' });
          continue;
        }
        if ((c.otp?.[ch]?.sentAt || 0) > Date.now() - 60000) {
          pending.push({ channel: ch, state: 'code_recently_sent' });
          continue;
        }
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        try {
          await deliver(ch, r.user.id, `MAU Business College Live Class verification code: ${code}`);
          C().update(c.id, {
            otp: { ...(c.otp || {}), [ch]: { h: hash(r.user.id, ch, code), sentAt: Date.now(), tries: 0 } },
          });
          sent().insert({ userId: r.user.id, channel: ch, status: 'sent', at: Date.now(), kind: 'otp' });
          pending.push({ channel: ch, state: 'code_sent' });
        } catch (e) {
          pending.push({ channel: ch, state: 'provider_error' });
        }
      }
      ctx.log.audit(r, 'channel.contact_set', { sms: !!wants.sms, whatsapp: !!wants.whatsapp });
      return { result: { ...mine(r.user), pending } };
    });
    ctx.route('POST', '/api/v1/b12/channels/me/verify', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { channel: 'enum:sms|whatsapp', code: 'str:6..6' });
      const c = C().find(x => x.userId === r.user.id);
      const o = c?.otp?.[b.channel];
      if (!o) throw new ctx.HttpError(400, 'no_code_pending');
      if (Date.now() - o.sentAt > 600000) throw new ctx.HttpError(400, 'code_expired');
      if (o.tries >= 5) throw new ctx.HttpError(429, 'too_many_attempts');
      const okc = crypto.timingSafeEqual(Buffer.from(hash(r.user.id, b.channel, b.code)), Buffer.from(o.h));
      if (!okc) {
        C().update(c.id, { otp: { ...c.otp, [b.channel]: { ...o, tries: o.tries + 1 } } });
        throw new ctx.HttpError(400, 'wrong_code');
      }
      C().update(c.id, {
        verified: { ...(c.verified || {}), [b.channel]: Date.now() },
        otp: { ...c.otp, [b.channel]: null },
      });
      ctx.log.audit(r, 'channel.verified', { channel: b.channel });
      return { result: mine(r.user) };
    });
    ctx.route('DELETE', '/api/v1/b12/channels/me', { need: 'any' }, r => {
      const c = C().find(x => x.userId === r.user.id);
      if (c) C().remove(c.id);
      ctx.log.audit(r, 'channel.contact_removed', {});
      return { result: mine(r.user) };
    });
  },
});
