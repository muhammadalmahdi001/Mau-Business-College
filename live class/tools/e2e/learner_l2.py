"""Batch L2 browser check. Opens every learner screen, then uses the main features end to end:
take and send a quiz, write and save a note, change preferences and see them apply, run the connection test,
walk a troubleshooting topic, switch to Kiswahili, and check the phone dock.
Start `node tools/e2e/serve-l2-demo.mjs` first (it writes /tmp/l2info.json), then run this file."""
import json, sys
from playwright.sync_api import sync_playwright

info = json.load(open('/tmp/l2info.json'))
base = f"http://localhost:{info['port']}"
errors, results = [], []

def ok(label, cond, detail=''):
    results.append((label, 'ok' if cond else 'FAIL ' + detail))

def login(pg, user):
    pg.goto(base + '/'); pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', user); pg.fill('input[type=password]', 'demo123'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.hub-grid, .metrics', timeout=10000)

def visit(pg, route, selector, label):
    pg.goto(f"{base}/#{route}")
    try:
        pg.wait_for_selector(selector, timeout=8000); ok(label, True)
    except Exception:
        ok(label, False, 'missing ' + selector); pg.screenshot(path=f"/tmp/shots/fail_{label.replace(' ', '_')}.png")

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'])
    ctx = b.new_context(viewport={'width': 1200, 'height': 900}, permissions=['camera', 'microphone'])
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
    pg.on('console', lambda m: errors.append('console: ' + m.text[:200]) if m.type == 'error' and 'favicon' not in m.text else None)
    login(pg, 'ST001'); ok('hub', True)
    live, ended, quiz = info['liveSid'], info['endedSid'], info['quizId']

    for route, sel, label in [('/progress', '.heat-cell', 'progress'), ('/achievements', '.badge-grid .badge', 'achievements'), ('/plan', '.pl-toolbar', 'planner'),
                              ('/notes', '.empty, .note-list', 'notes library'), ('/quizzes', '.card-accent .rows li', 'quiz centre'), (f'/study/{ended}', '.gl-list dt', 'study sheet'),
                              ('/flashcards', '.metrics', 'flashcards'), ('/preferences', '.caption-sample', 'preferences'), ('/start', '.ob-list', 'getting started'),
                              ('/glossary', '.gl-list dt', 'glossary'), ('/week', '.metrics', 'my week'), ('/study-timer', '.tm-face', 'study timer'),
                              ('/fix', '.fx-topic', 'fix a problem'), ('/connection', 'button:has-text("Start the test")', 'connection page'), ('/offline', '.metrics', 'offline centre'), ('/my-data', '.metrics', 'my data'), ('/dates', '#main input[type=date]', 'key dates'), ('/accessibility', '.sc-list', 'accessibility'), ('/find', '#main input[type=search]', 'find anything'), ('/replays', '.metrics, .empty', 'replay library'), (f'/classes/{ended}', '.ob-list', 'class page companion')]:
        visit(pg, route, sel, label)

    # quiz: answer all three questions, review, send
    visit(pg, f'/class/{live}/quiz/{quiz}', '.qz-option', 'quiz attempt')
    pg.click('.qz-option >> nth=0'); pg.click('button:has-text("Next")')
    pg.click('.qz-option >> nth=0'); pg.click('.qz-option >> nth=2'); pg.click('button:has-text("Next")')
    pg.click('.qz-option >> nth=0')
    pg.click('button:has-text("Review answers")'); pg.wait_for_selector('.qz-review')
    ok('quiz review lists 3 questions', len(pg.query_selector_all('.qz-review-row')) == 3)
    pg.click('button:has-text("Send my answers")'); pg.wait_for_selector('.qz-done', timeout=8000)
    ok('quiz sent with receipt', 'Receipt' in pg.inner_text('.qz-done'))

    # note: write, wait for autosave, reload and see it again
    pg.goto(f"{base}/#/notes/{ended}"); pg.wait_for_selector('.note-area')
    pg.fill('.note-area', '## Key points\n\n- Debit = left side\n- [ ] Read chapter 3')
    pg.wait_for_selector('.save-state.is-ok', timeout=6000); ok('note autosaved', True)
    pg.reload(); pg.wait_for_selector('.note-area')
    ok('note survives reload', 'Debit = left side' in pg.input_value('.note-area'))
    pg.click('button:has-text("Preview")'); pg.wait_for_selector('.md-tasks input')
    ok('preview renders a task checkbox', True)

    # preferences apply at once
    pg.goto(f"{base}/#/preferences"); pg.wait_for_selector('.caption-sample')
    pg.check('text=High contrast >> xpath=ancestor::label//input') if pg.query_selector('text=High contrast >> xpath=ancestor::label//input') else pg.click('text=High contrast')
    pg.wait_for_timeout(300)
    ok('high contrast applied to the page', pg.evaluate("document.documentElement.dataset.contrast") == 'high')

    # connection test runs to a verdict
    pg.goto(f"{base}/#/connection"); pg.wait_for_selector('button:has-text("Start the test")')
    pg.click('button:has-text("Start the test")'); pg.wait_for_selector('.cx-verdict', timeout=40000)
    ok('connection test gives a verdict', pg.query_selector('.cx-verdict .chip') is not None)

    # troubleshooter: walk to a fix and copy-ready note
    pg.goto(f"{base}/#/fix"); pg.wait_for_selector('.fx-topic')
    pg.click('.fx-topic >> nth=2'); pg.wait_for_selector('.fx-answer'); pg.click('.fx-answer >> nth=0'); pg.wait_for_selector('.fx-steps')
    ok('troubleshooter reaches a fix with steps', len(pg.query_selector_all('.fx-steps li')) >= 1)

    # find: typing a word returns grouped results, and a backup file can be built and read back
    pg.goto(f"{base}/#/find"); pg.wait_for_selector('#main input[type=search]'); pg.fill('#main input[type=search]', 'microphone'); pg.wait_for_selector('[role=option]', timeout=5000)
    ok('find returns results', len(pg.query_selector_all('[role=option]')) >= 1)
    pg.goto(f"{base}/#/my-data"); pg.wait_for_selector('.metrics')
    with pg.expect_download() as dl:
        pg.click('button:has-text("Download my backup")')
    path = dl.value.path(); data = json.load(open(path))
    ok('backup file downloads with schema and checksum', data.get('schema') == 'measur-live-learner-backup' and len(data.get('checksum', '')) == 8)
    pg.set_input_files('#backup-file', path); pg.wait_for_selector('text=Restoring will add', timeout=6000)
    ok('restore preview shown for a valid backup', True)

    # key dates: add one, see it counted down; the ? key opens the shortcuts
    pg.goto(f"{base}/#/dates"); pg.wait_for_selector('#main input[type=date]')
    pg.fill('#main input:not([type=date]):not([type=time]):not([type=search])', 'Accounts CAT 2'); pg.fill('#main input[type=date]', '2027-01-15')
    pg.click('button:has-text("Add date")'); pg.wait_for_selector('.kd-row', timeout=6000)
    ok('key date added and listed with a countdown', 'Accounts CAT 2' in pg.inner_text('.kd-list') and 'In ' in pg.inner_text('.kd-row'))
    pg.click('a:has-text("Plan revision")'); pg.wait_for_selector('button:has-text("Make my plan")')
    pg.click('button:has-text("Make my plan")'); pg.wait_for_selector('.rv-plan .rv-day', timeout=6000)
    ok('revision plan is generated with study days', len(pg.query_selector_all('.rv-day')) >= 3 and 'Study' in pg.inner_text('.rv-plan'))
    pg.goto(f"{base}/#/plan"); pg.wait_for_selector('.pl-toolbar'); pg.locator('body').press('?'); pg.wait_for_selector('kbd', timeout=4000)
    ok('? opens the keyboard shortcuts', True); pg.keyboard.press('Escape')

    # study timer can start and tick
    pg.goto(f"{base}/#/study-timer"); pg.wait_for_selector('.tm-face'); pg.click('button:has-text("Start")'); pg.wait_for_timeout(1700)
    ok('study timer counts down', pg.inner_text('.tm-face') != '25:00')

    # Kiswahili
    pg.goto(f"{base}/#/preferences"); pg.wait_for_selector('.caption-sample'); pg.click('button:has-text("Kiswahili")'); pg.wait_for_timeout(1500)
    pg.goto(f"{base}/#/progress"); pg.wait_for_selector('.heat-cell')
    ok('Kiswahili shows on the progress screen', 'Maendeleo yangu' in pg.inner_text('h1'), pg.inner_text('h1'))
    ctx.close()

    # phone: dock, sheet, focus
    m = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, device_scale_factor=2, permissions=['camera', 'microphone'])
    mp = m.new_page(); mp.on('pageerror', lambda e: errors.append('mobile: ' + str(e)[:300]))
    login(mp, 'ST002')
    mp.goto(f"{base}/#/class/{live}"); mp.wait_for_selector('.room-dock', timeout=10000)
    mp.click('[data-dock=chat]'); mp.wait_for_timeout(400)
    ok('phone: chat sheet opens', mp.evaluate("document.querySelector('.room-page').classList.contains('sheet-open')"))
    ok('phone: chat input visible above the dock', mp.evaluate("(()=>{const i=document.querySelector('.room-side input[type=text], .room-side input:not([type])'); if(!i) return false; const r=i.getBoundingClientRect(); return r.bottom <= window.innerHeight-60 && r.top>0;})()"))
    mp.keyboard.press('Escape'); mp.click('[data-dock=focus]'); mp.wait_for_timeout(300)
    ok('phone: focus mode hides the side panel', mp.evaluate("getComputedStyle(document.querySelector('.room-side')).display") == 'none')
    mp.goto(f"{base}/#/plan"); mp.wait_for_selector('.pl-toolbar'); mp.screenshot(path='/tmp/shots/l2_m_plan.png')
    b.close()

for r in results: print(r[1].ljust(8), r[0])
print('ERRORS:', json.dumps(errors, indent=1) if errors else 'none')
sys.exit(1 if errors or any(r[1] != 'ok' for r in results) else 0)
