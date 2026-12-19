// Small presentational pieces: stat tiles, avatar, page header, card wrapper, icon bubble.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { initials } from '../core/format.js';

export const avatar = (name, small = false) =>
  h('span', { class: ['avatar', small && 'sm'], 'aria-hidden': 'true' }, initials(name));

export function stat(label, value, sub) {
  return h(
    'div',
    { class: 'stat' },
    h('div', { class: 'stat-label' }, label),
    h('div', { class: 'stat-value' }, value ?? '—'),
    sub ? h('div', { class: 'stat-sub' }, sub) : null,
  );
}

export function card(title, body, { actions, className = '', headingLevel = 'h2' } = {}) {
  return h(
    'section',
    { class: ['card', className] },
    title || actions
      ? h('div', { class: 'card-head' }, title ? h(headingLevel, {}, title) : null, actions || null)
      : null,
    body,
  );
}

export function pageHead({ title, lede, actions, crumbs }) {
  return h(
    'header',
    { class: 'page-head' },
    h(
      'div',
      {},
      crumbs
        ? h(
            'nav',
            { class: 'crumbs', 'aria-label': 'Breadcrumb' },
            crumbs.map((c, i) => [
              i ? icon('chevron-right', { size: 14 }) : null,
              c.href ? h('a', { href: c.href }, c.label) : h('span', {}, c.label),
            ]),
          )
        : null,
      h('h1', {}, title),
      lede ? h('p', { class: 'lede' }, lede) : null,
    ),
    actions ? h('div', { class: 'actions' }, actions) : null,
  );
}

export const bubble = (name, tone = '') => h('span', { class: ['icon-bubble', tone] }, icon(name));
export const rowsOf = items => h('ul', { class: 'rows' }, items);
export const pills = items => h('div', { class: 'pill-list' }, items);
