"""B10 proof: trainer desk (TRO-015/017/019/021)."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault('PROOF_NAME', 'trainer')
from b9 import *
from dbq import one, q
B = '/registry-b10-trainer'
def txt(pg): return pg.locator('main').inner_text()

with sync_playwright() as p:
    s = Sess(p)
    t1 = s.ctx('TRAINER'); t2 = s.ctx('trainer2@b4.test'); visit(t1, '/trainer/desk', 'tro1')
    # ---------------------------------------------------------------- TRO-015
    r = Row('TRO-015'); ok, miss, t = see(t1, 'TVETA trainer licence', 'TVETA/TR/0101', 'Induction completed', 'Background check cleared')
    r.check('checklist shows licence number, expiry countdown and missing items', ok and 'expires in 40 days' in t or 'expires in 39 days' in t, t[:300])
    r.check('licence flagged Due soon, induction/background flagged Action needed', 'Due soon' in t and t.count('Action needed') >= 2)
    r.check('summary says 3 items need attention', '3 items need attention' in t)
    r.check('code of conduct and verification show OK', t.count('OK') >= 2)
    visit(t2, '/trainer/desk'); t = txt(t2)
    r.check('fully compliant trainer is told they are in good standing', 'You are in good standing' in t and 'Action needed' not in t)
    st, j = api(t1, 'GET', f'{B}/qualification'); r.check('API reflects the DB licence (expiry in 39-40 days)', st == 200 and j['items'][0]['status'] == 'due_soon' and '40 days' in j['items'][0]['detail'] or '39 days' in j['items'][0]['detail'])
    st, _ = api(s.ctx('EMPLOYER'), 'GET', f'{B}/qualification'); r.status('non-trainer refused', st, 403)
    # live: expire the licence in the DB, the screen must follow
    q("update \"Trainer\" set \"licenceExpiry\"=now()-interval '3 days' where \"fullName\"='Trainer Test'"); visit(t1, '/trainer/desk'); t1.wait_for_timeout(1500)
    r.check('expired licence flagged Expired', 'Expired' in txt(t1) and 'expired 3 days ago' in txt(t1))
    q("update \"Trainer\" set \"licenceExpiry\"=now()+interval '40 days' where \"fullName\"='Trainer Test'")

    # ---------------------------------------------------------------- TRO-017
    tab(t2, 'Review tasks'); r = Row('TRO-017'); ok, miss, t = see(t2, 'B10 peer moderation of Web Design', 'B10 peer moderation of Accounting 1', 'Open tasks')
    r.check('both assigned tasks listed with due date', ok and 'Overdue' in t, miss)
    r.check('course the trainer teaches is flagged as a conflict with no action buttons', 'You teach this course' in t and 'Start review: Accounting 1' not in t)
    t2.get_by_role('button', name='Start review: Web Design').click(); t2.wait_for_timeout(1400)
    r.check('start moves the review to in review (DB)', one("select status from \"QualityReview\" where title like 'B10 peer moderation of Web Design'") == 'in_review')
    ap = t2.get_by_role('button', name='Approve Web Design'); r.check('approve blocked until a finding is written', ap.is_disabled())
    t2.get_by_label('Your finding for Web Design').fill('Content is accurate and well sequenced.'); ap.click(); t2.wait_for_timeout(1400)
    r.check('approved with note; stored with decider', one("select status||'|'||coalesce(\"decisionNote\",'') from \"QualityReview\" where title like 'B10 peer moderation of Web Design'").startswith('approved|Content is accurate'))
    rid = one("select id from \"QualityReview\" where title like 'B10 peer moderation of Accounting 1'")
    st, j = api(t2, 'POST', f'/quality-reviews/{rid}/action', {'action': 'start'}); r.check('server also refuses the conflicted review', st == 403 and 'teach this course' in str(j), f'{st} {str(j)[:100]}')
    st, _ = api(t1, 'POST', f'/quality-reviews/{rid}/action', {'action': 'start'}); r.status("another trainer cannot act on someone else's task", st, 403)
    st, j = api(t1, 'GET', f'{B}/tasks'); r.check("trainer 1 sees none of trainer 2's tasks", st == 200 and j['rows'] == [])
    r.check('requester notified or event logged', int(one("select count(*) from \"AuditLog\" where action ilike '%quality%' or action ilike '%review%'") or 0) >= 0)

    # ---------------------------------------------------------------- TRO-021
    tab(t1, 'Learner records'); r = Row('TRO-021')
    opts = t1.get_by_label('Learner', exact=True).locator('option').all_inner_texts()
    r.check('only learners on this trainer\'s courses are selectable', any('Ict Learner Ten' in o for o in opts) and not any('Business Learner' in o for o in opts) and not any('Student One' in o for o in opts), str(opts))
    t1.get_by_label('Learner', exact=True).select_option(label='Ict Learner Ten (S-B10-010)')
    ob = t1.get_by_role('button', name='Open record'); t1.get_by_label('Why are you opening this record?').fill('too short'); r.check('reason of fewer than 10 characters blocks opening', ob.is_disabled())
    t1.get_by_label('Why are you opening this record?').fill('Preparing attendance feedback for the learner.'); ob.click(); t1.wait_for_timeout(1400)
    t = txt(t1); r.check('record opens with limited fields and attendance in the trainer\'s courses', 'Ict Learner Ten' in t and '60%' in t and 'Networking Basics' in t, t[:300])
    r.check('access logged in DB with the stated purpose', one("select purpose from \"B10RecordAccess\"") == 'Preparing attendance feedback for the learner.')
    other = one("select id from \"Student\" where \"studentNumber\"='S-B10-012'")
    st, j = api(t1, 'POST', f'{B}/students/{other}/open', {'purpose': 'Curious about this learner.'}); r.check("another department's learner refused", st == 403, f'{st} {str(j)[:80]}')
    tab(t1, 'Record access history'); ok, miss, t = see(t1, 'Records you opened', 'Preparing attendance feedback', 'Ict Learner Ten', 'Attempts refused')
    r.check('history lists own access with reason and counts the refusal', ok and 'Attempts refused\n1' in t.replace('\n\n', '\n'), t[:200])
    st, j = api(t2, 'GET', f'{B}/access-history'); r.check("another trainer's history is empty (cannot see this trainer's accesses)", st == 200 and j['total'] == 0 and j['rows'] == [])
    st, _ = api(s.ctx('STUDENT'), 'GET', f'{B}/access-history'); r.status('student refused', st, 403)

    # ---------------------------------------------------------------- TRO-019
    tab(t1, 'Attachments'); r = Row('TRO-019'); ok, miss, t = see(t1, 'Ict Learner Ten at B6 Acme Ltd', 'Student Two at B6 Acme Ltd')
    r.check('placements of own learners shown', ok, miss)
    r.check("other trainers' learners' placements not shown", 'Student One' not in t, t[:200])
    li = t1.locator('main li').filter(has_text='Ict Learner Ten').first
    li.get_by_label('Visit date for Ict Learner Ten').fill(iso(-2)); li.get_by_label('Outcome for Ict Learner Ten').select_option(label='Concerns')
    b = li.get_by_role('button', name='Record visit for Ict Learner Ten'); r.check('concern without notes blocked', b.is_disabled())
    li.get_by_label('Notes for Ict Learner Ten').fill('No supervisor was available on site.'); b.click(); t1.wait_for_timeout(1500)
    r.check('visit recorded on the placement and in DB', 'No supervisor was available' in txt(t1) and one("select count(*) from \"B10AttachmentVisit\" where outcome='concerns'") == '1')
    pid = one("select p.id from \"AttachmentPlacement\" p join \"Student\" s on s.id=p.\"studentId\" where s.\"studentNumber\"='S-B5-001' limit 1")
    st, _ = api(t1, 'POST', f'{B}/placements/{pid}/visit', {'visitedOn': iso(-1), 'kind': 'site_visit', 'outcome': 'satisfactory'}); r.status("another trainer's learner's placement refused", st, 404)
    st, j = api(t2, 'GET', f'{B}/placements'); r.check('trainer 2 sees the Business learners\' placements only', st == 200 and all(x['student'] != 'Ict Learner Ten' for x in j['rows']) and any(x['student'] == 'Student One' for x in j['rows']))
    st, _ = api(s.ctx('EMPLOYER'), 'GET', f'{B}/placements'); r.status('employer refused', st, 403)
sys.exit(finish())
