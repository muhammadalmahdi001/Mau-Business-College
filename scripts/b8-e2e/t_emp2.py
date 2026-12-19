import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("EMPLOYER")
    visit(pg,"/employer/feedback")
    rep("EMP-006",act(pg,"Send feedback",tick=False,over={"Feedback covers up to":(date.today()-timedelta(days=1)).isoformat()}))
    visit(pg,"/employer/completion")
    pg.get_by_role("button",name="Confirm completion").first.click(); pg.wait_for_timeout(800)
    print("labels:",[l.inner_text()[:30] for l in pg.locator("main label").all() if l.is_visible()])
    print("btns:",[b.inner_text()[:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()])
    m=pg.locator("main").inner_text(); i=m.find("Hours worked"); print(m[i-100:i+500].replace("\n"," | "))
