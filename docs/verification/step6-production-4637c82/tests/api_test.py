from h import *
from concurrent.futures import ThreadPoolExecutor
import jwt, datetime
PW = 'pw-' + uuid.uuid4().hex
admin = User('admin', secret('admin-password'))
with ThreadPoolExecutor(6) as ex:
	staff, manager, manager2, other, victim, admin2 = ex.map(lambda n: User(f'{n}.{RUN}', PW, create=True), ['staff', 'manager', 'manager2', 'other', 'victim', 'admin2'])
for m in (manager, manager2): assert admin.patch(f'/api/admin/users/{m.id}/roles', business_role='manager').s == 200
N = lambda p: f'{p}{RUN}'
emp = lambda u, **d: u.add('employees', {'name': N('emp '), **d})
cnt = lambda t, w='true', *a: one(f'SELECT count(*) FROM {t} WHERE {w}', *a)

# ---- auth ----
@case('TC-BA-07-01', 'sign up')
def _(c):
	n = N('new.'); r = User().call('POST', '/api/auth/sign-up', {'name': n, 'pass': PW, 'pass_confirm': PW})
	c(r.s == 201 and r.j['user_uuid'], '201 user_uuid', r)
	u = sql('SELECT * FROM items.users WHERE name=%s', n)[0]
	c((u['auth_role'], u['business_role'], u['current_status']) == ('normal', 'staff', 'active'), 'normal/staff/active', u['auth_role'] + u['business_role'])
	c(u['pass_hash'].startswith('$2') and '$12$' in u['pass_hash'], 'bcrypt work factor 12', u['pass_hash'][:7])
	c(cnt('logs.auth', "name=%s AND action='sign_up' AND status='success'", n) == 1, 'logs.auth sign_up success')
	cols = [x['column_name'] for x in sql('SELECT column_name FROM logs.items_data WHERE row_uuid=%s', u['uuid'])]
	c('pass_hash' not in cols and 'name' in cols, 'items_data without pass_hash', cols)
@case('TC-BA-07-02', 'duplicate name')
def _(c):
	r = User().call('POST', '/api/auth/sign-up', {'name': staff.name, 'pass': PW, 'pass_confirm': PW})
	c(r.s == 409 and r.code == 'unique_violation' and 'name' in r.j['errors'], '409 unique_violation', r.j)
	c(cnt('logs.auth', "name=%s AND action='sign_up' AND status='failure'", staff.name) == 1, 'logs.auth failure')
@case('TC-BA-07-03', 'password mismatch')
def _(c):
	r = User().call('POST', '/api/auth/sign-up', {'name': N('mm.'), 'pass': PW, 'pass_confirm': PW + 'x'})
	c(r.s == 400 and r.code == 'validation_failed' and 'pass_confirm' in r.j['errors'], '400 errors.pass_confirm', r.j)
@case('TC-BA-07-04', 'sign in success')
def _(c):
	r = staff.sign_in(); exp = datetime.datetime.fromisoformat(r.j['expires_at'].replace('Z', '+00:00')[:19] + '+00:00') - datetime.datetime.now(datetime.timezone.utc)
	c(850 < exp.total_seconds() < 905, 'access token 15 min', exp)
	c('pae_refresh=' in r.h['Set-Cookie'], 'Set-Cookie pae_refresh')
@case('TC-BA-07-05', 'sign in failure')
def _(c):
	a = User().call('POST', '/api/auth/sign-in', {'name': staff.name, 'pass': 'wrong-password'}); b = User().call('POST', '/api/auth/sign-in', {'name': N('nobody.'), 'pass': 'wrong-password'})
	c((a.s, a.code, b.s, b.code) == (401, 'invalid_credentials') * 2 and a.j['detail'] == b.j['detail'], 'both 401 invalid_credentials, same detail', (a, b))
	c(cnt('logs.auth', "name IN (%s,%s) AND action='sign_in' AND status='failure'", staff.name, N('nobody.')) == 2, 'logs.auth failure x2')
def mint(u, **o):
	now = int(time.time()); cl = jwt.decode(u.token, options={'verify_signature': False}); cl.update(o)
	return jwt.encode(cl, base64.b64decode(secret('signing-key')), algorithm='HS256')
@case('TC-BA-08-02', 'expired token')
def _(c):
	n = int(time.time()); r = staff.call('GET', '/api/auth/me', token=mint(staff, iat=n - 1000, nbf=n - 1000, exp=n - 100)); c((r.s, r.code) == (401, 'token_expired'), '401 token_expired', r)
	r = staff.call('GET', '/api/auth/me', token=staff.token[:-4] + 'AAAA'); c((r.s, r.code) == (401, 'unauthenticated'), 'bad signature 401 unauthenticated', r)
@case('TC-BA-08-03', 'role change applied per request')
def _(c):
	c(admin.patch(f'/api/admin/users/{admin2.id}/roles', auth_role='admin').s == 200, 'granted')
	c(admin2.get('/api/admin/users').s == 200, 'admin request with the old token')
	c(admin.patch(f'/api/admin/users/{admin2.id}/roles', auth_role='normal').s == 200, 'demoted')
	r = admin2.get('/api/admin/users'); c((r.s, r.code) == (403, 'forbidden'), 'next admin request 403', r)
