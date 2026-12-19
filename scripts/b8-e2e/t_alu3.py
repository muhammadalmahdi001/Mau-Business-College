import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ALUMNUS")
    visit(pg,"/alumni/profile"); rep("ALU-001",act(pg,"Save profile",over={"Short bio":"Electrical technician, B8 browser test bio.","Industry":"Energy","Graduation year":"2024"},tab="My details",tick=False))
    visit(pg,"/alumni/surveys"); pg.get_by_role("button",name="Answer the survey").first.click(); pg.wait_for_timeout(800)
    pg.locator("main input[type=checkbox]").first.check(force=True)
    rep("ALU-004",act(pg,"Send my answers",tick=False))
    print("  state:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("ANSWERED|thank|received|Open",l)][:4])
