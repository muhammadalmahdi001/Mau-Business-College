import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def bt(pg): return [b.inner_text().split("\n")[0][:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("PRINCIPAL"); visit(pg,"/admin/inspection-findings"); pg.get_by_role("tab",name="Needs a college response").click(); pg.wait_for_timeout(1200)
    pg.locator("main").get_by_role("button",name=re.compile("INSP-2026-001")).first.click(); pg.wait_for_timeout(1000)
    pg.locator("main").get_by_role("button",name="Add an action").click(); pg.wait_for_timeout(500)
    print("labels:",[l.inner_text()[:30] for l in pg.locator("main label").all() if l.is_visible()])
    autofill(pg,over={"Response":"We accept the finding. Assessment records will be signed by the examiner and the registrar at the end of every sitting from next term."}); blind_fill(pg)
    rep("RIN-011 draft",act(pg,"Save draft",fill=False,tick=False,wait=2500))
    print("  btns:",bt(pg)[-6:])
    for nm in ("Submit to the inspector","Submit"):
        if pg.locator("main").get_by_role("button",name=re.compile(nm)).count(): rep("RIN-011 submit",act(pg,re.compile(nm),fill=False,tick=False,wait=3000)); break
    ins=s.ctx("REGULATORY_INSPECTOR"); visit(ins,"/admin/inspection-findings"); ins.get_by_role("tab",name="Needs the inspector").click(); ins.wait_for_timeout(1200)
    ins.locator("main").get_by_role("button",name=re.compile("INSP-2026-001")).first.click(); ins.wait_for_timeout(1000); print("inspector btns:",bt(ins)[-6:])
