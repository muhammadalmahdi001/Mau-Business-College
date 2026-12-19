import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def bt(pg): return [b.inner_text().split("\n")[0][:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p); st=s.ctx("STUDENT"); visit(st,"/student/scholarships")
    st.locator("main").get_by_role("button",name="Apply").first.click(); st.wait_for_timeout(1000)
    print("apply labels:",[l.inner_text()[:30] for l in st.locator("main label").all() if l.is_visible()],bt(st)[-5:])
    rep("STD-017 apply",act(st,"Send application",over={"Why are you applying":"I am a second year student and my family cannot cover the fees this term because of the drought; the bursary would let me finish the programme without deferring. I attend every class and have good marks."},tick=True,wait=3000))
    fo=s.ctx("FINANCE_OFFICER"); visit(fo,"/admin/scholarship-committee"); fo.get_by_role("tab",name="Applications").click(); fo.wait_for_timeout(1200)
    sel=fo.get_by_label("Opportunity"); sel.select_option(index=1); fo.wait_for_timeout(1500)
    print("committee:",fo.locator("main").inner_text()[200:620].replace("\n"," | ")); print(" btns:",bt(fo)[-8:])
