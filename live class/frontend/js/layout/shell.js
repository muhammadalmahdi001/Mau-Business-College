// App shell: sidebar navigation (by role), top bar with search, notification drawer and account menu.
import { lt } from '../learn/i18n.js';
import '../learn/icons-extra.js';
import { h, clear, debounce, scope } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { brandLogo, COLLEGE_NAME, APP_NAME } from '../core/brand.js';
import { api } from '../core/api.js';
import { app, prefs } from '../core/state.js';
import { t } from '../core/i18n.js';
import { roleLabel, signOut } from '../core/session.js';
import { avatar } from '../ui/misc.js';
import { menuButton } from '../ui/menu.js';
import { openDrawer } from '../ui/drawer.js';
import { fmtDateTime, relative } from '../core/format.js';
import { poller } from '../core/poll.js';
import { toast } from '../ui/toast.js';
import { empty } from '../ui/empty.js';

export function navFor(me) {
  const role = me.role;
  const groups = [];
  groups.push({
    label: null,
    items: [
      { href: '/', icon: 'home', label: t('nav.home') },
      { href: '/schedule', icon: 'calendar', label: t('nav.schedule') },
    ],
  });
  if (role === 'student') {
    groups[0].items.push(
      { href: '/replays', icon: 'play', label: t('nav.replays') },
      { href: '/attendance', icon: 'check-circle', label: t('nav.attendance') },
      { href: '/results', icon: 'flag', label: t('nav.results') },
      { href: '/ready', icon: 'check', label: lt('Get ready') },
      { href: '/office-hours', icon: 'users', label: lt('Office hours') },
      { href: '/my-certificate', icon: 'award', label: lt('My certificate') },
    );
  } else if (role === 'trainer' || role === 'admin') {
    groups[0].items.push(
      { href: '/class/new', icon: 'plus', label: t('nav.newClass') },
      { href: '/replays', icon: 'play', label: t('nav.recordings') },
      { href: '/attendance', icon: 'check-circle', label: t('nav.attendanceReview') },
      { href: '/tools', icon: 'sliders', label: t('nav.tools') },
      { href: '/cohort-insights', icon: 'users', label: lt('Cohort insights') },
      { href: '/quiz-tools', icon: 'flag', label: lt('Quiz tools') },
      { href: '/report-library', icon: 'chart', label: lt('Report library') },
      { href: '/office-hours', icon: 'users', label: lt('Office hours') },
      { href: '/learning-support', icon: 'sliders', label: lt('Learning support') },
      { href: '/planning', icon: 'calendar', label: lt('Planning') },
      { href: '/repeat-class', icon: 'refresh', label: lt('Repeat a class') },
      { href: '/incident-desk', icon: 'alert', label: lt('Incident desk') },
    );
  }
  if (role === 'student') {
    groups.push({
      label: lt('Learning'),
      items: [
        { href: '/plan', icon: 'calendar', label: lt('Planner') },
        { href: '/notes', icon: 'pencil', label: lt('My notes') },
        { href: '/quizzes', icon: 'quiz', label: lt('Quizzes') },
        { href: '/flashcards', icon: 'layers', label: lt('Flashcards') },
        { href: '/glossary', icon: 'book', label: lt('Glossary') },
        { href: '/progress', icon: 'chart', label: lt('My progress') },
        { href: '/week', icon: 'trending', label: lt('My week') },
        { href: '/my-progress', icon: 'chart', label: lt('My progress') },
        { href: '/practice', icon: 'refresh', label: lt('Practise') },
        { href: '/comfort', icon: 'sliders', label: lt('Comfort settings') },
        { href: '/dates', icon: 'flag', label: lt('Key dates') },
        { href: '/study-timer', icon: 'clock', label: lt('Study timer') },
        { href: '/achievements', icon: 'award', label: lt('Achievements') },
      ],
    });
    groups.push({
      label: lt('Help and device'),
      items: [
        { href: '/start', icon: 'check-circle', label: lt('Getting started') },
        { href: '/fix', icon: 'bulb', label: lt('Fix a problem') },
        { href: '/connection', icon: 'signal', label: lt('Connection test') },
        { href: '/offline', icon: 'database', label: lt('Offline centre') },
        { href: '/my-data', icon: 'save', label: lt('My data') },
        { href: '/find', icon: 'search', label: lt('Find anything') },
        { href: '/accessibility', icon: 'eye', label: lt('Accessibility') },
        { href: '/preferences', icon: 'sliders', label: lt('Preferences') },
      ],
    });
  }
  groups.push({
    label: t('nav.you'),
    items: [
      { href: '/notifications', icon: 'bell', label: t('nav.notifications'), badge: 'unread' },
      { href: '/account', icon: 'user', label: t('nav.account') },
      { href: '/help', icon: 'info', label: t('nav.help') },
      { href: '/join', icon: 'key', label: t('nav.join') },
    ],
  });
  if (role === 'admin' || role === 'auditor') {
    const items = [];
    if (role === 'admin')
      items.push(
        { href: '/admin', icon: 'settings', label: t('nav.admin') },
        { href: '/reports', icon: 'chart', label: t('nav.reports') },
      );
    if (role === 'auditor')
      items.push({ href: '/report-library', icon: 'chart', label: lt('Report library') });
    if (role === 'auditor') items.push({ href: '/audit', icon: 'shield', label: t('nav.audit') });
    groups.push({ label: role === 'admin' ? t('nav.admin') : t('nav.audit'), items });
  }
  return groups;
}

