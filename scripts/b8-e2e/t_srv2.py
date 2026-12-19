import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("CAREER_OFFICER"); visit(pg,"/admin/survey-studio")
    pg.get_by_role("tab",name="New survey").click(); pg.wait_for_timeout(900)
    pg.get_by_label("Title",exact=True).fill("B8 graduate outcome survey")
    pg.get_by_label("Closing date").fill((date.today()+timedelta(days=40)).isoformat())
    try: pg.get_by_label("Why you are asking").fill("B8 browser test: to learn where graduates are working a year after they finish.")
    except Exception as e: print("why",str(e)[:60])
    sel=pg.get_by_label("Kind of survey"); print("kinds:",sel.locator("option").all_inner_texts())
    for k in ("Graduate","Career"):
        pass
    rep("CAR-005 draft",act(pg,"Save as draft",fill=False,tick=False))
    pg.get_by_role("tab",name="All surveys").click(); pg.wait_for_timeout(1200)
    m=pg.locator("main").inner_text(); print("  list has new:", "B8 graduate outcome survey" in m); print("  btns:",[b.inner_text()[:22] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][:12])
    # open it and publish
    pg.get_by_role("button",name=re.compile("B8 graduate")).first.click(); pg.wait_for_timeout(1200)
    print("  detail btns:",[b.inner_text()[:24] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][:10])
