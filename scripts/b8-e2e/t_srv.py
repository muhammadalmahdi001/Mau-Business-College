import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("CAREER_OFFICER"); visit(pg,"/admin/survey-studio")
    rep("CAR-005 draft",act(pg,"Save as draft",tab="New survey",over={"Title":"B8 graduate outcome survey","Closing date":(date.today()+timedelta(days=40)).isoformat()}))
    pg.get_by_role("tab",name="All surveys").click(); pg.wait_for_timeout(1200); m=pg.locator("main").inner_text(); print("  list:",m[m.find("Survey")-0:][:420].replace("\n"," | "))
    print("  btns:",[b.inner_text()[:22] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][:12])
    pg.get_by_role("tab",name="Results").click(); pg.wait_for_timeout(800)
    sel=pg.get_by_label("Survey",exact=True); print("  result options:",sel.locator("option").all_inner_texts())
    sel.select_option(index=1); pg.wait_for_timeout(1800); print("  results:",pg.locator("main").inner_text()[-420:].replace("\n"," | "), pg.bad)
