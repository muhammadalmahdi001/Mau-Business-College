import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/counselling-casework-desk")
    pg.on("response",lambda r: print("RESP",r.status,r.request.url.split('/api')[-1][:60],r.text()[:140]) if r.request.method=="POST" else None)
    pg.get_by_role("tab",name="Closing cases").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Record contact or close").first.click(); pg.wait_for_timeout(500)
    autofill(pg); [c.check() for c in pg.locator("main input[type=checkbox]:visible").all()]
    print("labels:",[l.inner_text()[:40] for l in pg.locator("main label").all() if l.is_visible()])
    fu=pg.get_by_label(re.compile("Follow-up date|follow-up on|Follow up",re.I))
    if fu.count(): fu.first.fill((date.today()+timedelta(days=30)).isoformat())
    print("CNL-008 close:",submit(pg,"Close the case",wait=3000))
    t=pg.locator("main").inner_text(); print([l for l in t.split("\n") if re.search("Closed|closed|checked|verif",l)][:5])
