// Study timer: focus rounds with short breaks, a log kept on the device, a weekly goal kept on the account, and a
// bar for each day of the week. Leaving the page records the minutes already focused.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead, card } from '../../ui/misc.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { selectField, checkField } from '../../ui/field.js';
import { barChart } from '../../ui/charts.js';
import { formDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { ZONE, safeStorage, metric, ring } from '../../learn/common.js';
import { notificationState } from '../../learn/reminder-runtime.js';
import { fmtDayLabel, fmtClock } from '../../learn/lib/time.js';
import {
  LOG_KEY,
  createTimer,
  cleanPlan,
  parseLog,
  addEntry,
  removeEntry,
  weekEntries,
  totalMinutes,
  dailyMinutes,
  studyStreak,
  goalProgress,
  fmtMinutes,
  dayLetters,
  byTopic,
} from '../../learn/lib/study-log.js';

const PLAN_KEY = 'lc_study_plan_v1';
const PHASE_WORD = { work: 'Focus', short: 'Short break', long: 'Long break' };

function beep() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = 'sine';
    o.frequency.value = 660;
    g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.9);
    o.connect(g).connect(ac.destination);
    o.start();
    o.stop(ac.currentTime + 1);
    setTimeout(() => ac.close(), 1500);
  } catch {
    /* no audio available */
  }
}

