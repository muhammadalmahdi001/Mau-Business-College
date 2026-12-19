import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("EMPLOYER")
    visit(pg,"/employer/feedback")
    print("trainees:",pg.get_by_label("Trainee").locator("option").all_inner_texts())
    rep("EMP-006",act(pg,"Send feedback",tick=False,over={"Trainee":"Student Two","Feedback covers up to":(date.today()-timedelta(days=1)).isoformat()}))
    print("   sent list:",pg.locator("main").inner_text()[-200:].replace("\n"," | "))
    visit(pg,"/employer/completion")
    pg.get_by_role("button",name="Confirm completion").first.click(); pg.wait_for_timeout(800)
    rep("EMP-008",act(pg,"Send confirmation",tick=False,over={"Hours worked":"320","Days absent":"2","Skill 1":"Wiring a distribution board safely"}))
    print("   status:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("SENT|REVIEW|ready|Sent|confirmed",l,re.I)][:4])
