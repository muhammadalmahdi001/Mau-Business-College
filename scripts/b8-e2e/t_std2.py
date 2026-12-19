import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); fo=s.ctx("FINANCE_OFFICER"); visit(fo,"/admin/scholarship-committee"); fo.get_by_role("tab",name="Open a new one").click(); fo.wait_for_timeout(1500)
    print([ (e.evaluate("e=>e.tagName+':'+(e.type||'')"), e.evaluate("e=>(e.closest('label')||e.parentElement).innerText.split('\\n')[0].slice(0,30)")) for e in fo.locator("main input:visible, main select:visible, main textarea:visible").all()])