@case('TC-BA-09-01', 'session lifecycle (refresh / sign out part)')
def _(c):
	u = User(other.name, PW); old = u.cookie; r = cookie_call('/api/auth/refresh', old); new = r.raw.cookies.get('pae_refresh')
	c(r.s == 200 and new and new != old and r.j['user']['uuid'] == u.id, 'refresh 200 with a new cookie', r)
	import hashlib; row = lambda t: sql('SELECT * FROM items.auth_sessions WHERE token_hash=%s', hashlib.sha256(t.encode()).hexdigest())[0]
	c(row(old)['revoked_at'] and row(old)['replaced_by'] == row(new)['uuid'], 'previous token revoked and replaced_by set')
	r = cookie_call('/api/auth/sign-out', new); c(r.s == 204 and 'max-age=0' in r.h['Set-Cookie'].lower(), 'sign out 204, cookie removed', r.h.get('Set-Cookie'))
	r = cookie_call('/api/auth/refresh', new); c((r.s, r.code) == (401, 'refresh_invalid'), '401 refresh_invalid', r)
	c(cookie_call('/api/auth/sign-out', None).s == 204, 'sign out without a cookie 204')
@case('TC-BA-09-02', 'reuse detection')
def _(c):
	u = User(other.name, PW); r = cookie_call('/api/auth/refresh', u.cookie); new = r.raw.cookies.get('pae_refresh')
	r = cookie_call('/api/auth/refresh', u.cookie); c((r.s, r.code) == (401, 'refresh_invalid'), 'rotated token 401', r)
	r = cookie_call('/api/auth/refresh', new); c((r.s, r.code) == (401, 'refresh_invalid'), 'whole family revoked', r)
@case('TC-BA-09-04', 'concurrent refresh')
def _(c):
	u = User(other.name, PW); r = parallel([lambda: cookie_call('/api/auth/refresh', u.cookie)] * 2)
	c(sorted(x.s for x in r) == [200, 401], 'one 200, the other 401', r)
@case('TC-BA-10-01', 'cookie attributes')
def _(c):
	s = staff.last.h['Set-Cookie'].lower(); c(all(a in s for a in ('httponly', 'secure', 'samesite=strict', 'path=/api/auth', 'max-age=')), 'attributes', s.split(';', 1)[1])
