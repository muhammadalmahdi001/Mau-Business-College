// Status chips always carry an icon, a word and a colour; colour is never the only signal.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { statusOf } from '../core/format.js';

export function chip(word, tone = 'neutral', iconName = 'info') {
  return h('span', { class: ['chip', 'chip-' + tone] }, icon(iconName, { size: 15 }), word);
}

export function statusChip(key, overrideWord) {
  const s = statusOf(key);
  return chip(overrideWord || s.word, s.tone, s.icon);
}

export const covered = w => chip(w, 'covered', 'check');
export const waiting = w => chip(w, 'waiting', 'clock');
export const problem = w => chip(w, 'problem', 'alert');
export const infoChip = w => chip(w, 'info', 'info');
export const neutral = w => chip(w, 'neutral', 'info');
