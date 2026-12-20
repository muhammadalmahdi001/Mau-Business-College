"""Batch L2: every learner screen on a 390-pixel phone. The page itself must never scroll sideways (wide content such
as the week grid scrolls inside its own box), text must not be cut off by the edge, and tap targets must be big enough.
Start `node tools/e2e/serve-l2-demo.mjs` first, then run this file."""
import json, sys
from playwright.sync_api import sync_playwright

info = json.load(open('/tmp/l2info.json'))
base = f"http://localhost:{info['port']}"
ROUTES = ['/schedule', '/results', '/attendance', f"/classes/{info['endedSid']}/summary", f"/classes/{info['endedSid']}/feedback", '/', '/plan', '/notes', f"/notes/{info['endedSid']}", '/quizzes', f"/study/{info['endedSid']}", '/flashcards', '/progress', '/achievements',
          '/preferences', '/start', '/glossary', '/week', '/dates', '/study-timer', '/fix', '/connection', '/offline', '/my-data', '/find', '/accessibility', '/replays']
if len(sys.argv) > 1 and sys.argv[1] == 'old': ROUTES = ROUTES[:5]
problems, checked = [], 0

OVERFLOW = "() => ({ page: document.documentElement.scrollWidth - window.innerWidth, wide: [...document.querySelectorAll('#main *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1 && !e.closest('.pl-stage, .table-wrap, .heat, .pl-week, .pl-month, pre, .toast-box'); }).slice(0, 3).map(e => e.tagName + '.' + (e.className || '').toString().slice(0, 40)) })"
SMALL = "() => [...document.querySelectorAll('#main button, #main a.btn, #main input[type=checkbox], #main select')].map(e => ({ e, r: (e.matches('input[type=checkbox]') ? (e.closest('label') || e) : e).getBoundingClientRect() })).filter(({ e, r }) => r.width > 0 && r.height > 0 && r.height < 30 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.heat, .qz-nav-grid')).slice(0, 3).map(({ e }) => (e.innerText || e.getAttribute('aria-label') || e.tagName + '.' + e.className).toString().slice(0, 40))"

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, device_scale_factor=2)
    pg = ctx.new_page()
    pg.goto(base + '/'); pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', 'ST001'); pg.fill('input[type=password]', 'demo123'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.hub-grid, .metrics', timeout=10000)
    for route in ROUTES:
        pg.goto(f"{base}/#{route}"); pg.wait_for_timeout(1400)
        o = pg.evaluate(OVERFLOW); small = pg.evaluate(SMALL); checked += 1
        if o['page'] > 1 or o['wide']: problems.append(f"{route}: sideways overflow {o['page']}px {o['wide']}")
        if small: problems.append(f"{route}: small tap targets {small}")
    b.close()

print(f"{checked} screens checked at 390px")
for x in problems: print('PROBLEM', x)
print('no problems' if not problems else f"{len(problems)} problems")
sys.exit(1 if problems else 0)
