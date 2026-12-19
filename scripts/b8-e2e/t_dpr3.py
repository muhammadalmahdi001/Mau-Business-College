import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def labels(pg): return [l.inner_text().split("\n")[0][:30] for l in pg.locator("main label").all() if l.is_visible()]
def btns(pg): return [b.inner_text().split("\n")[0][:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-9:]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); visit(pg,"/admin/data-protection-desk")
    pg.get_by_role("tab",name="Risk assessments").click(); pg.wait_for_timeout(1000)
    print("tab text:",pg.locator("main").inner_text()[330:900].replace("\n"," | "))
    pg.locator("main").get_by_role("button",name="New risk assessment").click(); pg.wait_for_timeout(500)
    print("form:",labels(pg),btns(pg))
    for el in pg.locator("main select:visible").all(): print(" sel:",el.evaluate("e=>(e.id||'')+' '+Array.from(e.options).map(o=>o.text).slice(0,6).join('/')")[:160])
