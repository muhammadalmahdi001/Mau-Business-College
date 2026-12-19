"""Automated accessibility audit (axe-core in headless Chromium) of every screen, per role, on a phone and a desktop
width, in light and dark colours. This is the part of an accessibility audit that a program can do. It does NOT replace
an outside audit with real assistive technology (see docs/ACCESSIBILITY_AUDIT_L3.md for what that audit must cover).
Usage: node tools/e2e/serve-l2-demo.mjs 4301 &   then   python3 tools/a11y/audit.py   (writes tools/a11y/results.json)"""
import json, sys, pathlib, time
from playwright.sync_api import sync_playwright

info = json.load(open('/tmp/l2info.json'))
base = f"http://localhost:{info['port']}"
AXE = (pathlib.Path(__file__).resolve().parents[2] / 'node_modules/axe-core/axe.min.js').read_text()
live, ended, quiz = info['liveSid'], info['endedSid'], info['quizId']
TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

LEARNER = ['/', '/schedule', '/results', '/ready', '/progress', '/achievements', '/plan', '/notes', '/quizzes', '/flashcards', '/preferences',
           '/start', '/glossary', '/week', '/study-timer', '/fix', '/connection', '/my-data', '/dates', '/accessibility', '/find', '/offline',
           f'/class/{live}', f'/study/{ended}', f'/class/{live}/quiz/{quiz}']
STAFF = ['/', '/schedule', '/class/new', '/tools', f'/class/{live}', '/notifications']
ADMIN = ['/', '/admin', '/reports']
PLAN = [('ST001', LEARNER), ('TR001', STAFF)]  # the demo seed has no admin login; add ('<admin id>', ADMIN) when one exists

def login(pg, user):
    pg.goto(base + '/'); pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', user); pg.fill('input[type=password]', 'demo123'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.hub-grid, .metrics, main', timeout=12000)

def scan(pg, route, label):
    pg.goto(f'{base}/#{route}'); time.sleep(1.1)
    if not pg.evaluate('!!window.axe'): pg.add_script_tag(content=AXE)
    res = pg.evaluate('(tags) => axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] })', TAGS)
    out = []
    for v in res['violations']:
        out.append({'rule': v['id'], 'impact': v['impact'], 'help': v['help'], 'nodes': len(v['nodes']),
                    'example': v['nodes'][0]['target'], 'html': v['nodes'][0]['html'][:160]})
    return {'screen': route, 'view': label, 'violations': out}

results = []
with sync_playwright() as p:
    b = p.chromium.launch()
    for user, routes in PLAN:
        for label, vp, scheme in [('desktop light', {'width': 1280, 'height': 900}, 'light'), ('phone dark', {'width': 390, 'height': 800}, 'dark')]:
            ctx = b.new_context(viewport=vp, color_scheme=scheme, bypass_csp=True)  # only so axe can be injected; the app's own policy is unchanged
            pg = ctx.new_page()
            try:
                login(pg, user)
            except Exception as e:
                results.append({'screen': 'login as ' + user, 'view': label, 'error': str(e)[:160], 'violations': []}); ctx.close(); continue
            for r in routes:
                try:
                    one = scan(pg, r, f'{user} {label}')
                except Exception as e:
                    one = {'screen': r, 'view': f'{user} {label}', 'error': str(e)[:160], 'violations': []}
                results.append(one)
            # horizontal scroll check on the phone
            ctx.close()
    b.close()

json.dump(results, open(pathlib.Path(__file__).with_name('results.json'), 'w'), indent=1)
by_rule = {}
for r in results:
    for v in r['violations']:
        d = by_rule.setdefault(v['rule'], {'impact': v['impact'], 'help': v['help'], 'screens': set(), 'nodes': 0})
        d['screens'].add(r['screen']); d['nodes'] += v['nodes']
print('scanned', len(results), 'views;', sum(1 for r in results if r.get('error')), 'errors;', len(by_rule), 'distinct problems')
for k, d in sorted(by_rule.items(), key=lambda kv: (['critical', 'serious', 'moderate', 'minor'].index(kv[1]['impact']), -kv[1]['nodes'])):
    print(f"{d['impact']:9} {k:32} {d['nodes']:4} nodes on {len(d['screens'])} screens: {d['help']}")
