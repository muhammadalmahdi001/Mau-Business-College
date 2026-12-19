import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/retention-desk")
    pg.get_by_role("tab",name="Proposals").click(); pg.wait_for_timeout(1200)
    print("btns:",[b.inner_text()[:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][:6])
    rep("CNL-012 dispose",act(pg,"Carry out disposal",fill=False,tick=False))
    for nm in ("Yes, carry out","Yes, dispose","Yes"):
        if pg.locator("main").get_by_role("button",name=re.compile(nm)).count():
            rep("  confirm",act(pg,nm,fill=False,tick=False,wait=3000)); break
    print(pg.locator("main").inner_text()[250:560].replace("\n"," | "))