export function buildShell(me, { onSignedOut }) {
  const view = scope();
  const sidebar = h('aside', { class: 'sidebar', id: 'sidebar', 'aria-label': lt('Main') });
  const scrim = h('div', { class: 'scrim', onclick: () => closeNav() });
  const outlet = h('main', { id: 'main', class: 'content', tabindex: '-1' });
  const nav = h('nav', { class: 'nav', 'aria-label': lt('Sections') });
  const badges = new Map();

  for (const g of navFor(me)) {
    if (g.label) nav.append(h('div', { class: 'nav-group-label' }, g.label));
    for (const it of g.items) {
      const a = h(
        'a',
        { href: '#' + it.href, 'data-href': it.href, onclick: () => closeNav() },
        icon(it.icon),
        h('span', {}, it.label),
      );
      if (it.badge) {
        const b = h('span', { class: 'nav-badge', hidden: true });
        a.append(b);
        badges.set(it.badge, b);
      }
      nav.append(a);
    }
  }

  const themeIcon = () => (prefs.get().theme === 'dark' ? 'sun' : 'moon');
  const themeBtn = h('button', {
    type: 'button',
    class: 'btn btn-secondary btn-small btn-block',
    onclick: () => prefs.set({ theme: prefs.get().theme === 'dark' ? 'light' : 'dark' }),
  });
  const textBtn = h('button', {
    type: 'button',
    class: 'btn btn-secondary btn-small btn-block',
    onclick: () => prefs.set({ text: prefs.get().text === 'large' ? 'normal' : 'large' }),
  });
  const paintFoot = () => {
    const p = prefs.get();
    themeBtn.replaceChildren(
      icon(themeIcon()),
      h('span', {}, p.theme === 'dark' ? lt('Use light theme') : lt('Use dark theme')),
    );
    textBtn.replaceChildren(
      icon('text'),
      h('span', {}, p.text === 'large' ? lt('Use normal text') : lt('Use larger text')),
    );
  };
  paintFoot();
  view.add(prefs.subscribe(paintFoot));

  sidebar.append(
    h(
      'a',
      { class: 'brand', href: '#/', 'aria-label': `${COLLEGE_NAME} ${lt(APP_NAME)}` },
      brandLogo(),
      h('span', { class: 'brand-name' }, COLLEGE_NAME, h('small', {}, lt(APP_NAME))),
    ),
    nav,
    h(
      'div',
      { class: 'sidebar-foot' },
      themeBtn,
      textBtn,
      h('p', { class: 'foot-note' }, `${COLLEGE_NAME} · ${lt('Skills for a Better Future')}`),
    ),
  );

  function openNav() {
    sidebar.classList.add('is-open');
    scrim.classList.add('is-open');
  }
  function closeNav() {
    sidebar.classList.remove('is-open');
    scrim.classList.remove('is-open');
  }

  // ---- search: classes you can see, plus pages
  const searchBox = h('input', {
    class: 'input',
    type: 'search',
    placeholder: lt('Search classes and pages'),
    'aria-label': lt('Search classes and pages'),
    autocomplete: 'off',
  });
  const results = h('div', { class: 'search-results', hidden: true, role: 'listbox' });
  let sessions = null;
  async function loadSessions() {
    if (sessions) return sessions;
    try {
      sessions = (await api.get('/api/v1/b3/lookup/sessions')).items || [];
    } catch {
      sessions = [];
    }
    return sessions;
  }
  const pages = navFor(me)
    .flatMap(g => g.items)
    .map(i => ({ label: i.label, href: i.href, sub: lt('Page') }));
  const runSearch = debounce(async () => {
    const q = searchBox.value.trim().toLowerCase();
    if (!q) {
      results.hidden = true;
      return;
    }
    const cls = (await loadSessions())
      .filter(s => s.label.toLowerCase().includes(q))
      .slice(0, 6)
      .map(s => ({ label: s.label, href: '/classes/' + s.value, sub: lt('Class') }));
    const pg = pages.filter(p => p.label.toLowerCase().includes(q)).slice(0, 4);
    const all = [...cls, ...pg];
    clear(results);
    if (!all.length)
      results.append(
        h(
          'div',
          { class: 'sub', style: { padding: '12px' } },
          lt('No match. Try part of a class title or a page name.'),
        ),
      );
    for (const r of all)
      results.append(
        h(
          'a',
          {
            href: '#' + r.href,
            role: 'option',
            onclick: () => {
              results.hidden = true;
              searchBox.value = '';
            },
          },
          h('div', {}, r.label),
          h('div', { class: 'sub' }, r.sub),
        ),
      );
    results.hidden = false;
  }, 200);
  searchBox.addEventListener('input', runSearch);
  searchBox.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      results.hidden = true;
      searchBox.blur();
    }
  });
  view.listen(document, 'click', e => {
    if (!e.target.closest('.search')) results.hidden = true;
  });
  view.listen(document, 'keydown', e => {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) {
      e.preventDefault();
      searchBox.focus();
    }
  });

  // ---- notifications bell
  const count = h('span', { class: 'bell-count', hidden: true });
  const bell = h(
    'button',
    { type: 'button', class: 'btn btn-icon bell', 'aria-label': lt('Notifications'), onclick: openBell },
    icon('bell'),
    count,
  );
  function paintUnread(n) {
    count.hidden = !n;
    count.textContent = n > 99 ? '99+' : String(n);
    bell.setAttribute('aria-label', n ? `Notifications, ${n} unread` : 'Notifications');
    for (const b of badges.values()) {
      b.hidden = !n;
      b.textContent = n;
    }
  }
  view.add(app.subscribe(s => paintUnread(s.unread || 0)));
  const unreadPoll = poller(async () => {
    const r = await api.get('/api/v1/notifications');
    app.set({ unread: r.unread || 0 });
  }, 45000);
  view.add(() => unreadPoll.stop());

  async function openBell() {
    const body = h('div', {}, h('p', { class: 'muted' }, lt('Loading…')));
    const d = openDrawer({ title: lt('Notifications'), body });
    try {
      const r = await api.get('/api/v1/notifications');
      clear(body);
      if (!r.notifications.length)
        body.append(
          empty({
            icon: 'bell',
            title: lt('You are up to date'),
            text: lt('Class reminders and decisions about your attendance will appear here.'),
          }),
        );
      else
        body.append(
          h(
            'ul',
            { class: 'rows' },
            r.notifications
              .slice(0, 25)
              .map(n =>
                h(
                  'li',
                  {},
                  h('span', { class: 'icon-bubble ' + (n.readAt ? '' : 'amber') }, icon('bell')),
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, n.title),
                    h('div', { class: 'sub' }, n.body),
                    h('div', { class: 'sub' }, relative(n.createdAt)),
                  ),
                ),
              ),
          ),
          h(
            'p',
            {},
            h('a', { href: '#/notifications', onclick: () => d.close() }, lt('See all notifications')),
          ),
        );
      await api.post('/api/v1/notifications/read').catch(() => {});
      app.set({ unread: 0 });
    } catch (e) {
      clear(body).append(h('p', {}, e.plain));
    }
  }

  const userMenu = menuButton({
    label: me.name,
    kind: 'text',
    iconName: 'user',
    align: 'right',
    small: false,
    items: [
      {
        label: t('nav.account'),
        icon: 'user',
        run: () => {
          location.hash = '#/account';
        },
      },
      {
        label: t('nav.help'),
        icon: 'info',
        run: () => {
          location.hash = '#/help';
        },
      },
      { separator: true },
      {
        label: lt('Sign out'),
        icon: 'logout',
        run: async () => {
          await signOut();
          onSignedOut();
        },
      },
    ],
  });
  userMenu.firstChild.replaceChildren(
    avatar(me.name, true),
    h(
      'span',
      { class: 'who-text' },
      h('div', { class: 'who-name' }, me.name),
      h('div', { class: 'who-role' }, roleLabel(me.role)),
    ),
  );
  userMenu.firstChild.className = 'who';

  // Where you are, shown in the top bar like the main portal: "Learning › My notes".
  const where = h('p', { class: 'where', 'data-testid': 'portal-location' });
  const groupOf = new Map();
  for (const g of navFor(me))
    for (const it of g.items)
      if (!groupOf.has(it.href)) groupOf.set(it.href, { group: g.label, page: it.label });
  function paintWhere(path) {
    let hit = null;
    for (const [href, v] of groupOf) {
      const on = href === '/' ? path === '/' : path === href || path.startsWith(href + '/');
      if (on && (!hit || href.length > hit.href.length)) hit = { href, ...v };
    }
    if (!hit) return where.replaceChildren(h('span', { class: 'grp' }, `${lt('Welcome back')}, ${me.name}`));
    where.replaceChildren(
      ...(hit.group
        ? [h('span', { class: 'grp' }, hit.group), h('span', { class: 'sep', 'aria-hidden': 'true' }, '›')]
        : []),
      h('span', { class: 'pg' }, hit.page),
    );
  }

  const topbar = h(
    'header',
    { class: 'topbar' },
    h(
      'button',
      { type: 'button', class: 'btn btn-icon mobile-bar', 'aria-label': lt('Open menu'), onclick: openNav },
      icon('menu'),
    ),
    where,
    h('div', { class: 'search', role: 'search' }, icon('search'), searchBox, results),
    h('div', { class: 'topbar-right' }, bell, userMenu),
  );

  const root = h(
    'div',
    { class: 'app-shell' },
    sidebar,
    scrim,
    h('div', { class: 'main-col' }, topbar, outlet),
  );

  function setActive(path) {
    paintWhere(path);
    for (const a of nav.querySelectorAll('a')) {
      const href = a.dataset.href;
      const on = href === '/' ? path === '/' : path === href || path.startsWith(href + '/');
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  }
  return { root, outlet, setActive, dispose: () => view.dispose() };
}