@case('TC-BA-10-02', 'origin mismatch')
def _(c): r = cookie_call('/api/auth/refresh', staff.cookie, origin='http://evil.example'); c((r.s, r.code) == (403, 'csrf_rejected'), '403', r)
@case('TC-BA-10-03', 'missing header')
def _(c): r = cookie_call('/api/auth/refresh', staff.cookie, csrf=None); c((r.s, r.code) == (403, 'csrf_rejected'), '403', r)
@case('TC-BA-10-04', 'preflight')
def _(c):
	r = R(requests.options(BASE + '/api/auth/refresh', headers={'Origin': ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-csrf-protection'}))
	c(r.s == 204 and r.h.get('Access-Control-Allow-Credentials') == 'true' and r.h.get('Access-Control-Allow-Origin') == ORIGIN, '204, credentials true', dict(r.h))
	r = R(requests.options(BASE + '/api/auth/refresh', headers={'Origin': 'http://evil.example', 'Access-Control-Request-Method': 'POST'})); c('Access-Control-Allow-Origin' not in r.h, 'foreign origin not allowed', dict(r.h))

# ---- authorization / users ----
@case('TC-BA-11-01', 'permission matrix')
def _(c):
	rs = [staff.get('/api/admin/users'), staff.get('/api/admin/registry/tables'), staff.post('/api/admin/announcements', title='x', body='y'), staff.post('/api/dashboard', body_markdown='x'), staff.post('/api/inventory/cleanup')]
	c(all((r.s, r.code) == (403, 'forbidden') for r in rs), 'staff -> admin endpoints 403', rs)
	r = admin.post(f'/api/inventory/verifications/{k()}/decision', decision='approve'); c((r.s, r.code) == (403, 'forbidden'), 'admin (staff) decision 403', r)
	r = admin.patch(f'/api/admin/users/{admin.id}/roles', business_role='manager'); c((r.s, r.code) == (403, 'self_role_change_forbidden'), 'own roles 403', r)
@case('TC-BA-11-02', 'generated endpoints denied')
def _(c):
	for p in ('/api/definition', '/api/tables/items/users'):
		a, b = R(requests.get(BASE + p)), admin.get(p); c((a.s, b.s) == (401, 403), p + ' 401 / 403', (a, b))
	a, b = R(requests.post(BASE + '/api/functions/' + k(), json={})), admin.call('POST', '/api/functions/' + k(), {}); c((a.s, b.s) == (401, 403), 'functions 401 / 403', (a, b))
@case('TC-BA-15-03', 'delete user')
def _(c):
	r = admin.delete(f'/api/admin/users/{victim.id}'); c(r.s == 200, '200', r)
	c(one('SELECT current_status FROM items.users WHERE uuid=%s', victim.id) == 'deleted', 'current_status deleted')
	c(cnt('items.auth_sessions', '"user"=%s AND revoked_at IS NULL', victim.id) == 0 and cnt('items.auth_sessions', '"user"=%s', victim.id) > 0, 'all sessions revoked')
@case('TC-BA-11-03', 'deleted user token')
def _(c): r = victim.get('/api/auth/me'); c((r.s, r.code) == (401, 'unauthenticated'), '401 unauthenticated', r)
@case('TC-BA-11-04', 'last admin')
def _(c):
	c(cnt('items.users', "auth_role='admin' AND current_status='active'") == 1, 'one active admin')
	r = admin.patch(f'/api/admin/users/{admin.id}/roles', auth_role='normal'); c((r.s, r.code) == (409, 'last_admin'), 'demote 409 last_admin', r)
	r = admin.delete(f'/api/admin/users/{admin.id}'); c((r.s, r.code) == (409, 'last_admin'), 'delete 409 last_admin', r)
@case('TC-BA-15-01', 'grant manager')
def _(c):
	r = admin.patch(f'/api/admin/users/{other.id}/roles', business_role='manager'); c(r.s == 200, '200', r)
	d = sql('SELECT column_name, value FROM logs.items_data WHERE mutation_uuid=%s', r.j['mutation_uuid']); c([(x['column_name'], x['value']['value']) for x in d] == [('business_role', 'manager')], 'items_data records business_role', d)
	admin.patch(f'/api/admin/users/{other.id}/roles', business_role='staff')
@case('TC-BA-15-02', 'self change')
def _(c): r = admin.patch(f'/api/admin/users/{admin.id}/roles', business_role='staff'); c((r.s, r.code) == (403, 'self_role_change_forbidden'), '403', r)

# ---- registry ----
@case('TC-BA-12-01', 'group_tags AND')
def _(c):
	r = R(requests.get(BASE + '/api/registry/enums?group_tags=auth&group_tags=role', headers={'Authorization': 'Bearer ' + staff.token})); c([e['name'] for e in r.j['data']] == ['auth_role'], 'only auth_role', [e['name'] for e in r.j['data']])
@case('TC-BA-12-02', 'exposure filter')
def _(c):
	r = staff.get('/api/registry/tables'); names = [t['name'] for t in r.j['data']]
	c('users' not in names and 'auth_sessions' not in names and 'employees' in names, 'users absent', names)
	c('pass_hash' not in r.raw.text and 'token_hash' not in r.raw.text and 'origin' not in r.j['data'][0], 'no hidden column, no origin')
	c(staff.get('/api/registry/tables', table_id=TID['users']).s == 404, 'users 404')
	seen, every = staff.get('/api/registry/dtos').j['data'], admin.get('/api/registry/dtos').j['data']; user_dto = {d['uuid'] for d in every if TID['users'] in json.dumps(d)}
	c(user_dto and not user_dto & {d['uuid'] for d in seen} and TID['users'] not in json.dumps(seen), 'a DTO with users exists and is not returned to staff', ([d['name'] for d in every], [d['name'] for d in seen]))
@case('TC-BA-12-03', 'admin view')
def _(c):
	r = admin.get('/api/registry/tables'); t = {x['name']: x for x in r.j['data']}
	c(set(TID) <= set(t), 'all tables', len(t)); c('created_at' in [x['name'] for x in t['users']['columns']], 'exposure admin included'); c('pass_hash' not in r.raw.text, 'hidden excluded'); c(t['users']['origin'] == 'editor', 'origin')
col = lambda name, kind='text', index=0, **o: {'index': index, 'name': name, 'label': '', 'kind': kind, 'not_null': False, 'unique': False, 'writable': True, 'searchable': False, 'enum': None, 'element_kind': None, **o}
def phys(schema, table): return {r['column_name']: (r['data_type'], r['is_nullable']) for r in sql('SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema=%s AND table_name=%s', schema, table)}
def mk(name, cols, schema='items', read='all', write='all', roles=None):
	cols = [{'uuid': k(), **x} for x in cols]; ids = {x['name']: x['uuid'] for x in cols}
	r = admin.post('/api/admin/registry/tables', data={'index': 100, 'schema': schema, 'name': name, 'label': '', 'columns': cols, 'app_metadata': {'crud': {'read': read, 'write': write}, 'roles': {a: ids[b] for a, b in (roles or {}).items()}}})
	assert r.s == 201, r.j
	return r.j['uuid'], ids, cols
STATUS = lambda i: col('current_status', 'enum', i, not_null=True, writable=False, enum=EID['items_status'])
CREATED = lambda i: col('created_at', 'timestamp', i, not_null=True, writable=False)
@case('TC-BA-13-01', 'add table and column')
def _(c):
	n = N('rt_'); r = admin.post('/api/admin/registry/tables', data={'index': 50, 'schema': 'items', 'name': n, 'label': 'RT', 'columns': [col('title', not_null=True, unique=True, searchable=True)]}); i = r.j['uuid']
	c(r.s == 201 and phys('items', n) == {'uuid': ('uuid', 'NO'), 'title': ('text', 'NO')}, 'physical table', phys('items', n))
	cur = admin.get(f'/api/admin/registry/tables/{i}').j['data']; r = admin.patch(f'/api/admin/registry/tables/{i}', data={'columns': cur['columns'] + [col('amount', 'double', 1)]})
	c(r.s == 200 and phys('items', n).get('amount') == ('double precision', 'YES'), 'physical column', (r, phys('items', n)))
	h = admin.get('/api/admin/registry/history', entity_uuid=i).j; c(h['total'] == 2 and [x['action'] for x in h['data']] == ['update', 'insert'], 'registry_history 2 rows', h['total']); c(cur['origin'] == 'application', 'origin application', cur['origin'])
@case('TC-BA-13-02', 'invalid name')
def _(c):
	b = cnt('reg.table_registry'); r = admin.post('/api/admin/registry/tables', data={'index': 51, 'schema': 'items', 'name': 'Bad Name', 'label': '', 'columns': []})
	c((r.s, r.code) == (400, 'validation_failed') and 'name' in r.j['errors'] and cnt('reg.table_registry') == b, '400, nothing changed', r.j)
@case('TC-BA-13-03', 'unique with duplicates')
def _(c):
	n = N('dup_'); i, ids, cols = mk(n, [col('v')]); [admin.add(i, {'v': 'same'}) for _ in 'ab']
	before = one('SELECT columns FROM reg.table_registry WHERE uuid=%s', i); r = admin.patch(f'/api/admin/registry/tables/{i}', data={'columns': [{**cols[0], 'unique': True}]})
	c((r.s, r.code) == (409, 'registry_conflict') and 'columns.v' in r.j['errors'], '409 naming the column', r.j)
	c(one('SELECT columns FROM reg.table_registry WHERE uuid=%s', i) == before and cnt('pg_constraint', "contype='u' AND conrelid=%s::regclass", f'items.{n}') == 0, 'reg and physical schema unchanged')
	r = admin.delete(f'/api/admin/registry/tables/{i}'); globals()['drop'] = (r, i, n)
@case('TC-BA-13-04', 'drop with rows')
def _(c):
	r, i, n = drop; c((r.s, r.code) == (409, 'confirmation_required') and phys('items', n), '409 confirmation_required', r)
	r = admin.delete(f'/api/admin/registry/tables/{i}', confirm_drop_data=True); c(r.s == 200 and not phys('items', n), 'dropped with the confirmation', r)
	r = admin.delete(f"/api/admin/registry/tables/{TID['employees']}", confirm_drop_data=True); c((r.s, r.code) == (409, 'registry_conflict'), 'a referenced table 409', r.j)
@case('TC-BA-13-05', 'non admin')
def _(c): r = staff.post('/api/admin/registry/tables', data={}); c((r.s, r.code) == (403, 'forbidden'), '403', r)

# ---- CRUD ----
@case('TC-BA-14-01', 'insert employees')
def _(c):
	r = emp(staff, kana='カナ', others={'a': [1]}); i = r.j.get('uuid'); c(r.s == 201, '201', r)
	row = sql('SELECT * FROM items.employees WHERE uuid=%s', i)[0]; c(row['current_status'] == 'active' and row['created_at'], 'active with created_at')
	s = sql('SELECT action, status, mutation_uuid::text FROM logs.items_status WHERE row_uuid=%s', i); c(s == [{'action': 'insert', 'status': 'active', 'mutation_uuid': r.j['mutation_uuid']}], 'items_status insert/active', s)
	d = {x['column_name'] for x in sql('SELECT column_name FROM logs.items_data WHERE row_uuid=%s', i)}; c(d == {'name', 'kana', 'others', 'current_status', 'created_at'}, 'items_data per column', d)
@case('TC-BA-14-02', 'writable false column')
def _(c):
	r = emp(staff, current_status='active'); c((r.s, r.code) == (400, 'validation_failed') and 'current_status' in r.j['errors'], '400 errors.current_status', r.j)
	r = staff.add('employees', {'kana': 1, 'nope': 1}); c(set(r.j['errors']) == {'name', 'kana', 'nope'}, 'all violations reported', r.j)
@case('TC-BA-14-03', 'delete then update')
def _(c):
	i = emp(staff).j['uuid']; r = staff.rm('employees', i); c(r.s == 200 and one('SELECT current_status FROM items.employees WHERE uuid=%s', i) == 'deleted', 'deleted', r)
	c(cnt('logs.items_status', "row_uuid=%s AND action='delete' AND status='deleted'", i) == 1, 'items_status delete/deleted')
	r = staff.upd('employees', i, {'name': 'x'}); c((r.s, r.code) == (409, 'row_deleted'), 'PATCH 409 row_deleted', r); globals()['gone'] = i
@case('TC-BA-14-04', 'crud none table')
def _(c):
	rs = [admin.add('users', {'name': 'x'}), admin.add('auth_sessions', {})]; c(all((r.s, r.code) == (403, 'forbidden') for r in rs), '403', rs)
	r = staff.add(k(), {}); c(r.s == 404, 'unknown table 404', r)
@case('TC-BA-14-05', 'details of a deleted row')
def _(c):
	a = staff.get(f'/api/crud/{gone}', table_id=TID['employees']); b = admin.get(f'/api/crud/{gone}', table_id=TID['employees'], include_deleted='true'); d = staff.get(f'/api/crud/{gone}', table_id=TID['employees'], include_deleted='true')
	c((a.s, b.s, d.s) == (404, 200, 403), 'normal 404 / admin 200 / normal include_deleted 403', (a, b, d))

# ---- idempotency ----
mrow = lambda key: sql('SELECT * FROM logs.mutations WHERE idempotency_key=%s', key)
@case('TC-BA-16-01', 'replay')
def _(c):
	key, n = k(), N('rep.'); d = {'name': n}; a, b = staff.add('employees', d, key), staff.add('employees', d, key)
	c(a.s == b.s == 201 and a.j == b.j and cnt('items.employees', 'name=%s', n) == 1, 'same status / body, one row', (a.j, b.j))
	globals()['rep'] = (key, n)
@case('TC-BA-16-02', 'conflict')
def _(c):
	key, n = rep; r = staff.add('employees', {'name': n + 'x'}, key); c((r.s, r.code) == (409, 'idempotency_key_conflict') and cnt('items.employees', 'name=%s', n + 'x') == 0, '409, no change', r)
@case('TC-BA-16-03', 'concurrency')
def _(c):
	key, n = k(), N('par.'); r = parallel([lambda: staff.add('employees', {'name': n}, key)] * 10)
	c(cnt('items.employees', 'name=%s', n) == 1 and all(x.s == 201 or x.code == 'idempotency_in_progress' for x in r) and any(x.s == 201 for x in r), 'one change', r)
@case('TC-BA-16-04', 'retry after failure')
def _(c):
	u = k(); i = emp(staff, user=u).j['uuid']; key = k(); d = {'name': N('ret.'), 'user': u}; r = staff.add('employees', d, key); m = mrow(key)
	c((r.s, r.code) == (409, 'unique_violation') and m[0]['status'] == 'failure' and m[0]['error_code'] == 'unique_violation', 'failure recorded', r)
	sql('DELETE FROM items.employees WHERE uuid=%s', i); r = staff.add('employees', d, key); m = mrow(key)
	c(r.s == 201 and len(m) == 1 and m[0]['status'] == 'success' and m[0]['error_code'] is None and cnt('items.employees', 'name=%s', N('ret.')) == 1, 'then success, once', r)
def hold(seconds, table='items.employees'):
	x = db(); x.autocommit = False; x.cursor().execute(f'LOCK TABLE {table} IN EXCLUSIVE MODE'); threading.Timer(seconds, lambda: (x.rollback(), x.close())).start()
@case('TC-BA-16-10', 'applied_order on success only')
def _(c):
	u = k(); i = emp(staff, user=u).j['uuid']; key = k(); d = {'name': N('ord.'), 'user': u}; r = staff.add('employees', d, key); f = mrow(key)[0]
	c(r.s == 409 and f['status'] == 'failure' and f['applied_order'] is None and f['completed_at'], 'failure row has applied_order null', (r, f['applied_order'])); time.sleep(.05)
	r2 = staff.add('employees', d, key); f2 = mrow(key)[0]; c(r2.s == 409 and f2['applied_order'] is None and f2['created_at'] == f['created_at'] and f2['completed_at'] > f['completed_at'], 'a second failure only updates completed_at', (f['created_at'], f2['created_at']))
	top = one('SELECT max(applied_order) FROM logs.mutations'); sql('DELETE FROM items.employees WHERE uuid=%s', i); r = staff.add('employees', d, key); m = mrow(key)
	c(r.s == 201 and len(m) == 1 and m[0]['status'] == 'success' and m[0]['applied_order'] > top and m[0]['uuid'] == f['uuid'] and m[0]['created_at'] == f['created_at'], 'same row: success, new applied_order, created_at unchanged', (top, m[0]['applied_order']))
	x = sql('SELECT count(*) FILTER (WHERE status=\'success\' AND applied_order IS NULL) AS a, count(*) FILTER (WHERE status=\'failure\' AND applied_order IS NOT NULL) AS b, count(applied_order) - count(DISTINCT applied_order) AS d FROM logs.mutations')[0]; c(x == {'a': 0, 'b': 0, 'd': 0}, 'every success has one unique applied_order, no failure has one', x)
@case('TC-BA-16-05', 'concurrent first execution')
def _(c):
	key, n = k(), N('first.'); hold(1); r = parallel([lambda: staff.add('employees', {'name': n}, key)] * 10)
	c([x.s for x in r] == [201] * 10 and len({json.dumps(x.j, sort_keys=True) for x in r}) == 1 and cnt('items.employees', 'name=%s', n) == 1 and cnt('logs.items_status', 'mutation_uuid=%s', r[0].j['mutation_uuid']) == 1, 'body ran once, all 10 got the stored response', r)
@case('TC-BA-16-06', 'claim timeout')
def _(c):
	key, n = k(), N('slow.'); hold(7); t = []
	def second(): time.sleep(.5); s = time.time(); r = staff.add('employees', {'name': n}, key); t.append(time.time() - s); return r
	a, b = parallel([lambda: staff.add('employees', {'name': n}, key), second]); c(a.s == 201 and (b.s, b.code) == (409, 'idempotency_in_progress') and cnt('items.employees', 'name=%s', n) == 1, 'second 409 after ~5 s', (a, b, t))
@case('TC-BA-16-07', 'failure versus concurrent retry (fault injected by a test-only trigger: the first insert waits 1 s and fails)')
def _(c):
	key, n = k(), N('race.'); sql("CREATE SEQUENCE public.t_seq"); sql("""CREATE FUNCTION public.t_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.name = '%s' THEN PERFORM pg_sleep(1); IF nextval('public.t_seq') = 1 THEN RAISE EXCEPTION 'injected'; END IF; END IF; RETURN NEW; END $$""" % n)
	sql('CREATE TRIGGER t_fail BEFORE INSERT ON items.employees FOR EACH ROW EXECUTE FUNCTION public.t_fail()')
	try:
		def retry(): time.sleep(.4); return staff.add('employees', {'name': n}, key)
		a, b = parallel([lambda: staff.add('employees', {'name': n}, key), retry]); m = mrow(key)
		c((a.s, a.code) == (500, 'internal_error') and 'injected' not in a.raw.text and b.s == 201, 'A 500, B 201', (a, b)); c(len(m) == 1 and m[0]['status'] == 'success' and m[0]['error_code'] is None and cnt('items.employees', 'name=%s', n) == 1, 'row stays success, once', m and m[0]['status'])
	finally: sql('DROP TRIGGER t_fail ON items.employees'); sql('DROP FUNCTION public.t_fail'); sql('DROP SEQUENCE public.t_seq')
@case('TC-BA-16-08', 'conflicting hash in parallel')
def _(c):
	key, n = k(), N('two.'); r = parallel([lambda: staff.add('employees', {'name': n + '1'}, key), lambda: staff.add('employees', {'name': n + '2'}, key)])
	c(sorted(x.s for x in r) == [201, 409] and [x.code for x in r if x.s == 409] == ['idempotency_key_conflict'] and cnt('items.employees', 'name LIKE %s', n + '%') == 1 and mrow(key)[0]['status'] == 'success', 'one executes, other conflict', r)
@case('TC-BA-16-09', 'key used by another user')
def _(c):
	key, n = rep; b = mrow(key); r = other.add('employees', {'name': n}, key); c((r.s, r.code) == (409, 'idempotency_key_conflict') and mrow(key) == b, '409, record unchanged, no failure row', r)

# ---- history ----
E_ = TID['employees']
state = lambda u, i, m: u.get(f'/api/crud/{i}/state', table_id=E_, mutation_uuid=m)
restore = lambda u, i, m, t=E_: u.post(f'/api/crud/{i}/restore', table_id=t, mutation_uuid=m)
@case('TC-BA-17-01', 'reconstruct and restore')
def _(c):
	i = emp(staff, kana='k0', name='n0').j['uuid']; m1 = staff.upd('employees', i, {'name': 'n1'}).j['mutation_uuid']; staff.upd('employees', i, {'name': 'n2', 'kana': 'k2'})
	s = state(staff, i, m1).j['data']; c((s['name'], s['kana']) == ('n1', 'k0'), 'state at the first update', s); old = sql('SELECT * FROM logs.items_data WHERE row_uuid=%s ORDER BY uuid', i)
	r = restore(staff, i, m1); g = staff.get(f'/api/crud/{i}', table_id=E_).j['data']['values'][E_]; c(r.s == 200 and (g['name'], g['kana']) == ('n1', 'k0'), 'restored', g)
	h = staff.get(f'/api/crud/{i}/history', table_id=E_).j['data']; c(h[-1]['operation'] == 'crud.restore' and h[-1]['action'] == 'update' and {x['column_name'] for x in h[-1]['changes']} == {'name', 'kana'} and len(h) == 4, 'crud.restore with the changed columns', [x['operation'] for x in h])
	c([x for x in sql('SELECT * FROM logs.items_data WHERE row_uuid=%s ORDER BY uuid', i) if x in old] == old, 'history untouched')
	r = restore(staff, i, m1); c(r.s == 200 and cnt('logs.items_data', 'mutation_uuid=%s', r.j['mutation_uuid']) == 0, 'no difference: mutation without items_data', r); c(state(staff, i, k()).s == 404, 'unknown mutation 404')
@case('TC-BA-17-02', 'typed values')
def _(c):
	t, _i, _c = mk(N('typed_'), [col('at', 'timestamp', 0), col('list', 'array', 1, element_kind='int'), col('doc', 'json', 2), col('day', 'date', 3), STATUS(4)])
	d = {'at': '2026-12-01T10:00:00.5+09:00', 'list': [3, 1], 'doc': {'b': None, 'a': [1.5, 'x']}, 'day': '2026-02-28'}; r = staff.add(t, d); i, m = r.j['uuid'], r.j['mutation_uuid']
	v = {x['column_name']: x['value'] for x in sql('SELECT column_name, value FROM logs.items_data WHERE row_uuid=%s', i)}
	c(v['at'] == {'kind': 'timestamp', 'element_kind': None, 'value': '2026-12-01T01:00:00.5Z'} and v['list'] == {'kind': 'array', 'element_kind': 'int', 'value': [3, 1]} and v['doc']['value'] == d['doc'], 'kind and JSON representation', v)
	staff.upd(t, i, {'at': None, 'list': [], 'doc': 1, 'day': None}); restore(staff, i, m, t); g = staff.get(f'/api/crud/{i}', table_id=t).j['data']['values'][t]
	c((g['at'], g['list'], g['doc'], g['day']) == ('2026-12-01T01:00:00.5Z', [3, 1], d['doc'], '2026-02-28'), 'round trip', g)
@case('TC-BA-17-03', 'restore a deleted row')
def _(c): m = one("SELECT mutation_uuid::text FROM logs.items_status WHERE row_uuid=%s AND action='insert'", gone); r = restore(staff, gone, m); c((r.s, r.code) == (409, 'row_deleted'), '409 row_deleted', r)
@case('TC-BA-17-04', 'retry after an interleaved request')
def _(c):
	i = emp(staff, name='o0').j['uuid']; u = k(); j = emp(staff, user=u).j['uuid']; key = k(); d = {'name': 'retried', 'user': u}
	a = staff.upd('employees', i, d, key); b = staff.upd('employees', i, {'name': 'between', 'kana': 'kB'}); at_b = sql('SELECT name, kana, "user" FROM items.employees WHERE uuid=%s', i)[0]; sql('DELETE FROM items.employees WHERE uuid=%s', j); a2 = staff.upd('employees', i, d, key)
	c((a.s, a.code, b.s, a2.s) == (409, 'unique_violation', 200, 200), 'A fails, B succeeds, A retried succeeds', (a, b, a2))
	h = staff.get(f'/api/crud/{i}/history', table_id=E_).j['data']; c([x['mutation_uuid'] for x in h[1:]] == [b.j['mutation_uuid'], a2.j['mutation_uuid']], 'history order is B, A', [x['operation'] for x in h])
	c(h[2]['created_at'] < h[1]['created_at'] and [x['completed_at'] for x in h] == sorted(x['completed_at'] for x in h), 'created_at is the first receipt (A before B), completed_at follows the order', [(x['created_at'], x['completed_at']) for x in h])
	f = lambda r: (r['name'], r.get('kana'), str(r['user']) if r.get('user') else None); row = sql('SELECT name, kana, "user" FROM items.employees WHERE uuid=%s', i)[0]; sa, sb = (state(staff, i, x.j['mutation_uuid']).j['data'] for x in (a2, b))
	c(f(sa) == f(row) == ('retried', 'kB', u), 'state at A equals the row', (sa, row)); c(f(sb) == f(at_b) == ('between', 'kB', None), 'state at B equals the row after B', (sb, at_b))
@case('TC-BA-17-05', 'concurrent updates of one row')
def _(c):
	bad, rounds, orders = [], 12, 0
	for n in range(rounds):
		i = emp(staff, name='c0').j['uuid']; ks = [k() for _ in range(6)]; r = parallel([lambda x=x: (staff if x % 2 else manager).upd('employees', i, {'name': f'c{x}', **({'kana': f'k{x}'} if x % 3 else {})}, ks[x]) for x in range(6)])
		h = staff.get(f'/api/crud/{i}/history', table_id=E_).j['data']; row = sql('SELECT name, kana FROM items.employees WHERE uuid=%s', i)[0]; st = state(staff, i, h[-1]['mutation_uuid']).j['data']
		rep = (staff if 3 % 2 else manager).upd('employees', i, {'name': 'c3'}, ks[3]); h2 = staff.get(f'/api/crud/{i}/history', table_id=E_).j['data']
		orders += [x['created_at'] for x in h] != sorted(x['created_at'] for x in h)
		if not ([x.s for x in r] == [200] * 6 and len(h) == 7 and (st['name'], st.get('kana')) == (row['name'], row['kana']) and rep.s == 200 and rep.j == r[3].j and len(h2) == 7): bad.append((n, r, len(h), st, row, rep, len(h2)))
	c(not bad, f'{rounds} rounds of 6 concurrent updates: last state equals the row, replay adds nothing', bad[:1] or f'{orders} rounds had a completion order different from the receipt order')
@case('SPEC-1-INT', 'int is 64 bit (kind int -> BIGINT, App Editer.md 31)')
def _(c):
	t, _i, _c = mk(N('big_'), [col('n', 'int', 0), col('l', 'array', 1, element_kind='int')]); v = 9223372036854775807; r = staff.add(t, {'n': v, 'l': [-v - 1, 0]}); i = r.j['uuid']; g = staff.get(f'/api/crud/{i}', table_id=t).j['data']['values'][t]
	c(r.s == 201 and (g['n'], g['l']) == (v, [-v - 1, 0]), 'limits round trip', g); r = staff.add(t, {'n': v + 1}); c((r.s, r.code) == (400, 'validation_failed') and 'n' in r.j['errors'], 'out of range 400', r.j)

# ---- search ----
PT = mk(N('plan_'), [col('title', 'text', 0, not_null=True, searchable=True), col('first', 'date', 1, not_null=True), col('last', 'date', 2), col('state', 'enum', 3, enum=EID['stock_decision']), col('amount', 'int', 4), col('note', 'text', 5), CREATED(6)], schema='logs', roles={'period_start': 'first', 'period_end': 'last', 'status': 'state', 'title': 'title'})
P, PC, _x = PT
for a, b in ((1, 5), (5, 9), (6, None), (10, 12)): assert staff.add(P, {'title': f'{a}-{b}', 'first': f'2026-11-{a:02}', 'last': b and f'2026-11-{b:02}', 'amount': a, 'state': 'pending' if a < 6 else 'approve'}).s == 201
titles = lambda r: sorted(x['values'][P]['title'] for x in r.j['data'])
@case('TC-BA-18-01', 'mode resolution')
def _(c):
	m = [staff.search('employees').j['mode'], staff.search(P).j['mode'], admin.search('employees').j['mode'], staff.search('auth_sessions').code]; c(m == ['text_only', 'hybrid', 'hybrid', 'forbidden'], 'text_only / hybrid / hybrid with created', m)
@case('TC-BA-18-02', 'text OR')
def _(c):
	n = N('カナ%_'); i = emp(staff, kana=n).j['uuid']; r = staff.search('employees', text=n[1:]); c([x['uuid'] for x in r.j['data']] == [i], 'row matching kana only, % and _ literal', r.j['total'])
	c(staff.search('employees', text=N('emp ')).j['total'] > 1, 'name matches')
@case('TC-BA-18-03', 'period overlap')
def _(c): r = staff.search(P, period='business', start='2026-11-05', end='2026-11-09'); c(titles(r) == ['1-5', '5-9', '6-None'], 'overlap, inclusive, open end', titles(r))
@case('TC-BA-18-04', 'created period by a normal user')
def _(c):
	r = staff.search('employees', period='created', start='2026-01-01T00:00:00Z'); c((r.s, r.code) == (403, 'forbidden'), '403', r)
	c(admin.search('employees', period='created', start='2026-01-01T00:00:00Z', text=N('emp ')).j['total'] > 0, 'admin allowed'); r = staff.search('employees', period='business', start='2026-01-01'); c(r.s == 400, 'unavailable condition 400', r)
@case('TC-BA-18-05', 'deleted excluded / admin include')
def _(c):
	f = lambda r: gone in [x['uuid'] for x in r.j['data']]; q = dict(text=N('emp '), limit=200)
	c(not f(staff.search('employees', **q)) and not f(admin.search('employees', **q)) and f(admin.search('employees', include_deleted='true', **q)) and staff.search('employees', include_deleted='true').s == 403, 'absent / present / 403')
@case('SPEC-10.2-DTO', 'DTO search')
def _(c):
	i = emp(staff, user=other.id).j['uuid']; dto = REG['relation_registry'][0]['uuid']; r = admin.search('employees', dto_id=dto, text=other.name); c([x['uuid'] for x in r.j['data']] == [i] and r.j['data'][0]['values'][TID['users']]['name'] == other.name and 'pass_hash' not in r.raw.text, 'joined values by table_id', r.j['total'])
	r = staff.search('employees', dto_id=dto); c((r.s, r.code) == (403, 'forbidden'), 'normal user cannot read users: 403', r)

# ---- dashboard / notifications ----
@case('TC-BA-24-01', 'post and show (API part)')
def _(c): admin.post('/api/dashboard', body_markdown='first'); admin.post('/api/dashboard', body_markdown='# second'); r = staff.get('/api/dashboard/latest'); c(r.j['body_markdown'] == '# second' and r.j['author_name'] == 'admin', 'latest is the second', r.j)
@case('TC-BA-24-02', 'non admin post')
def _(c): r = staff.post('/api/dashboard', body_markdown='x'); c((r.s, r.code) == (403, 'forbidden'), '403', r)
unread = lambda u: u.get('/api/notifications/unread-count').j['count']
@case('TC-BA-25-01', 'announcement and read')
def _(c):
	b = unread(staff); r = admin.post('/api/admin/announcements', title=N('A'), body='b'); active = cnt('items.users', "current_status='active'"); c(r.s == 201 and r.j['count'] == active == cnt('logs.notifications', 'title=%s', N('A')), 'one row per active user', r.j)
	i = staff.get('/api/notifications', unread_only='true').j['data'][0]['uuid']; c(unread(staff) == b + 1 and staff.call('POST', f'/api/notifications/{i}/read').s == 204 and staff.call('POST', f'/api/notifications/{i}/read').s == 204 and unread(staff) == b, 'unread-count decreases, repeat 204'); globals()['note'] = i
@case('TC-BA-25-02', 'notification of another user')
def _(c): r = other.call('POST', f'/api/notifications/{note}/read'); c((r.s, r.code) == (404, 'not_found'), '404', r)

# ---- aggregates ----
ref = lambda n: {'table_id': P, 'column_uuid': PC[n]}
SPEC = {'target': {'table_id': P}, 'measures': [{'function': 'count'}, {'function': 'sum', 'column': ref('amount')}, {'function': 'avg', 'column': ref('amount')}, {'function': 'max', 'column': ref('last')}], 'group_by': [ref('state')], 'period': {'kind': 'business'}}
NOV = {'start_date': '2026-11-01', 'end_date': '2026-11-30'}
@case('TC-BA-26-01', 'registered and ad-hoc equal')
def _(c):
	a = admin.post('/api/admin/registry/aggregates', data={'index': 0, 'name': N('agg_'), 'label': 'Agg', 'spec': SPEC}); x = staff.post('/api/aggregates/run', aggregate_id=a.j['uuid'], **NOV); y = staff.post('/api/aggregates/run', spec=SPEC, **NOV)
	c(x.s == y.s == 201 and x.j['values']['rows'] == y.j['values']['rows'], 'identical values', x.j); c([(list(r['group'].values())[0], r['measures']) for r in x.j['values']['rows']] == [('approve', [2, 16, 8.0, '2026-11-12']), ('pending', [2, 6, 3.0, '2026-11-09'])], 'expected values', x.j['values']['rows']); globals()['agg'] = y.j['uuid']
@case('TC-BA-26-02', 'invalid measure')
def _(c): r = staff.post('/api/aggregates/run', spec={**SPEC, 'measures': [{'function': 'sum', 'column': ref('title')}]}, **NOV); c((r.s, r.code) == (400, 'validation_failed'), '400', r.j)
@case('TC-BA-26-03', 'recompute')
def _(c):
	b = sql('SELECT * FROM logs.aggregated WHERE uuid=%s', agg); r = staff.post(f'/api/aggregates/{agg}/recompute'); n = sql('SELECT * FROM logs.aggregated WHERE uuid=%s', r.j['uuid'])[0]
	c(r.s == 201 and str(n['recomputed_from']) == agg and n['status'] == {'state': 'draft'} and sql('SELECT * FROM logs.aggregated WHERE uuid=%s', agg) == b, 'new draft, original unchanged', n['status'])
tr = lambda u, t: u.patch(f'/api/aggregates/{agg}/status', transition=t)
@case('TC-BA-27-02', 'invalid transition')
def _(c): r = tr(manager, 'complete'); c((r.s, r.code) == (409, 'invalid_state_transition'), '409', r)
@case('TC-BA-27-03', 'staff transition')
def _(c): r = tr(staff, 'apply'); c((r.s, r.code) == (403, 'forbidden'), '403', r)
@case('TC-BA-27-01', 'full lifecycle')
def _(c):
	st = lambda: one('SELECT status FROM logs.aggregated WHERE uuid=%s', agg); c(other.get(f'/api/aggregates/{agg}').s == 404, 'draft hidden from another user')
	seq = [(tr(manager, t).s, st()) for t in ('apply', 'revert', 'apply', 'send', 'complete')]; A = lambda s, d: {'state': 'applied', 'send': s, 'completed': d}
	c(seq == [(200, A(False, False)), (200, {'state': 'draft'}), (200, A(False, False)), (200, A(True, False)), (200, A(True, True))], 'states of 14.4', seq); c(other.get(f'/api/aggregates/{agg}').s == 200 and tr(manager, 'revert').s == 409, 'sent is public; completed is final')

save('api_test.json')
