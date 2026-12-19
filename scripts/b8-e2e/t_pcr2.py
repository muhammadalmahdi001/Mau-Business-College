import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/placement-completion-review")
    pg.get_by_role("tab",name="To review").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Send back with a query").first.click(); pg.wait_for_timeout(700)
    print("form labels:",[l.inner_text()[:30] for l in pg.locator("main label").all() if l.is_visible()],[b.inner_text()[:26] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()])
    rep("ATT-013 send back",act(pg,"Send",tick=False,over={}))
    pg.get_by_role("tab",name="Sent back").click(); pg.wait_for_timeout(1000); print("  sent back tab:",pg.locator("main").inner_text()[100:380].replace("\n"," | "))
    pe=s.ctx("EMPLOYER"); visit(pe,"/employer/completion"); t=pe.locator("main").inner_text(); print("employer sees:",[l for l in t.split("\n") if re.search("query|sent back|SENT BACK|Answer|answer",l,re.I)][:4])
    print("emp btns:",[b.inner_text()[:26] for b in pe.locator("main").get_by_role("button").all() if b.is_visible()][:6])
    for name in ("Answer the query","Confirm completion","Reconfirm"):
        if pe.locator("main").get_by_role("button",name=name).count():
            pe.locator("main").get_by_role("button",name=name).first.click(); pe.wait_for_timeout(700); rep("EMP resubmit",act(pe,"Send confirmation",tick=False,over={"Hours worked":"330","Days absent":"2","Skill 1":"Wiring a distribution board safely"})); break
    pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/placement-completion-review"); pg.get_by_role("tab",name="To review").click(); pg.wait_for_timeout(1000)
    rep("ATT-013 accept",act(pg,"Accept",fill=False,tick=False))
    pg.get_by_role("tab",name="Accepted").click(); pg.wait_for_timeout(1000); print("  accepted tab:",pg.locator("main").inner_text()[100:360].replace("\n"," | "))
