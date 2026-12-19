// "Fix a problem": guided questions for the things that go wrong most often in a live class. Each topic is a small
// tree: a question with answers that lead to another question or to steps to try. No DOM, so the trees are checked
// by tests (no dead ends, no loops, every step reachable) and the screen only draws them.

const T = (id, title, blurb, icon, tags, start, nodes) => ({ id, title, blurb, icon, tags, start, nodes });
const Q = (text, answers, hint) => ({ ask: text, hint, answers });
const S = (title, steps, extra = {}) => ({ fix: title, steps, ...extra });

export const TOPICS = [
  T(
    'no-join',
    'I cannot join the class',
    'The Join button is missing, greyed out or gives an error.',
    'video',
    ['join', 'enter', 'lobby', 'blocked', 'full', 'late'],
    'when',
    {
      when: Q('When do you try to join?', [
        { label: 'Before the room opens', next: 'early' },
        { label: 'After the class has started', next: 'late' },
        { label: 'I see an error message', next: 'error' },
      ]),
      early: S(
        'The room is not open yet',
        [
          'Check the class time on your schedule. The room opens a few minutes before the start.',
          'Stay on the class page: the Join button turns on by itself when the room opens.',
          'Use the device check now so you are ready when it opens.',
        ],
        {
          actions: [
            { label: 'Check my device', href: '#/ready' },
            { label: 'Open my schedule', href: '#/schedule' },
          ],
        },
      ),
      late: Q('What does the class page say?', [
        { label: 'The class is full', next: 'full' },
        { label: 'Joining has closed', next: 'closed' },
        { label: 'It says I am waiting for approval', next: 'waiting' },
      ]),
      full: S(
        'The class is full',
        [
          'Live classes hold a limited number of people. Join the waiting list on the class page if it is offered.',
          'Watch the recording afterwards to catch up. Ask your trainer whether it can count towards attendance.',
          'Tell your trainer if you think you were counted twice, for example from two devices.',
        ],
        { actions: [{ label: 'Open my schedule', href: '#/schedule' }] },
      ),
      closed: S(
        'Joining has closed',
        [
          'Each class has a time after which new people cannot enter. Your trainer can let you in from the people list.',
          'Send your trainer a short message through the class chat or by phone.',
          'After class you can raise an attendance concern if you were present but not counted.',
        ],
        { actions: [{ label: 'Raise a concern', href: '#/attendance' }] },
      ),
      waiting: S('Waiting for your trainer to let you in', [
        'Late arrivals wait until the trainer lets them in. Keep this page open.',
        'Stay on this page instead of reloading it.',
        'If nothing happens after a few minutes, message your trainer.',
      ]),
      error: Q('Which message is closest?', [
        { label: 'Not signed in or session expired', next: 'signin' },
        { label: 'You are already in this class on another device', next: 'device' },
        { label: 'Something else', next: 'generic' },
      ]),
      signin: S('Sign in again', [
        'Open the menu and sign in again. Your notes and quiz answers are saved on this device and sent once you are back.',
        'If sign-in fails, check the date and time on your phone. A wrong clock can stop secure pages from loading.',
      ]),
      device: S('One device at a time', [
        'A person can be in a class from one device at a time. Close the class on the other device, then join here.',
        'If you cannot reach the other device, ask your trainer to remove it from the people list.',
      ]),
      generic: S(
        'Try the basics',
        [
          'Refresh the page once.',
          'Run the connection test to see if your network is the problem.',
          'Try a different browser. Chrome and Edge work best; on iPhone use Safari.',
          'If it still fails, copy the note below and send it to your trainer.',
        ],
        { actions: [{ label: 'Run the connection test', href: '#/connection' }] },
      ),
    },
  ),

  T(
    'no-sound',
    'I cannot hear the trainer',
    'The class is running but there is no sound, or it is very quiet.',
    'volume',
    ['audio', 'sound', 'hear', 'speaker', 'volume', 'muted'],
    'where',
    {
      where: Q('Can you hear other sounds on your phone or computer, like a video or music?', [
        { label: 'No, nothing plays', next: 'device' },
        { label: 'Yes, other sounds work', next: 'tab' },
      ]),
      device: S('Check the device volume', [
        'Turn up the media volume with the volume buttons while the class is open (the call volume and media volume can be different on a phone).',
        'Check the silent switch on an iPhone, and that Bluetooth is not connected to a speaker or headset that is somewhere else.',
        'Unplug and plug in your headphones.',
      ]),
      tab: Q('Is the browser tab or the class muted?', [
        { label: 'I am not sure', next: 'check-tab' },
        { label: 'No, and still silent', next: 'connection' },
      ]),
      'check-tab': S('Check the tab and the room', [
        'Look for a speaker icon with a line through it on the browser tab, and tap it to unmute.',
        'In the room, press anywhere on the video once. Some browsers wait for a tap before they play sound.',
        'Ask in the chat whether the microphone of the trainer is on. Other learners can tell you if they hear them.',
      ]),
      connection: Q('Does the video freeze or the picture look blocky?', [
        { label: 'Yes', next: 'slow' },
        { label: 'No, only the sound is missing', next: 'rejoin' },
      ]),
      slow: S(
        'Your connection is struggling',
        [
          'Switch on data saver, or choose sound only, so more of your connection is kept for the voice.',
          'Move closer to your router or somewhere with better signal.',
          'Run the connection test for a clear answer.',
        ],
        {
          actions: [
            { label: 'Run the connection test', href: '#/connection' },
            { label: 'Open preferences', href: '#/preferences' },
          ],
        },
      ),
      rejoin: S(
        'Leave and rejoin',
        [
          'Leave the class and join again. This restarts the audio connection and fixes most one-off sound problems.',
          'Turn on captions while you sort it out so you do not miss what is being said.',
        ],
        { actions: [{ label: 'Open preferences', href: '#/preferences' }] },
      ),
    },
  ),

  T(
    'no-mic',
    'Others cannot hear me',
    'Your microphone is on but the trainer says they hear nothing.',
    'mic',
    ['microphone', 'mic', 'speak', 'unmute', 'permission'],
    'state',
    {
      state: Q('What does the microphone button show?', [
        { label: 'A line through it (muted)', next: 'unmute' },
        { label: 'It looks on, but nobody hears me', next: 'permission' },
        { label: 'It says the microphone is blocked', next: 'blocked' },
      ]),
      unmute: S('Unmute yourself', [
        'Tap the microphone button once so it no longer has a line through it.',
        'Some classes mute everyone on entry. If the button will not turn on, your trainer may need to allow you to speak: raise your hand.',
      ]),
      permission: Q('Do you use a headset or Bluetooth?', [
        { label: 'Yes', next: 'headset' },
        { label: 'No, the phone or laptop microphone', next: 'blocked' },
      ]),
      headset: S(
        'Choose the right microphone',
        [
          'Open Settings in the room and pick the microphone you are using.',
          'Disconnect Bluetooth devices that are not on your head. A phone may be using the wrong one.',
          'Say a few words and watch the level bar in the device check.',
        ],
        { actions: [{ label: 'Check my device', href: '#/ready' }] },
      ),
      blocked: S(
        'Allow the microphone for this site',
        [
          'Android Chrome: tap the lock icon in the address bar, choose Permissions, and allow Microphone.',
          'iPhone Safari: tap the letters aA in the address bar, choose Website Settings, and set Microphone to Allow.',
          'Computer: click the lock icon next to the address, then switch Microphone on.',
          'Reload the page after changing the setting.',
        ],
        { actions: [{ label: 'Check my device', href: '#/ready' }] },
      ),
    },
  ),

  T(
    'no-camera',
    'My camera does not work',
    'No picture of yourself, a black square, or the camera is in use.',
    'camera',
    ['camera', 'video', 'black', 'webcam', 'face'],
    'asked',
    {
      asked: Q('Does your trainer expect your camera to be on?', [
        { label: 'Yes', next: 'why' },
        { label: 'No, I want to keep it off to save data', next: 'off' },
      ]),
      off: S(
        'Keep your camera off',
        [
          'That is fine in most classes. Use sound only or data saver in your preferences.',
          'If your trainer needs to see you for an assessment, they will say so.',
        ],
        { actions: [{ label: 'Open preferences', href: '#/preferences' }] },
      ),
      why: Q('What do you see?', [
        { label: 'A black square', next: 'black' },
        { label: 'A message that the camera is blocked or in use', next: 'inuse' },
        { label: 'Nothing, the button is greyed out', next: 'data' },
      ]),
      black: S('Wake up the camera', [
        'Close other apps that use the camera, like another video call or a camera app.',
        'Switch the camera off and on in the room.',
        'Check that nothing is covering the lens or a privacy shutter is open.',
      ]),
      inuse: S(
        'Free the camera and allow it',
        [
          'Close any other tab or app using the camera, then reload.',
          'Allow the camera for this site from the lock icon in the address bar, then reload.',
        ],
        { actions: [{ label: 'Check my device', href: '#/ready' }] },
      ),
      data: S(
        'Sending video is switched off for you',
        [
          'Data saver stops your camera from sending. Turn it off in preferences if your connection is good.',
          'Run the connection test to see whether your upload speed supports video.',
        ],
        {
          actions: [
            { label: 'Open preferences', href: '#/preferences' },
            { label: 'Run the connection test', href: '#/connection' },
          ],
        },
      ),
    },
  ),

  T(
    'freezing',
    'Video freezes or sound breaks up',
    'The class stutters, lags, or drops out for a few seconds.',
    'signal',
    ['lag', 'freeze', 'stutter', 'slow', 'drop', 'buffering', 'data'],
    'where',
    {
      where: Q('Where are you?', [
        { label: 'On mobile data', next: 'mobile' },
        { label: 'On Wi-Fi', next: 'wifi' },
      ]),
      mobile: S(
        'Save your data and your signal',
        [
          'Switch on data saver. It receives fewer videos and uses far less data.',
          'Move near a window or outdoors for better signal, and stay still while on a call.',
          'Close apps running in the background, especially video, social media and downloads.',
          'If sound still breaks up, use sound only and follow the shared notes.',
        ],
        {
          actions: [
            { label: 'Open preferences', href: '#/preferences' },
            { label: 'Run the connection test', href: '#/connection' },
          ],
        },
      ),
      wifi: Q('Are other people using the same Wi-Fi for video or downloads?', [
        { label: 'Yes', next: 'share' },
        { label: 'No, or I am not sure', next: 'router' },
      ]),
      share: S('Share the connection fairly', [
        'Ask others to pause large downloads and video during class.',
        'Switch on data saver for yourself so the class needs less.',
      ]),
      router: S(
        'Improve the Wi-Fi signal',
        [
          'Sit closer to the router, with fewer walls between you.',
          'Restart the router if it has been on for weeks.',
          'Try mobile data instead if the Wi-Fi is weak.',
          'Run the connection test and send the result to your trainer if it is poor.',
        ],
        { actions: [{ label: 'Run the connection test', href: '#/connection' }] },
      ),
    },
  ),

  T(
    'quiz-send',
    'My quiz did not send',
    'The quiz page shows an error, is stuck, or the time ran out.',
    'quiz',
    ['quiz', 'submit', 'send', 'answers', 'timer', 'offline'],
    'what',
    {
      what: Q('What do you see?', [
        { label: 'It says I am offline', next: 'offline' },
        { label: 'The time ran out', next: 'timeout' },
        { label: 'An error or the page is stuck', next: 'stuck' },
      ]),
      offline: S(
        'Your answers are safe on this device',
        [
          'Keep the app or tab open. Your answers are kept on your device and sent as soon as you are back online.',
          'Move to a place with signal. You do not need to answer again.',
          'Open the offline centre to see that your answers are waiting.',
        ],
        { actions: [{ label: 'Open the offline centre', href: '#/offline' }] },
      ),
      timeout: S(
        'When time runs out',
        [
          'Whatever you had answered is sent automatically at the time limit.',
          'Check the quiz centre: the quiz shows as sent at the time limit if it worked.',
          'If it does not appear after a few minutes, tell your trainer with the time you started.',
        ],
        { actions: [{ label: 'Open the quiz centre', href: '#/quizzes' }] },
      ),
      stuck: S(
        'Do not close the page yet',
        [
          'Wait 30 seconds, then press Send my answers again.',
          'If it still fails, copy the note below and send it to your trainer straight away, before the quiz closes.',
          'Do not clear browser data: your answers are stored there until they are sent.',
        ],
        { actions: [{ label: 'Open the offline centre', href: '#/offline' }] },
      ),
    },
  ),

  T(
    'attendance',
    'My attendance is wrong',
    'You were in the class but it shows absent, late, or too short.',
    'clipboard',
    ['attendance', 'absent', 'late', 'present', 'minutes', 'dispute', 'concern'],
    'which',
    {
      which: Q('What does your record say?', [
        { label: 'Absent, but I was there', next: 'was-there' },
        { label: 'Late or left early, but that is wrong', next: 'time' },
        { label: 'I was not able to attend', next: 'missed' },
      ]),
      'was-there': Q('Were you connected on one device the whole time?', [
        { label: 'Yes', next: 'raise' },
        { label: 'I switched devices or my connection dropped', next: 'dropped' },
      ]),
      raise: S(
        'Raise a concern',
        [
          'Open your attendance and choose the class. Raise a concern and say what happened.',
          'Your trainer reviews it and answers there. Nothing is changed without their decision.',
        ],
        { actions: [{ label: 'Open my attendance', href: '#/attendance' }] },
      ),
      dropped: S(
        'Connection drops are recorded',
        [
          'Your time in class is counted while you are connected, so a long drop can reduce it.',
          'Raise a concern and mention the times you were disconnected.',
        ],
        { actions: [{ label: 'Open my attendance', href: '#/attendance' }] },
      ),
      time: S(
        'Check the times first',
        [
          'Your attendance page shows when you arrived and how long you stayed. Compare it with your memory.',
          'If it is wrong, raise a concern on that class.',
        ],
        { actions: [{ label: 'Open my attendance', href: '#/attendance' }] },
      ),
      missed: S(
        'If you missed a class',
        [
          'Watch the replay when it is ready. It helps your learning even if it does not change attendance.',
          'Use "What if I miss a class?" to see how it affects your attendance percentage.',
          'Talk to your trainer about makeup options if you are close to the limit.',
        ],
        {
          actions: [
            { label: 'Open my progress', href: '#/progress' },
            { label: 'Open replays', href: '#/replays' },
          ],
        },
      ),
    },
  ),

  T(
    'share-screen',
    'I cannot see the shared screen or notes',
    'The trainer is sharing but you only see a blank area or a small picture.',
    'screen',
    ['screen', 'share', 'notes', 'slides', 'present', 'small', 'blank'],
    'view',
    {
      view: Q('What do you see?', [
        { label: 'A blank or black area', next: 'blank' },
        { label: 'It is there but too small to read', next: 'small' },
      ]),
      blank: S(
        'Refresh the view',
        [
          'Wait a few seconds: a shared screen can take a moment to appear on a slow connection.',
          'Check that you are not on sound only or data saver, which hide shared video.',
          'Reload the page once. You will rejoin straight away.',
        ],
        { actions: [{ label: 'Open preferences', href: '#/preferences' }] },
      ),
      small: S('Make it bigger', [
        'Tap or click the shared screen to open it full size, and turn your phone sideways.',
        'Use Focus in the bottom bar on a phone to hide everything else.',
        'Open the shared notes tab or the study sheet: they hold the same content as text.',
      ]),
    },
  ),

  T(
    'signed-out',
    'I was signed out',
    'The app asked you to sign in again, or you lost your place.',
    'lock',
    ['sign', 'logout', 'logged', 'session', 'password', 'expired'],
    'when',
    {
      when: Q('When did it happen?', [
        { label: 'In the middle of a class', next: 'class' },
        { label: 'After a class ended', next: 'after' },
        { label: 'When I opened the app', next: 'open' },
      ]),
      class: S('Sign in and rejoin', [
        'Sign in again and open the class page. You can rejoin while it is running.',
        'Your notes and quiz answers are saved on the device and the server.',
        'If you cannot sign in, check that the date and time on your phone are correct.',
      ]),
      after: S('Your sign-in ran out', [
        'Every sign-in lasts for a limited time, so it can run out between classes. Sign in again to see replays and results.',
        'Nothing you wrote or answered is lost when this happens.',
      ]),
      open: S('Sign-in expired', [
        'Sign in again. A sign-in lasts for a limited time.',
        'If your password does not work, use the reset option on the sign-in page or ask your college office.',
      ]),
    },
  ),
];

