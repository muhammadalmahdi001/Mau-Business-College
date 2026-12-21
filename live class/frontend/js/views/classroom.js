// The classroom. Flow: access check, pre-join (devices, notice, name), waiting room or waitlist,
// then the live room: stage, control bar and a tabbed side panel, all driven by the class event stream.
import { h, mount, clear, announce, scope as makeScope } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import { prefs } from '../core/state.js';
import { relationInfo } from '../core/session.js';
import { fmtDateTime, fmtRange, relative } from '../core/format.js';
import { statusChip, chip } from '../ui/chip.js';
import { button, actionButton } from '../ui/button.js';
import { banner } from '../ui/banner.js';
import { card } from '../ui/misc.js';
import { textField, checkField } from '../ui/field.js';
import { tabs } from '../ui/tabs.js';
import { loading, errorBox, empty } from '../ui/empty.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { runDeviceTest } from '../room/device-test.js';
import { buildControls } from '../room/controls.js';
import stage from '../room/stage.js';
import people from '../room/people.js';
import chat from '../room/chat.js';
import engage from '../room/engage.js';
import polls from '../room/polls.js';
import quiz from '../room/quiz.js';
import board from '../room/board.js';
import materials from '../room/materials.js';
import labs from '../room/labs.js';
import agenda from '../room/agenda.js';
import attendancePanel from '../room/attendance-panel.js';
import recording from '../room/recording.js';
import helpPanel from '../room/help-panel.js';
import settings from '../room/settings.js';
import insights from '../room/insights.js';
import smart from '../room/smart.js';
import captions from '../room/captions.js';
import captionConsole from '../room/caption-console.js';
import classQuizReview from '../room/class-quiz-review.js';
import supportNets from '../room/support-nets.js';
import learnerNotes from '../room/learner-notes.js';
import classNotes from '../room/class-notes.js';
import myRubrics from '../room/my-rubrics.js';
import peerReview from '../room/peer-review.js';
import mobileDock from '../room/mobile-dock.js';

import { buildStatus } from '../room/status.js';

