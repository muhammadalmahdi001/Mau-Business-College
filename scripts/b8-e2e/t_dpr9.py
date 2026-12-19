import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg):
    visit(pg,"/admin/data-protection-desk"); pg.get_by_role("tab",name="Retention and deletion").click(); pg.wait_for_timeout(1000)
def lab(pg): return [l.inner_text().split("\n")[0][:26] for l in pg.locator("main label").all() if l.is_visible()]
def bt(pg): return [b.inner_text().split("\n")[0][:26] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-8:]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); go(pg)
    #rep("DPR-031 schedule",act(pg,"Schedule missing reviews",fill=False,tick=False))
    #rep("DPR-032 overdue",act(pg,"Mark overdue",fill=False,tick=False))
    go(pg); pg.locator("main").get_by_role("button",name="Do this review").first.click(); pg.wait_for_timeout(500)
    print("review btns:",[b.inner_text()[:26] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()])
    rep("DPR-031 review",act(pg,"Record",over={"What you checked":"Checked the retention rule against current records; nothing is held past the period."},tick=False,wait=2500))
    go(pg); pg.locator("main").get_by_role("button",name="Record a deletion").first.click(); pg.wait_for_timeout(500)
    rep("DPR-030 deletion",act(pg,"Save",over={"Records deleted":"12","Reference":"B8-JOB-1","Date":(date.today()-timedelta(days=1)).isoformat()},tick=False,wait=2500))
    go(pg); calls=[]; pg.on("response",lambda r: calls.append(f"{r.status} {r.url.split('/api')[-1][:50]}") if "/api/" in r.url and r.request.method=="GET" and "cert" in r.url.lower() else None)
    pg.locator("main").get_by_role("button",name="Certificate").first.click(); pg.wait_for_timeout(2000); print("cert calls:",calls, [l for l in pg.locator("main").inner_text().split("\n") if re.search("SHA|certificate|Certificate",l)][:3])
