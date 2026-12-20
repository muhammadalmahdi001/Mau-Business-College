"""Batch L3: opens the older screens for learner, trainer and administrator, in English and in Kiswahili. Fails on any
page error or failed API call, and lists visible text that is still English in Kiswahili mode.
Start `node tools/e2e/serve-l2-demo.mjs 4301` first. Usage: python3 tools/e2e/sweep_sw.py"""
import json, re, sys
from playwright.sync_api import sync_playwright

info = json.load(open('/tmp/l2info.json')); base = f"http://localhost:{info['port']}"
live, ended = info['liveSid'], info['endedSid']
ROUTES = {
  'ST001': ['/', '/schedule', '/results', '/attendance', f'/classes/{ended}/summary', f'/classes/{ended}/feedback', '/ready', '/replays', '/notifications', '/account', '/help', f'/class/{live}'],
  'TR001': ['/', '/schedule', '/class/new', '/tools', '/attendance', f'/classes/{ended}/summary', f'/class/{live}', '/notifications', '/account', '/help'],
  'ADM001': ['/', '/admin', '/admin/settings', '/admin/health', '/reports', '/notifications'],
}
STOP = set('the and you your to of for is are a in with this that not be can will on it as or from by at an have has been please'.split())
bad, leftovers = [], {}
def login(pg, uid):
    pg.goto(base + '/'); pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', uid); pg.fill('input[type=password]', 'demo123'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.app-shell', timeout=12000)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'])
    for lang in ('en', 'sw'):
        for uid, routes in ROUTES.items():
            ctx = b.new_context(viewport={'width': 1280, 'height': 900}, permissions=['camera', 'microphone'])
            pg = ctx.new_page()
            pg.on('pageerror', lambda e, u=uid, l=lang: bad.append(f'{l} {u}: pageerror {str(e)[:200]}'))
            pg.on('response', lambda r, u=uid, l=lang: bad.append(f"{l} {u}: http {r.status} {r.url[-70:]}") if r.status >= 500 else None)
            try: login(pg, uid)
            except Exception as e: bad.append(f'{lang} {uid}: login failed'); ctx.close(); continue
            pg.evaluate("(l) => localStorage.setItem('lc_prefs_v2', JSON.stringify({theme:'light', lang:l, text:'normal'}))", lang)
            for r in routes:
                pg.goto(base + '/#' + r); pg.reload(); pg.wait_for_timeout(1300)
                if pg.locator('h1').count() == 0 and '/class/' not in r: bad.append(f'{lang} {uid} {r}: no heading')
                if lang == 'sw':
                    texts = pg.evaluate("() => [...document.querySelectorAll('#main *, header *, nav *')].filter(e => e.children.length === 0 && e.offsetParent !== null).map(e => e.textContent.trim()).filter(t => t.length > 12)")
                    for t in texts:
                        words = re.findall(r"[A-Za-z']+", t.lower())
                        if len(words) >= 3 and sum(w in STOP for w in words) >= 2: leftovers.setdefault(f'{uid} {r}', set()).add(t[:90])
            ctx.close()
    b.close()
print(len(bad), 'problems'); [print(' ', x) for x in bad[:30]]
n = sum(len(v) for v in leftovers.values()); print(n, 'visible English sentences in Kiswahili mode')
for k, v in leftovers.items():
    for t in sorted(v)[:6]: print(' ', k, '|', t)
sys.exit(1 if bad else 0)