export const topicById = id => TOPICS.find(t => t.id === id) || null;

export function start(topicId) {
  const t = topicById(topicId);
  if (!t) throw new Error('unknown topic: ' + topicId);
  return { topic: t.id, at: t.start, path: [] };
}

export const current = state => ({ id: state.at, ...topicById(state.topic).nodes[state.at] });

export function answer(state, index) {
  const node = current(state);
  const a = node.answers?.[index];
  if (!a) return state;
  return {
    topic: state.topic,
    at: a.next,
    path: [...state.path, { node: state.at, question: node.ask, answer: a.label }],
  };
}

export function back(state) {
  if (!state.path.length) return state;
  const last = state.path[state.path.length - 1];
  return { topic: state.topic, at: last.node, path: state.path.slice(0, -1) };
}

export const isFix = state => !!current(state).fix;

// A short, plain note the learner can copy and send to their trainer, listing the answers they gave.
export function report(state, { name = '', cls = '' } = {}) {
  const t = topicById(state.topic);
  const lines = [`${name ? name + ': ' : ''}I had a problem${cls ? ' in ' + cls : ''}: ${t.title}.`];
  for (const p of state.path) lines.push(`${p.question} ${p.answer}.`);
  const node = current(state);
  if (node.fix) lines.push(`I tried: ${node.fix}.`);
  return lines.join(' ');
}

