import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("CAREER_OFFICER"); visit(pg,"/admin/survey-studio")
    pg.get_by_role("tab",name="All surveys").click(); pg.wait_for_timeout(900)
    pg.get_by_role("button",name=re.compile("B8 graduate")).first.click(); pg.wait_for_timeout(1000)
    rep("CAR-005 publish",act(pg,"Publish and invite",fill=False,tick=False,wait=3000))
    pg.get_by_role("tab",name="New survey").click(); pg.wait_for_timeout(900)
    pg.get_by_label("Kind of survey").select_option(label="Career-programme evaluation")
    pg.wait_for_timeout(600)
    pg.get_by_label("Title",exact=True).fill("B8 career programme evaluation")
    pg.get_by_label("Closing date").fill((date.today()+timedelta(days=40)).isoformat())
    try: pg.get_by_label("Why you are asking").fill("B8 browser test: to evaluate how useful career guidance is.")
    except Exception: pass
    rep("CAR-010 draft",act(pg,"Save as draft",fill=False,tick=False))
    pg.get_by_role("tab",name="All surveys").click(); pg.wait_for_timeout(1000); m=pg.locator("main").inner_text()
    print("  list:",[l for l in m.split("\n") if "B8" in l][:3])
