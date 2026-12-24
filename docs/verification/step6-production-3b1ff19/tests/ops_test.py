"""Operation cases on the deployed containers (outage, restart, redeploy, missing settings)."""
from h import *
import subprocess
O = f'{ROOT}/projects/business-management-app/build/output'; E_ = f'{ROOT}/deploy/secrets/app.env'
def dc(*a, env=None): r = subprocess.run(['docker', 'compose', '-p', 'step6r3', '--env-file', E_, '-f', 'compose.yml', '-f', f'{ROOT}/deploy/compose.operator.yml', *a], cwd=O, capture_output=True, text=True, encoding='utf-8', errors='replace', env={**os.environ, **(env or {})}); return r.returncode, r.stdout + r.stderr
def up(limit=60):
	t = time.time()
	while time.time() - t < limit:
		try: requests.get(BASE + '/', timeout=2); return round(time.time() - t, 1)
		except requests.RequestException: time.sleep(.5)
	return None
admin = User('admin', secret('admin-password')); marker = f'persist-{RUN}'
@case('TC-BA-28-02', 'database outage')
def _(c):
	dc('stop', 'database')
	try: rs = [admin.search('employees'), admin.add('employees', {'name': 'x'}), R(requests.post(BASE + '/api/auth/sign-in', json={'name': 'admin', 'pass': 'x'}, timeout=60))]
	finally: dc('start', 'database')
	for r in rs: c((r.s, r.code) == (500, 'internal_error') and r.j['traceId'] and set(r.j) == {'type', 'status', 'code', 'title', 'detail', 'traceId'}, 'fixed ProblemDetails', r.j)
	c(len({r.j['detail'] for r in rs}) == 1 and not any(w in json.dumps(r.j) for r in rs for w in ('Npgsql', 'SELECT', 'INSERT', 'database', ' at ')), 'no SQL text or cause')
	log = subprocess.run(['docker', 'logs', '--since', '3m', 'step6r3-api-1'], capture_output=True, text=True, encoding='utf-8', errors='replace'); c(all(r.j['traceId'] in log.stdout + log.stderr for r in rs), 'the cause is in the server log under the traceId')
	t = time.time(); ok = False
	while time.time() - t < 40 and not ok:
		ok = admin.search('employees').s == 200
		if not ok: time.sleep(1)
	c(ok, 'recovers without an API restart', f'{time.time() - t:.1f}s')
@case('OPS-RESTART', 'container removal and recreation keeps the data, redeploy of the same definition')
def _(c):
	x = admin.add('employees', {'name': marker}); c(x.s == 201, 'row added'); n = one('SELECT count(*) FROM reg.deploy_state'); h = one('SELECT count(*) FROM reg.registry_history'); u = sql('SELECT uuid, name, auth_role, pass_hash FROM items.users ORDER BY uuid')
	c(dc('down')[0] == 0, 'down (volume kept)'); r = dc('up', '-d'); c(r[0] == 0, 'up', r[1][-200:]); c(up() is not None, 'API answers'); __import__("h")._c.c = db()
	st = sql('SELECT status, definition_hash FROM reg.deploy_state ORDER BY started_at DESC LIMIT 2'); c(one('SELECT count(*) FROM reg.deploy_state') == n + 1 and st[0]['status'] == 'succeeded' and st[0] == st[1] and one('SELECT count(*) FROM reg.registry_history') == h, 'TC-BA-04-05 same hash: succeeded, no registry change', st); c(sql('SELECT uuid, name, auth_role, pass_hash FROM items.users ORDER BY uuid') == u, 'TC-BA-05-02 the bootstrap settings change no user')
	s = User('admin', secret('admin-password')).search('employees', text=marker); c(s.s == 200 and marker in json.dumps(s.j), 'the row is still there', s)
@case('TC-BA-08-01', 'missing signing key')
def _(c):
	r = dc('run', '--rm', '--no-deps', '-e', 'Auth__SigningKey=', 'api'); c(r[0] != 0 and 'Auth:SigningKey' in r[1], 'process does not start', (r[0], r[1].strip().splitlines()[-5:][0][:200]))
save('ops_test.json')
