"""SCR-001 — systematic object-level access sweep (reads).
Every GET route that takes an id is called as low-privilege people with ids that belong to ONE victim (student@b4.test).
A leak = a 200 whose body contains the victim's e-mail, user id, student id, student number or name. Writes are covered per feature (B9-B12 proofs)."""
import sys, os, re, json, time, urllib.request, urllib.error, collections
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'b10-e2e'))
from dbq import q, one
PW = "B4-smoke-Password-2026!"; BASE = os.environ.get('B10_WEB', 'http://127.0.0.1:5200')
def call(method, path, tok=None):
    req = urllib.request.Request(BASE + path, method=method, headers={'content-type': 'application/json', **({'authorization': 'Bearer ' + tok} if tok else {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r: return r.status, r.read().decode('utf8', 'replace')
    except urllib.error.HTTPError as e: return e.code, e.read().decode('utf8', 'replace')
    except Exception as e: return 0, str(e)
def login(email):
    req = urllib.request.Request(BASE + '/api/auth/login', method='POST', data=json.dumps({'email': email, 'password': PW}).encode(), headers={'content-type': 'application/json'})
    return json.loads(urllib.request.urlopen(req).read())['token']
V = os.environ.get('VICTIM', 'student@b4.test'); PEER = os.environ.get('PEER', 'student11@b10.test'); uid = one(f"select id from \"User\" where email='{V}'"); sid = one(f"select id from \"Student\" where \"userId\"='{uid}'") or ''
tid = one(f"select id from \"Trainer\" where \"userId\"='{uid}'") or ''
num = one(f"select \"studentNumber\" from \"Student\" where id='{sid}'") if sid else None; name = (one(f"select \"fullName\" from \"Student\" where id='{sid}'") if sid else one(f"select \"fullName\" from \"Trainer\" where id='{tid}'")) or None
markers = [m for m in [V, uid, sid, tid, num, name] if m]
cols = q("select table_name||'|'||column_name from information_schema.columns where table_schema='public' and column_name in ('userId','studentId','raisedById','ownerUserId','studentUserId','createdById','submittedById','applicantId','requesterId','learnerId','authorId','subjectUserId','trainerId','instructorId','assessorId','markerId','facilitatorId')")
pool = collections.defaultdict(list)
for c in cols:
    t, col = c.split('|'); owner = sid if col in ('studentId', 'learnerId') else tid if col in ('trainerId', 'instructorId', 'assessorId', 'markerId', 'facilitatorId') else uid
    if not owner: continue
    ids = q(f"select id from \"{t}\" where \"{col}\"='{owner}' limit 4")
    if ids: pool[t] += [i for i in ids if i not in pool[t]]
routes = [r for r in json.load(open('/tmp/routes.json')) if r['method'] == 'get' and ':' in r['path'] and not r['path'].startswith('/api/auth')]
def candidates(path):
    toks = {re.sub(r's$', '', t) for seg in path.split('/') if not seg.startswith(':') for t in seg.split('-') if len(t) >= 4 and t != 'registry'}
    near = [i for t, ids in pool.items() if any(k in t.lower() for k in toks) for i in ids]
    rest = [i for ids in pool.values() for i in ids if i not in near]
    return list(dict.fromkeys(near + [uid, sid or uid, tid or uid] + rest))[:60]
named = {'userId': uid, 'studentId': sid or uid, 'trainerId': tid or uid, 'studentUserId': uid, 'learnerId': sid}
attackers = {'peer': login(PEER), 'alumnus': login('alumnus2@b4.test'), 'employer': login('employer2@b4.test'), 'nobody (no token)': None}
ACCEPTED = {'/api/courses/:id': 'course record read by another trainer: carries the instructor reference ids only, no e-mail, phone or name; students outside the course, alumni, employers and anonymous callers are refused',
            '/api/registry-iam/profile/:id': 'shows display name only, by design (IAM045: set profile to private to hide it); e-mail, phone and photo stay hidden'}
victim_tok = login(V)
# stage 1: which (route, id) pairs does the owner really get an answer for?
valid = []  # (route, path, victim_body)
t0 = time.time()
for r in routes:
    params = re.findall(r':(\w+)', r['path'])
    for cand in candidates(r['path']):
        path = r['path']
        for p_ in params: path = path.replace(':' + p_, named.get(p_, cand), 1)
        st, body = call('GET', path.split('?')[0], victim_tok)
        if st == 200 and len(body) > 20 and not any(v[1] == path for v in valid): valid.append((r['path'], path.split('?')[0], body))
    if time.time() - t0 > 700: print('stage 1 time limit'); break
owner_hits = {v[0] for v in valid}
identity_routes = {v[0] for v in valid if any(m in v[2] and m not in v[1] for m in markers)}
print('stage 1: owner answered', len(valid), 'route/id pairs on', len(owner_hits), 'routes;', len({v[0] for v in valid if any(m in v[2] and m not in v[1] for m in markers)}), 'of them show the victim by name, e-mail or id')
leaks, probes, ok200, unknown = [], 0, 0, 0
neutral = set()
for route, path, vbody in valid:
    for who, tok in attackers.items():
        st, body = call('GET', path, tok); probes += 1
        if st == 429: unknown += 1; time.sleep(1); continue
        if st == 200:
            ok200 += 1
            hit = [m for m in markers if m in body and m not in path]
            same = body == vbody and len(body) > 20
            if same and not hit: neutral.add(route)
            if hit: leaks.append({'route': route, 'as': who, 'url': path, 'markers': hit[:2] or ['identical to owner response'], 'bytes': len(body), 'kind': 'identity' if hit else 'same-as-owner'})
print('answers that are the same for everyone (caller-scoped defaults such as "not enrolled"), no personal data:', len(neutral), 'routes')
print(json.dumps({'routes': len(routes), 'probes': probes, 'http200': ok200, 'throttled': unknown, 'leaks': len(leaks)}))
seen = set()
for l in leaks:
    k = (l['route'], l['as'])
    if k in seen: continue
    seen.add(k); print('LEAK', l['as'], l['route'], l['markers'])
json.dump({'routes': len(routes), 'probes': probes, 'leaks': leaks, 'accepted': ACCEPTED, 'owner_control_routes': sorted(owner_hits), 'caller_scoped_routes': sorted(neutral)}, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'docs', 'b12-proof', 'idor-sweep-' + V.split('@')[0] + '.json'), 'w'), indent=1)
bad = [l for l in leaks if l['route'] not in ACCEPTED]
for route, why in ACCEPTED.items(): print('ACCEPTED', route, '-', why)
print('UNACCEPTED LEAKS:', len(bad))
sys.exit(1 if bad or len(identity_routes) < 5 else 0)
