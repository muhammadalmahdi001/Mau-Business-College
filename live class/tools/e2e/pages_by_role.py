import sys, json
from playwright.sync_api import sync_playwright
role = sys.argv[1]; uid = {'tr':'TR001','st':'ST001','adm':'ADM001','aud':'AUD001'}[role]
routes = sys.argv[2:] 
errs = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width':1280,'height':900})
    pg.on('console', lambda m: errs.append(('console', m.type, m.text[:300])) if m.type in ('error','warning') else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror', str(e)[:400])))
    pg.on('requestfailed', lambda r: errs.append(('reqfail', r.url[-80:])))
    pg.on('response', lambda r: errs.append(('http', r.status, r.url[-90:])) if r.status >= 400 and '/api/' in r.url else None)
    pg.goto('http://localhost:4300/')
    pg.wait_for_selector('input[type=password]')
    pg.fill('input[autocomplete=username]', uid); pg.fill('input[type=password]', 'demo123')
    pg.click('text=Sign in >> nth=-1') if False else pg.keyboard.press('Enter')
    pg.wait_for_selector('.app-shell', timeout=8000)
    for r in routes:
        pg.goto('http://localhost:4300/#' + r); pg.wait_for_timeout(1200)
        name = r.strip('/').replace('/','_') or 'home'
        pg.screenshot(path=f'/tmp/shots/{role}_{name}.png', full_page=False)
        h1 = pg.locator('h1').first.inner_text() if pg.locator('h1').count() else '(no h1)'
        print(r, '->', h1[:60])
    print('ERRORS:'); [print(' ', e) for e in errs[:30]]
    b.close()
