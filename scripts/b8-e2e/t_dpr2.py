import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def ticks(pg,names):
    for n in names:
        try: pg.locator("main").get_by_label(n,exact=True).first.check(timeout=800)
        except Exception as e: print("tick fail",n)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); visit(pg,"/admin/data-protection-desk")
    pg.get_by_role("tab",name="Lawful basis").click(); pg.wait_for_timeout(900)
    pg.locator("main").get_by_role("button",name="Register an activity").click(); pg.wait_for_timeout(500)
    autofill(pg,over={"Activity":"B8 alumni newsletter list"}); blind_fill(pg); ticks(pg,["contact","alumni"])
    rep("DPR-004 register",act(pg,"Send for approval",fill=False,tick=False))
    pg.locator("main").get_by_role("button",name="Check whether a purpose is all").click(); pg.wait_for_timeout(500)
    ticks(pg,["contact"]); autofill(pg); blind_fill(pg)
    rep("DPR-007 purpose",act(pg,"Check",fill=False,tick=False))
    print("  result:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("allowed|not allowed|compatible|purpose",l,re.I)][:4])
    rep("DPR-004 yearly",act(pg,"Record yearly review",fill=True,tick=False))
