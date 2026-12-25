from h import *
admin = User('admin', secret('admin-password'))
@case('SPEC-15', 'format and remaining codes')
def _(c):
	r = R(requests.post(BASE + '/api/crud', data='{bad', headers={'Authorization': 'Bearer ' + admin.token, 'Content-Type': 'application/json'})); c((r.s, r.code) == (400, 'invalid_request'), 'not JSON', r.j); c(r.h['Content-Type'].startswith('application/problem+json') and set(r.j) == {'type', 'status', 'code', 'title', 'detail', 'traceId'} and r.j['traceId'], 'ProblemDetails members', list(r.j))
	r = admin.get('/api/crud/search'); c((r.s, r.code) == (400, 'invalid_request'), 'missing query', r); r = admin.call('POST', '/api/crud', {'table_id': TID['employees'], 'data': {'name': 'x'}}); c(r.s == 400, 'missing idempotency_key', r); r = admin.call('POST', '/api/crud', []); c((r.s, r.code) == (400, 'invalid_request'), 'body is no object', r)
	r = R(requests.get(BASE + '/api/auth/me')); c((r.s, r.code) == (401, 'unauthenticated'), 'no token', r); r = admin.get('/api/crud/not-a-uuid', table_id=TID['employees']); c(r.s in (400, 404), 'bad id', r); r = admin.get('/api/none'); c(r.s in (403, 404) and r.code, 'unknown route', r)
@case('TC-BA-14-06x', 'non-finite, out of range and NUL input never yields 500')
def _(c):
	rs = [admin.add('employees', {'name': 'a\x00b'}), admin.add('employees', {'name': ''}), admin.add('employees', {'name': 'x' * 100000}), admin.search('employees', text='\x00'), admin.search('employees', limit='99999999999'), admin.search('employees', offset='-1'), admin.search('employees', limit='0'), admin.add('employees', {'name': '\ud800'})]; c(all(x.s < 500 for x in rs), 'no 500', rs)
save('err_test.json')
