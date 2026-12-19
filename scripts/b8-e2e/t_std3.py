import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); fo=s.ctx("FINANCE_OFFICER"); visit(fo,"/admin/scholarship-committee"); fo.get_by_role("tab",name="Open a new one").click(); fo.wait_for_timeout(1500)
    rep("STD-017 open",act(fo,"Open for applications",over={"Title":"B8 Merit bursary","Sponsor":"B8 Alumni Fund","Amount per student":"20000","Number of places":"2","Applications open":date.today().isoformat(),"Applications close":(date.today()+timedelta(days=30)).isoformat()},tick=True,wait=3000))
    st=s.ctx("STUDENT"); visit(st,"/student/scholarships"); print("student sees:",st.locator("main").inner_text()[120:620].replace("\n"," | ")); print(" btns:",[b.inner_text()[:26] for b in st.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-6:])
