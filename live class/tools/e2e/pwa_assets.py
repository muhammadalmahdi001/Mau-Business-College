from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(); pg.set_default_timeout(8000)
    pg.goto('http://localhost:4300/'); pg.wait_for_selector('input[type=password]'); pg.wait_for_timeout(2500)
    print('sw:', pg.evaluate("navigator.serviceWorker.getRegistration().then(r => r ? (r.active ? 'active' : 'installing') : 'none')"))
    print('manifest:', pg.evaluate("fetch('/manifest.webmanifest').then(r => r.status + ' ' + r.headers.get('content-type'))"))
    print('font:', pg.evaluate("fetch('/fonts/figtree-latin-wght-normal.woff2').then(r => r.status + ' ' + r.headers.get('content-type'))"))
    print('fonts loaded:', pg.evaluate("document.fonts.check('600 16px Figtree') + ' ' + document.fonts.check('600 16px Fraunces')"))
    b.close()
