import sys; sys.path.insert(0,'/home/claude/e2e')
from crawl import *
open('/tmp/ev_b8.txt','w').write("b8 evidence "+str(time.time()))
with sync_playwright() as p:
    s=Sess(p)
    for who,path in [("CAREER_OFFICER","/admin/survey-studio"),("CAREER_OFFICER","/admin/communications-desk"),("CAREER_OFFICER","/admin/data-sharing-desk"),("COUNSELLOR","/admin/retention-desk")]:
        print("##",who,path); show(crawl(s,who,path))
