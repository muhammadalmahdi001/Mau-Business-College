// B8-113 client: Alt-key shortcuts that click the real classroom buttons.
export default async function (c) {
  let bindings = [];
  try {
    bindings = (await c.api.get('/api/v1/b8/browser/shortcuts')).bindings;
  } catch {
    return {};
  }
  const btn = re =>
    [...document.querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()) && !b.disabled);
  const say = m => {
    const l = document.getElementById('live');
    if (l) l.textContent = m;
  };
  const ACT = {
    'toggle-mic': () => btn(/^(Mute|Unmute)$/),
    'toggle-cam': () => btn(/camera|video/i),
    'raise-hand': () => btn(/Raise hand/i),
    'lower-hand': () => btn(/^Lower hand$/i),
    'focus-chat': () => {
      const i = document.querySelector('input[placeholder*="essage" i], textarea');
      if (i) {
        i.focus();
        return null;
      }
      return null;
    },
  };
  let help = null;
  const toggleHelp = () => {
    if (help) {
      help.remove();
      help = null;
      return;
    }
    help = document.createElement('div');
    help.setAttribute('role', 'dialog');
    help.setAttribute('aria-label', 'Keyboard shortcuts');
    help.id = 'b8-shortcuts';
    help.style.cssText =
      'position:fixed;inset:20% 20%;background:#fff;color:#000;padding:1rem;border:2px solid #000;z-index:100;overflow:auto';
    {
      const hb = document.createElement('b');
      hb.textContent = 'Keyboard shortcuts';
      const ul = document.createElement('ul');
      for (const x of bindings) {
        const li = document.createElement('li');
        const kb = document.createElement('kbd');
        kb.textContent = x.keys;
        li.append(kb, ' ' + x.label);
        ul.append(li);
      }
      help.replaceChildren(hb, ul);
    }
    document.body.append(help);
  };
  const norm = e => 'Alt+' + (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  const on = e => {
    if (e.key === 'Escape' && help) {
      toggleHelp();
      return;
    }
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const b = bindings.find(x => x.keys.toUpperCase() === norm(e).toUpperCase());
    if (!b) return;
    e.preventDefault();
    if (b.action === 'help') return toggleHelp();
    const el = ACT[b.action]?.();
    if (el) {
      el.click();
      say(b.label + ': done');
    } else if (b.action !== 'focus-chat') say(b.label + ': not available right now');
  };
  window.addEventListener('keydown', on);
  return {
    stop() {
      window.removeEventListener('keydown', on);
      help?.remove();
    },
  };
}