const clock = ms => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export default async function studyTimer({ root, scope }) {
  const store = safeStorage();
  const body = h('div', { class: 'stack' });
  root.append(
    pageHead({
      title: lt('Study timer'),
      lede: lt('Short focused rounds with breaks. Your study time stays on this device.'),
    }),
    body,
  );
  if (!store)
    return mount(
      body,
      banner(
        'waiting',
        lt('Storage is switched off'),
        lt('The timer works, but your study log cannot be kept without browser storage.'),
      ),
    );

  let log = parseLog(store.getItem(LOG_KEY));
  let plan = cleanPlan(JSON.parse(store.getItem(PLAN_KEY) || '{}'));
  let timer = createTimer(plan);
  let topic = lt('General');
  let sound = true;
  let goal = null;
  let recent = [];
  const saveLog = () => store.setItem(LOG_KEY, JSON.stringify(log));
  const record = minutes => {
    if (minutes < 1) return;
    log = addEntry(log, { at: Date.now(), minutes, topic });
    saveLog();
    drawWeek();
  };

  const face = h('div', { class: 'tm-face', role: 'timer', 'aria-live': 'off' });
  const phaseLabel = h('div', { class: 'tm-phase' });
  const ringBox = h('div', { class: 'tm-ring' });
  const controls = h('div', { class: 'row wrap tm-controls' });
  const weekBox = h('div', { class: 'stack' });
  const logBox = h('div', { class: 'stack' });

  const drawFace = () => {
    const now = Date.now();
    const st = timer.state();
    face.textContent = clock(timer.remainingMs(now));
    phaseLabel.textContent = `${lt(PHASE_WORD[st.phase])} · ${lt('Round {n} of {t}', { n: st.round, t: st.rounds })}`;
    mount(
      ringBox,
      ring(timer.progress(now) * 100, {
        size: 220,
        stroke: 12,
        tone: st.phase === 'work' ? 'green' : 'amber-deep',
        label: phaseLabel.textContent,
      }),
      face,
    );
    document.title = st.running
      ? `${clock(timer.remainingMs(now))} · ${lt(PHASE_WORD[st.phase])}`
      : document.title.replace(/^\d\d:\d\d · [^·]+/, '').trim() || document.title;
  };

  const drawControls = () => {
    const st = timer.state();
    mount(
      controls,
      st.running
        ? button(lt('Pause'), {
            icon: 'pause',
            onclick: () => {
              timer.pause(Date.now());
              drawControls();
              drawFace();
            },
          })
        : button(
            timer.pendingWorkMin(Date.now()) || timer.progress(Date.now()) > 0 ? lt('Resume') : lt('Start'),
            {
              kind: 'primary',
              icon: 'play',
              onclick: () => {
                timer.start(Date.now());
                drawControls();
              },
            },
          ),
      button(lt('Skip'), { icon: 'forward', onclick: () => end(timer.skip(Date.now())) }),
      button(lt('Reset'), {
        kind: 'tertiary',
        icon: 'refresh',
        onclick: () => {
          record(timer.takePendingWorkMin(Date.now()));
          timer.reset();
          drawControls();
          drawFace();
        },
      }),
    );
  };

  function end(r) {
    if (!r) return;
    if (r.finished === 'work') record(r.workMinutes);
    if (sound) beep();
    const msg =
      r.next === 'work'
        ? lt('Break over. Back to focus.')
        : r.next === 'long'
          ? lt('Well done. Take a long break.')
          : lt('Round done. Take a short break.');
    if (notificationState() === 'granted' && document.hidden) {
      try {
        new Notification(lt('Study timer'), { body: msg });
      } catch {
        /* shown in the page instead */
      }
    }
    toast(msg, { tone: 'success' });
    drawControls();
    drawFace();
  }

  function drawWeek() {
    const now = Date.now();
    const week = weekEntries(log, now, ZONE);
    const total = totalMinutes(week);
    const gp = goalProgress(total, goal);
    const days = dailyMinutes(log, now, ZONE);
    const streak = studyStreak(log, now, ZONE);
    mount(
      weekBox,
      h(
        'div',
        { class: 'metrics' },
        metric(lt('This week'), fmtMinutes(total), { iconName: 'clock' }),
        metric(lt('Study streak'), lt('{n} days', { n: streak }), {
          iconName: 'flame',
          hint: lt('At least 10 minutes a day'),
        }),
        metric(lt('Weekly goal'), goal ? `${gp.pct}%` : '—', {
          iconName: 'target',
          hint: goal
            ? gp.met
              ? lt('Goal met')
              : lt('{m} to go', { m: fmtMinutes(gp.left) })
            : lt('Not set'),
        }),
      ),
      card(
        lt('Each day'),
        h(
          'div',
          { class: 'stack-sm' },
          barChart(
            days.map(d => ({ label: dayLetters[d.wd], value: d.minutes })),
            { valueFormat: v => `${v} min`, height: 140 },
          ),
          h(
            'div',
            { class: 'row wrap between' },
            h(
              'span',
              { class: 'small muted' },
              byTopic(week)
                .slice(0, 3)
                .map(t => `${t.topic} ${fmtMinutes(t.minutes)}`)
                .join(' · ') || lt('Nothing logged yet this week.'),
            ),
            button(goal ? lt('Change goal') : lt('Set a weekly goal'), {
              small: true,
              icon: 'target',
              onclick: setGoal,
            }),
          ),
        ),
      ),
    );
    mount(
      logBox,
      card(
        lt('Recent sessions'),
        week.length
          ? h(
              'ul',
              { class: 'rows' },
              [...week]
                .reverse()
                .slice(0, 8)
                .map(e =>
                  h(
                    'li',
                    {},
                    h('span', { class: 'icon-bubble' }, icon('book')),
                    h(
                      'div',
                      { class: 'grow' },
                      h('div', { class: 'title' }, e.topic || lt('General')),
                      h(
                        'div',
                        { class: 'sub' },
                        `${fmtDayLabel(e.at, ZONE)} ${fmtClock(e.at, ZONE)} · ${fmtMinutes(e.minutes)}`,
                      ),
                    ),
                    button('', {
                      kind: 'icon',
                      icon: 'trash',
                      ariaLabel: lt('Delete this session'),
                      onclick: () => {
                        log = removeEntry(log, e.id);
                        saveLog();
                        drawWeek();
                      },
                    }),
                  ),
                ),
            )
          : h('p', { class: 'muted' }, lt('Finish a focus round to see it here.')),
        {
          actions: button(lt('Add time by hand'), {
            small: true,
            kind: 'tertiary',
            icon: 'plus',
            onclick: addByHand,
          }),
        },
      ),
    );
  }

  async function setGoal() {
    const v = await formDialog({
      title: lt('Weekly study goal'),
      text: lt('Pick an amount you can keep up. You can change it any time.'),
      fields: [
        {
          name: 'hours',
          label: lt('Hours per week'),
          type: 'number',
          required: true,
          value: goal ? String(Math.round(goal / 6) / 10) : '3',
        },
      ],
      submitLabel: lt('Save goal'),
    });
    if (!v) return;
    const minutes = Math.round(parseFloat(v.hours) * 60);
    if (!Number.isFinite(minutes) || minutes < 10 || minutes > 5000)
      return toast(lt('Choose between 10 minutes and 80 hours.'), { tone: 'error' });
    try {
      const r = await api.put('/api/v1/learner/goals', { goals: { studyMinutes: minutes } });
      goal = r.goals.studyMinutes;
      toast(lt('Goal saved.'), { tone: 'success' });
      drawWeek();
    } catch (e) {
      toast(e.plain || lt('Could not save the goal.'), { tone: 'error' });
    }
  }

  async function addByHand() {
    const v = await formDialog({
      title: lt('Add study time'),
      text: lt('For time you studied without the timer.'),
      fields: [
        { name: 'minutes', label: lt('Minutes'), type: 'number', required: true, value: '30' },
        { name: 'topic', label: lt('Subject'), value: topic },
      ],
      submitLabel: lt('Add'),
    });
    if (!v) return;
    const m = Math.round(parseFloat(v.minutes));
    if (!(m >= 1 && m <= 600)) return toast(lt('Choose between 1 and 600 minutes.'), { tone: 'error' });
    log = addEntry(log, { at: Date.now(), minutes: m, topic: v.topic || lt('General') });
    saveLog();
    drawWeek();
  }

  try {
    const [g, dash] = await Promise.all([
      api.get('/api/v1/learner/goals'),
      api.get('/api/v1/dashboard/student'),
    ]);
    goal = g.goals.studyMinutes;
    recent = [...new Set(dash.past.slice(-8).map(s => s.title))].reverse();
  } catch {
    /* offline: the timer still works */
  }

  const work = selectField(
    lt('Focus length'),
    [15, 25, 40, 50].map(m => ({ value: m, label: lt('{n} min', { n: m }) })),
    {
      value: plan.workMin,
      onchange: v => {
        plan = cleanPlan({ ...plan, workMin: +v });
        store.setItem(PLAN_KEY, JSON.stringify(plan));
        record(timer.takePendingWorkMin(Date.now()));
        timer = createTimer(plan);
        drawControls();
        drawFace();
      },
    },
  );
  const brk = selectField(
    lt('Short break'),
    [3, 5, 10].map(m => ({ value: m, label: lt('{n} min', { n: m }) })),
    {
      value: plan.shortMin,
      onchange: v => {
        plan = cleanPlan({ ...plan, shortMin: +v });
        store.setItem(PLAN_KEY, JSON.stringify(plan));
        timer = createTimer(plan);
        drawControls();
        drawFace();
      },
    },
  );
  const subject = selectField(
    lt('What are you studying?'),
    [{ value: lt('General'), label: lt('General') }, ...recent.map(t => ({ value: t, label: t }))],
    {
      value: topic,
      onchange: v => {
        topic = v;
      },
    },
  );
  const snd = checkField(lt('Play a sound when a round ends'), {
    checked: true,
    onchange: v => {
      sound = v;
    },
  });

  mount(
    body,
    h(
      'div',
      { class: 'grid-2' },
      card(lt('Focus'), h('div', { class: 'stack tm-card' }, ringBox, controls)),
      card(
        lt('Setup'),
        h(
          'div',
          { class: 'stack' },
          subject.el,
          work.el,
          brk.el,
          snd.el,
          h(
            'p',
            { class: 'hint' },
            lt(
              'Keep this tab open while the timer runs. If you leave this page, the minutes you focused are saved.',
            ),
          ),
        ),
      ),
    ),
    weekBox,
    logBox,
  );
  drawControls();
  drawFace();
  drawWeek();
  scope.interval(() => {
    end(timer.tick(Date.now()));
    if (timer.state().running) drawFace();
  }, 500);
  scope.add(() => {
    const m = timer.takePendingWorkMin(Date.now());
    if (m >= 1) {
      log = addEntry(log, { at: Date.now(), minutes: m, topic });
      saveLog();
    }
    document.title = document.title.replace(/^\d\d:\d\d · [^·]+/, '').trim() || 'Live class';
  });
}
