import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def tabtext(pg,n=420):
    m=pg.locator("main").inner_text(); i=m.rfind("Retention periods"); return m[-n:].replace("\n"," | ")
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/retention-desk")
    pg.get_by_role("tab",name="Close cases").click(); pg.wait_for_timeout(1000)
    print("close tab:",pg.locator("main").inner_text()[:360].replace("\n"," | "))
    rep("CNL-012 close",act(pg,"Close case",tick=False))
    pg.get_by_role("tab",name="Past retention").click(); pg.wait_for_timeout(1000)
    print("past tab:",pg.locator("main").inner_text()[:520].replace("\n"," | "))
    rep("DPR-033 propose",act(pg,"Send for approval",tick=False))
    for t in ("Proposals","Retention periods"):
        pg.get_by_role("tab",name=t).click(); pg.wait_for_timeout(1000); print(t,":",pg.locator("main").inner_text()[:420].replace("\n"," | "))
