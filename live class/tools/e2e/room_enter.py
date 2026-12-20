import sys, json
from playwright.sync_api import sync_playwright
sid = open('/tmp/sid').read().strip()
errs = []
def attach(pg, tag):
    pg.on('console', lambda m: errs.append((tag,'console', m.type, m.text[:300])) if m.type in ('error',) else None)
    pg.on('pageerror', lambda e: errs.append((tag,'pageerror', str(e)[:500])))
    pg.on('response', lambda r: errs.append((tag,'http', r.status, r.request.method, r.url[-90:])) if r.status >= 400 and '/api/' in r.url else None)
def login(pg, uid):
    pg.goto('http://localhost:4300/'); pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', uid); pg.fill('input[type=password]', 'demo123'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.app-shell', timeout=8000)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width':1360,'height':1000}, permissions=['microphone','camera'])
    tr = ctx.new_page(); attach(tr,'TR'); login(tr,'TR001')
    tr.goto(f'http://localhost:4300/#/class/{sid}'); tr.wait_for_timeout(2500)
    print('trainer state:', tr.locator('h1').first.inner_text(), '| tabs:', tr.locator('[role=tab]').count())
    tr.screenshot(path='/tmp/shots/room_trainer_a.png')
    if tr.locator('text=Join the class').count():
        tr.click('text=Test camera and microphone'); tr.wait_for_timeout(1500)
        tr.screenshot(path='/tmp/shots/room_prejoin.png')
        tr.click('button:has-text("Join the class")'); tr.wait_for_timeout(1500)
        if tr.locator('text=This class is recorded').count(): tr.check('.notice-box input[type=checkbox]'); tr.click('button:has-text("Join the class")'); tr.wait_for_timeout(3500)
    tr.screenshot(path='/tmp/shots/room_trainer_b.png')
    print('in room tabs:', [t.inner_text() for t in tr.locator('[role=tab]').all()])
    # student
    ctx2 = b.new_context(viewport={'width':1360,'height':1000}, permissions=['microphone','camera'])
    st = ctx2.new_page(); attach(st,'ST'); login(st,'ST001')
    st.goto(f'http://localhost:4300/#/class/{sid}'); st.wait_for_timeout(2500)
    st.screenshot(path='/tmp/shots/room_student_a.png')
    if st.locator('button:has-text("Join the class")').count():
        st.click('button:has-text("Join the class")'); st.wait_for_timeout(1500)
        if st.locator('text=This class is recorded').count(): st.check('.notice-box input[type=checkbox]'); st.click('button:has-text("Join the class")'); st.wait_for_timeout(3500)
    st.screenshot(path='/tmp/shots/room_student_b.png')
    print('student tabs:', [t.inner_text() for t in st.locator('[role=tab]').all()])
    for page, tag in ((tr,'tr'),(st,'st')):
        for t in page.locator('[role=tab]').all():
            name = t.inner_text().split('\n')[0]
            try:
                t.click(); page.wait_for_timeout(700)
                page.screenshot(path=f'/tmp/shots/tab_{tag}_{name.replace(" ","_")}.png')
            except Exception as e: errs.append((tag,'tabfail',name,str(e)[:100]))
    print('ERRORS:'); [print(' ', e) for e in errs[:40]]
    b.close()
