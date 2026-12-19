import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
res={}
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER")
    visit(pg,"/admin/quality-assurance-desk")
    pg.get_by_role("tab",name="Policy reviews").click(); pg.wait_for_timeout(1500)
    pg.get_by_label("Show").select_option(label="All policies"); pg.wait_for_timeout(1200)
    pg.get_by_role("button",name="Change the cycle").click(); pg.wait_for_timeout(500)
    def vis_buttons(): return [b.inner_text()[:40] for b in pg.get_by_role("button").all() if b.is_visible()][-6:]
    print("labels:",[l.inner_text()[:35] for l in pg.locator("label").all() if l.is_visible()][-6:], vis_buttons())
    pg.get_by_label(re.compile("Review every")).fill("18")
    save=[b for b in pg.get_by_role("button").all() if b.is_visible() and re.search("Save|Set|Update",b.inner_text())]
    print("save-like:",[b.inner_text() for b in save])
    save[-1].click(); pg.wait_for_timeout(2000)
    b=pg.inner_text("main"); res["QMS-020 cycle changed to 18 months"]="every 18 months" in b
    pg.get_by_role("button",name="Start a review").click(); pg.wait_for_timeout(500)
    print("labels2:",[l.inner_text()[:35] for l in pg.locator("label").all() if l.is_visible()][-6:], vis_buttons())
    rv=pg.get_by_label(re.compile("Reviewer")); print("reviewers:",rv.locator("option").all_inner_texts())
    rv.select_option(index=1)
    from datetime import date,timedelta
    d=(date.today()+timedelta(days=30)).isoformat()
    try: pg.get_by_label(re.compile("Finish by")).fill(d)
    except Exception as e: print("date fill err",str(e)[:100])
    op=[b for b in pg.get_by_role("button").all() if b.is_visible() and re.search("Open|Start|Begin",b.inner_text()) and "Start a review"!=b.inner_text()]
    print("open-like:",[b.inner_text() for b in op]); op[-1].click(); pg.wait_for_timeout(2200)
    b=pg.inner_text("main"); res["QMS-020 review opened"]=bool(re.search("Review opened|in review|Being reviewed|Reviewer",b)); print(b[b.find("Past reviews")-300:b.find("Past reviews")+500] if "Past reviews" in b else b[-500:])
    print(res,pg.bad,pg.errs)
