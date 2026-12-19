import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
open('/tmp/ev_manual2.txt','w').write("B7 evidence upload from browser test "+str(time.time()))
res={}
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER")
    visit(pg,"/admin/quality-assurance-desk")
    # --- QMS-029 audit closure
    pg.get_by_role("tab",name="Audit closure").click(); pg.wait_for_timeout(1500)
    pg.get_by_role("button",name="Remind verifiers who are late").click(); pg.wait_for_timeout(1800)
    b=pg.inner_text("body"); res["QMS-029 chase msg"]="Verifiers reminded" in b
    res["QMS-029 close disabled w/ reason"]= pg.get_by_role("button",name="Close the audit").first.is_disabled() and "still need a verified fix" in pg.inner_text("body")
    pg.screenshot(path="/home/claude/shots/qms029.png")
    # --- QMS-033 evidence
    pg.get_by_role("tab",name="Evidence register").click(); pg.wait_for_timeout(1200)
    pg.get_by_role("button",name="Add evidence").first.click(); pg.wait_for_timeout(600)
    pg.get_by_label(re.compile("^Title")).fill("Browser test evidence B8")
    print("form labels:",[l.inner_text()[:30] for l in pg.locator("label").all() if l.is_visible()][-14:])
    fi=pg.locator("input[type=file]"); print("file inputs:",fi.count())
    print(pg.inner_text("main")[-900:])

    print(res)