export function search(query) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return TOPICS;
  return TOPICS.map(t => {
    const hay = `${t.title} ${t.blurb} ${t.tags.join(' ')}`.toLowerCase();
    const score = words.reduce(
      (s, w) => s + (hay.includes(w) ? (t.tags.some(g => g.startsWith(w)) ? 3 : 1) : 0),
      0,
    );
    return { t, score, all: words.every(w => hay.includes(w)) };
  })
    .filter(x => x.score > 0)
    .sort((a, b) => Number(b.all) - Number(a.all) || b.score - a.score)
    .map(x => x.t);
}

// Structural check used by the tests: every answer leads somewhere, every node can be reached, nothing loops.
export function validate(topic) {
  const problems = [];
  const ids = Object.keys(topic.nodes);
  if (!topic.nodes[topic.start]) problems.push(`${topic.id}: start node "${topic.start}" is missing`);
  const seen = new Set();
  const visit = (id, trail) => {
    if (trail.includes(id)) return problems.push(`${topic.id}: loop through "${id}"`);
    const node = topic.nodes[id];
    if (!node) return problems.push(`${topic.id}: answer points at missing node "${id}"`);
    seen.add(id);
    if (node.ask) {
      if (!node.answers?.length || node.answers.length < 2)
        problems.push(`${topic.id}: question "${id}" needs at least two answers`);
      for (const a of node.answers || []) visit(a.next, [...trail, id]);
    } else if (node.fix) {
      if (!node.steps?.length) problems.push(`${topic.id}: fix "${id}" has no steps`);
    } else problems.push(`${topic.id}: node "${id}" is neither a question nor a fix`);
  };
  if (topic.nodes[topic.start]) visit(topic.start, []);
  for (const id of ids) if (!seen.has(id)) problems.push(`${topic.id}: node "${id}" cannot be reached`);
  return problems;
}