import { lt } from '../learn/i18n.js';
export default async function classroom({ root, me, params, scope, navigate }) {
  const sid = params.sid;
  const S = `/api/v1/sessions/${sid}`;
  const life = makeScope();
  scope.add(() => life.dispose());
  const listeners = {};
  const c = {
    api,
    sid,
    me,
    shared: {},
    devices: {},
    externalControls: true,
    on: (t, f) => {
      (listeners[t] ||= []).push(f);
    },
    emit: (t, d) =>
      (listeners[t] || []).forEach(f => {
        try {
          f(d);
        } catch (e) {
          console.error('listener', t, e);
        }
      }),
  };
  c.toast = toast;
  const stageHost = h('div');
  root.append(stageHost);
  mount(stageHost, loading(lt('Opening the class')));

  let acc, info;
  try {
    acc = await api.get(`${S}/access`);
    if (!acc.allowed) {
      mount(
        stageHost,
        card(
          lt('You cannot join this class'),
          h(
            'div',
            { class: 'stack' },
            h('p', {}, acc.explanation),
            h('p', { class: 'muted small' }, 'Reason: ' + acc.reason),
            h('a', { class: 'btn btn-primary', href: '#/' }, lt('Back to home')),
          ),
        ),
      );
      return {};
    }
    info = await api.get(S);
  } catch (e) {
    mount(
      stageHost,
      errorBox(e, () => navigate('/class/' + sid, { replace: true })),
    );
    return {};
  }

  c.rel = acc.relation;
  const R = relationInfo(c.rel);
  c.isStaff = R.staff;
  c.session = info.session;
  c.cls = info.class;
  document.title = info.class.title + ' · Live class';

  if (info.session.status === 'ended' || info.session.status === 'cancelled') {
    mount(
      stageHost,
      card(
        info.class.title,
        h(
          'div',
          { class: 'stack' },
          banner(
            info.session.status === 'ended' ? 'info' : 'problem',
            info.session.status === 'ended' ? lt('This class has ended') : lt('This class was cancelled'),
            null,
          ),
          h(
            'a',
            { class: 'btn btn-primary', href: `#/classes/${sid}/summary` },
            lt('Open the class summary'),
          ),
        ),
      ),
    );
    return {};
  }

  const header = () =>
    h(
      'div',
      { class: 'room-head' },
      h('h1', {}, info.class.title),
      statusChip(c.session.status),
      c.session.official
        ? statusChip('approved', 'On the timetable')
        : statusChip('provisional', 'Timetable not confirmed'),
      h('span', { class: 'muted' }, `${fmtDateTime(c.session.plannedStart)} · ${info.class.cohortId}`),
    );

  // ---------- pre-join
  function preJoin() {
    const test = runDeviceTest({ scope: life, allowAudioOnly: !!c.cls.policy.audioOnlyAllowed });
    const name = textField(lt('Name shown to others'), {
      placeholder: me.name,
      hint: lt('Must include your first name. Leave empty to use your account name.'),
      maxlength: 40,
    });
    const noticeBox = h('div');
    const ack = checkField(lt('I have read the recording notice'), {});
    const msg = h('div');
    const showNotice = text =>
      mount(
        noticeBox,
        h(
          'div',
          { class: 'notice-box stack' },
          h('h3', {}, lt('This class is recorded')),
          h('p', {}, text || lt('The class is recorded for learners who cannot attend.')),
          ack.el,
          h('p', { class: 'small' }, lt('Tick the box to join.')),
        ),
      );
    if (c.cls.policy.recording !== 'off')
      c.api
        .get(`${S}/recording/notice`)
        .then(n => showNotice(n.text))
        .catch(() => {});
    const join = async () => {
      mount(msg);
      const d = test.state();
      c.devices = { micId: d.micId, camId: d.camId, audioOnly: d.audioOnly };
      let r;
      try {
        r = await api.post(`${S}/join`, {
          displayName: name.value() || undefined,
          ackRecording: ack.value() || undefined,
        });
      } catch (e) {
        if (e.status === 428) {
          showNotice(e.data.notice?.text);
          return;
        }
        if (e.status === 409 && e.message === 'session_full') {
          waitlist();
          return;
        }
        mount(msg, banner('problem', lt('You could not join'), e.plain));
        return;
      }
      test.release();
      if (r.state === 'waiting') return waiting();
      enter();
    };
    mount(
      stageHost,
      header(),
      h('div', { style: { height: '16px' } }),
      card(
        lt('Check your set-up, then join'),
        h(
          'div',
          { class: 'stack' },
          c.session.status === 'scheduled' && !c.isStaff
            ? banner(
                'info',
                lt('The trainer has not started yet'),
                lt('You can join early to test your devices. The class begins when the trainer starts it.'),
              )
            : null,
          test.el,
          name.el,
          noticeBox,
          msg,
          h(
            'div',
            { class: 'row' },
            actionButton('Join the class', join, { kind: 'primary', icon: 'video' }),
            h('a', { class: 'btn btn-tertiary', href: `#/classes/${sid}` }, lt('Back to class details')),
            c.cls.policy.audioOnlyAllowed ? null : null,
          ),
        ),
        { headingLevel: 'h2' },
      ),
    );
    life.add(() => test.stop());
  }

  function waitlist() {
    const status = h(
      'p',
      { role: 'status' },
      lt(
        'The class is full. You can join the waiting list. When a seat frees up you are admitted automatically.',
      ),
    );
    const btn = actionButton(
      'Join the waiting list',
      async () => {
        const r = await api.post(`${S}/waitlist/join`);
        status.textContent = lt('You are number {a} of {b} on the waiting list. Keep this page open.', {
          a: r.position,
          b: r.size,
        });
        btn.disabled = true;
        life.interval(async () => {
          try {
            const m = await api.get(`${S}/waitlist/me`);
            if (!m.queued) {
              location.reload();
            } else
              status.textContent = lt('You are number {a} of {b} on the waiting list. Keep this page open.', {
                a: m.position,
                b: m.size,
              });
          } catch {
            /* try again next time */
          }
        }, 4000);
      },
      { kind: 'primary', icon: 'clock' },
    );
    mount(
      stageHost,
      header(),
      card(
        lt('The class is full'),
        h(
          'div',
          { class: 'stack' },
          status,
          h(
            'div',
            { class: 'row' },
            btn,
            button(lt('Leave the waiting list'), {
              kind: 'tertiary',
              onclick: async () => {
                await api.post(`${S}/waitlist/leave`).catch(() => {});
                navigate('/');
              },
            }),
          ),
        ),
      ),
    );
  }

  function waiting() {
    mount(
      stageHost,
      header(),
      card(
        lt('Waiting room'),
        h(
          'div',
          { class: 'stack' },
          banner(
            'waiting',
            lt('The trainer will admit you shortly'),
            lt('You are not counted in the class yet. This page updates by itself.'),
          ),
          button(lt('Leave'), {
            onclick: async () => {
              await api.post(`${S}/leave`).catch(() => {});
              navigate('/');
            },
          }),
        ),
      ),
    );
    const stop = api.stream(
      sid,
      (t, d) => {
        if (t === 'admission.decision') {
          if (d.decision === 'admitted') {
            toast(lt('You were admitted.'), { tone: 'success' });
            location.reload();
          } else
            mount(
              stageHost,
              header(),
              card(
                lt('Not admitted'),
                banner('problem', lt('The trainer did not admit you'), d.reason || ''),
              ),
            );
        }
      },
      () => {},
    );
    life.add(stop);
  }

  // ---------- the live room
  function enter() {
    const status = h('span', { class: 'muted', 'aria-live': 'polite' }, lt('Connecting…'));
    const banners = h('div');
    const stageMod = stage(c);
    c.stageMod = stageMod;
    const statusBar = buildStatus(c);
    const controls = buildControls(c, { onLeave: leave, onLifecycle: lifecycle });
    const modules = [
      people,
      chat,
      captions,
      captionConsole,
      classQuizReview,
      supportNets,
      engage,
      polls,
      quiz,
      board,
      materials,
      labs,
      agenda,
      learnerNotes,
      classNotes,
      myRubrics,
      peerReview,
      attendancePanel,
      recording,
      helpPanel,
      c.isStaff ? settings : null,
      c.isStaff ? insights : null,
      smart,
      mobileDock,
    ].filter(Boolean);
    const panels = modules
      .map(m => {
        try {
          return m(c);
        } catch (e) {
          console.error(e);
          return { id: 'x', title: lt('Error'), el: h('p', {}, 'This tab failed to load: ' + e.message) };
        }
      })
      .filter(Boolean);
    const rec = panels.find(p => p.banner);
    const tabList = panels.filter(p => p.el).map(p => ({ id: p.id, label: p.title }));
    const body = h('div', { class: 'side-body', role: 'tabpanel', id: 'room-panel', tabindex: 0 });
    let current = null;
    const t = tabs(tabList, {
      selected: prefs.get().sidePanel,
      label: lt('Class tools'),
      idPrefix: 'room',
      onselect: id => show(id),
    });
    c.tabs = t;
    function show(id) {
      const p = panels.find(x => x.id === id) || panels[0];
      current?.hidden?.();
      current = p;
      mount(body, p.el);
      p.shown?.();
      t.setCount(p.id, 0);
      prefs.set({ sidePanel: p.id });
    }
    c.showTab = id => {
      t.select(id);
    };
    c.badge = (id, n) => {
      if (current?.id !== id) t.setCount(id, n);
    };

    const lead = h(
      'div',
      { class: 'room-head' },
      h('h1', {}, c.cls.title),
      h('span', { id: 'session-state' }, statusChip(c.session.status)),
      c.session.official
        ? statusChip('approved', 'On the timetable')
        : statusChip('provisional', 'Timetable not confirmed'),
      statusBar.conn,
      status,
    );
    const side = h('aside', { class: 'room-side', 'aria-label': lt('Class tools') }, t.el, body);
    mount(
      stageHost,
      h(
        'div',
        { class: 'room-page' },
        lead,
        statusBar.strip,
        banners,
        h(
          'div',
          { class: 'room-layout' },
          h('div', { class: 'room-main' }, stageMod.el, controls.el, rec?.banner || null),
          side,
        ),
      ),
    );
    show(t.current());

    // stream
    const paintState = s => {
      c.session.status = s;
      mount(lead.querySelector('#session-state'), statusChip(s));
      controls.refresh?.();
    };
    c.on('session.state', d => {
      paintState(d.status);
      announce('Class ' + d.status);
    });
    c.on('session.ended', () => {
      toast(lt('The class has ended.'));
      setTimeout(() => navigate(`/classes/${sid}/summary`), 1800);
    });
    c.on('chat.message', d => {
      const m = d.message || d;
      if (m.kind === 'announce') toast(m.text, { ms: 9000 });
    });
    c.on('kicked', d => {
      toast('You were disconnected: ' + (d.reason || 'another device joined'), { tone: 'error' });
      stop();
      if (d.reason !== 'replaced_by_new_device') navigate('/');
    });
    const stop = api.stream(
      sid,
      (ev, d) => c.emit(ev, d),
      s => {
        status.textContent =
          s === 'connected' ? lt('Connected') : lt('Reconnecting. Your seat is held for a short time.');
        mount(
          banners,
          s === 'connected'
            ? null
            : banner(
                'waiting',
                lt('Connection lost'),
                lt('We are reconnecting. Your seat is held for a short time.'),
              ),
        );
        announce(status.textContent);
        c.emit('stream.' + s, {});
      },
    );
    life.add(stop);
    life.add(() => {
      c.shared.stopMedia?.();
    });
    life.listen(window, 'beforeunload', () => {
      stop();
    });

    // keyboard shortcuts, never while typing
    life.listen(document, 'keydown', e => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || e.ctrlKey || e.metaKey || e.altKey)
        return;
      const m = c.shared.media;
      if (e.key === 'm') m?.setMic(!m.micOn());
      else if (e.key === 'v') m?.setCam(!m.camOn());
      else if (e.key === 'h') c.emit('shortcut.hand');
      else if (e.key === 'c') c.showTab('chat');
    });

    statusBar.start();
    life.add(() => statusBar.stop());
    panels.forEach(p => p.start?.());
    stageMod.start?.();
    life.add(() => panels.forEach(p => p.stop?.()));
  }

  async function lifecycle(action) {
    if (
      action === 'end' &&
      !(await confirmDialog({
        title: lt('End the class for everyone?'),
        text: lt('Everyone is disconnected and attendance is worked out. This cannot be undone.'),
        confirmLabel: 'End the class',
        cancelLabel: 'Keep teaching',
        danger: true,
      }))
    )
      return;
    await api.post(`${S}/${action}`);
  }

  async function leave() {
    if (
      !(await confirmDialog({
        title: lt('Leave the class?'),
        text: c.isStaff
          ? lt('The class carries on for everyone else. Use End class if you are finished.')
          : lt('You can come back while the class is open. Your seat is held for a short time.'),
        confirmLabel: 'Leave the class',
        cancelLabel: 'Stay',
      }))
    )
      return;
    await api.post(`${S}/leave`).catch(() => {});
    navigate('/');
  }

  // Already a member (page reload during a live class)? Go straight in.
  try {
    const r = await api.post(`${S}/reconnect`);
    const roster = await api.get(`${S}/roster`);
    if (r && roster.roster.some(m => m.userId === me.id)) {
      c.devices = {};
      enter();
      return {};
    }
    if (r) {
      waiting();
      return {};
    }
  } catch {
    /* not a member yet: show pre-join */
  }
  preJoin();
  return {};
}
