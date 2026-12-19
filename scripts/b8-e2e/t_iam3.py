import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab):
    visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(1000)
def bt(pg): return [b.inner_text()[:34] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN"); go(pg,"Unused accounts")
    pg.get_by_label("Unused for at least").select_option(index=2); pg.wait_for_timeout(1800)
    m=pg.locator("main").inner_text(); i=m.find("WOULD BE"); print("unused:",m[i:i+330].replace("\n"," | ")); print("  btns:",bt(pg)[-6:])
    for name in ("Ask for approval","Propose","Send for approval","Propose the sweep"):
        if pg.locator("main").get_by_role("button",name=re.compile(name)).count():
            rep("IAM-030 propose",act(pg,re.compile(name),fill=False,tick=False,wait=2500)); break
    print("  sweeps:",pg.locator("main").inner_text()[-420:].replace("\n"," | "))
