import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
targets=[l.split("|") for l in sys.argv[1].split(";")]
with sync_playwright() as p:
    s=Sess(p)
    for who,path in targets:
        pg=s.ctx(who); visit(pg,path)
        print("\n##",who,path,"->",pg.url.replace(BASE,"") ,"| bad",pg.bad[:2])
        if not pg.url.replace(BASE,"").startswith(path): continue
        tabs=[t.inner_text().strip() for t in pg.get_by_role("tab").all()] or [None]
        for tab in tabs:
            if tab: pg.get_by_role("tab",name=tab,exact=True).click(); pg.wait_for_timeout(1000)
            lb=[l.inner_text().split("\n")[0][:26] for l in pg.locator("main label").all() if l.is_visible()]
            bt=[b.inner_text().split("\n")[0][:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
            print(f" [{tab}] labels={lb[:9]}\n      buttons={bt[:9]}")
