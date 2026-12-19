import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("CAREER_OFFICER"); visit(pg,"/admin/survey-studio")
    pg.get_by_role("tab",name="New survey").click(); pg.wait_for_timeout(1000)
    print([l.inner_text()[:28] for l in pg.locator("main label").all() if l.is_visible()])
    for el in pg.locator("main input:visible, main select:visible, main textarea:visible").all():
        print(el.evaluate("e=>[e.tagName,e.type,e.value,e.min||'',e.max||'',(e.closest('label')||{}).innerText||e.getAttribute('aria-label')||e.placeholder||''].join('|').slice(0,90)"))
