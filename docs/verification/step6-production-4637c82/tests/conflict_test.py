"""Update Deploy conflict cases with the generated `migrate` command in Docker. Every case has its own database (TEMPLATE base = the application at
Release 2 with its data) and the image exported from its own Project copy. argv: scenario names."""
from h import *
import h, subprocess, tempfile
ENVF = f'{ROOT}/deploy/secrets/scenario'; META = f'{ROOT}/projects-copy/%s/build/output/application/config/application.registry-metadata.json'; ADMIN = f'{ROOT}/deploy/secrets/admin-password'; PORT = dict(c03=8093, c04=8094, c09=8099, c10=8100, c11=8101, c12=8102, c13=8103)
OLDMETA = f'{ROOT}/projects/business-management-app/build/output/application/config/application.registry-metadata.json'
VALUES = {'signing': None}; secret_env = dict(l.split('=', 1) for l in open(f'{ROOT}/deploy/secrets/app.env').read().split('\n') if '=' in l); LOG = {}
sh = lambda *a, t=90: subprocess.run(a, capture_output=True, text=True, encoding='utf-8', timeout=t)
class Case:
	def __init__(s, n, image=None):
		s.n, s.img, s.db, s.port = n, f'step6r5-api:{image or n}', f'scn_{n}', PORT[n]; LOG[n] = []
		adm = psycopg2.connect(**{**DB, 'dbname': 'postgres'}); adm.autocommit = True; cur = adm.cursor(); cur.execute(f'DROP DATABASE IF EXISTS {s.db} WITH (FORCE)')
		for i in range(40):
			try: cur.execute(f'CREATE DATABASE {s.db} TEMPLATE base'); break
			except psycopg2.errors.ObjectInUse: time.sleep(.5)
		adm.close(); s.meta = META % (image or n)
		s.env = f'{ENVF}-{n}.env'; open(s.env, 'w', newline='\n').write('\n'.join([f'ConnectionStrings__Application=Host=database;Database={s.db};Username=application;Password={DB["password"]}', 'ASPNETCORE_URLS=http://+:8080', f'Auth__SigningKey={secret_env["APP_SIGNING_KEY"]}', 'Auth__Issuer=business-app', 'Auth__Audience=business-app', 'Ui__Origin=http://localhost:3000', 'Bootstrap__AdminName=admin', 'Bootstrap__AdminPasswordFile=/run/operator/admin-password', 'Deploy__AllowDropTables=true', 'Registry__MetadataFile=/run/operator/m.json']))
	def args(s, meta): return ['--network', 'step6r5_default', '--env-file', s.env, '-v', f'{ADMIN}:/run/operator/admin-password:ro', '-v', f'{meta}:/run/operator/m.json:ro']
	def migrate(s, mode):
		r = sh('docker', 'run', '--rm', *s.args(s.meta), s.img, 'migrate', mode); LOG[s.n].append(f'## migrate {mode} (exit {r.returncode})\n{r.stdout}{r.stderr}'); return r.returncode, r.stdout + r.stderr
	def api(s, img=None, meta=None, wait=25):
		"""Starts an API. Returns True when it answers, or (exit code, log) when the process ended."""
		s.down(); sh('docker', 'run', '-d', '--name', f'step6r5-{s.n}', '-p', f'127.0.0.1:{s.port}:8080', *s.args(meta or s.meta), img or s.img)
		for i in range(wait * 2):
			if sh('docker', 'inspect', '-f', '{{.State.Running}}', f'step6r5-{s.n}').stdout.strip() == 'false': r = sh('docker', 'inspect', '-f', '{{.State.ExitCode}}', f'step6r5-{s.n}'); l = sh('docker', 'logs', f'step6r5-{s.n}'); LOG[s.n].append(f'## start {img or s.img} (exit {r.stdout.strip()})\n{(l.stdout + l.stderr)[-1500:]}'); return int(r.stdout), l.stdout + l.stderr
			try: requests.get(f'http://127.0.0.1:{s.port}/', timeout=2); LOG[s.n].append(f'## start {img or s.img}: answers'); return True
			except requests.RequestException: time.sleep(.5)
		return False
	def old(s): return s.api('step6r5-api:r2', OLDMETA)
	def down(s): sh('docker', 'rm', '-f', f'step6r5-{s.n}')
	def q(s, q, *a):
		c = psycopg2.connect(**{**DB, 'dbname': s.db}); c.autocommit = True; cur = c.cursor(cursor_factory=psycopg2.extras.RealDictCursor); cur.execute(q, a or None); r = [dict(x) for x in cur.fetchall()] if cur.description else None; c.close(); return r
	def digest(s, *skip):
		r = subprocess.run([sys.executable, '-X', 'utf8', f'{ROOT}/tests/snap.py', f'{tempfile.gettempdir()}/{s.db}.json', s.db], capture_output=True, text=True); assert r.returncode == 0, r.stderr[-800:]; d = json.load(open(f'{tempfile.gettempdir()}/{s.db}.json')); return {k_: v for k_, v in d.items() if k_ not in skip}
def admin(s): h.BASE = f'http://127.0.0.1:{s.port}'; return User('admin', secret('admin-password'))
def columns(a, t, f):
	cur = a.get(f'/api/admin/registry/tables/{t}').j['data']; r = a.patch(f'/api/admin/registry/tables/{t}', data={'columns': f([dict(x) for x in cur['columns']])}); assert r.s == 200, (r, r.j); return r
newcol = lambda n, kd='text', i=90, **o: {'index': i, 'name': n, 'label': '', 'kind': kd, 'not_null': False, 'unique': False, 'writable': True, 'searchable': False, 'enum': None, 'element_kind': None, **o}
def change(cols, name, **o):
	for x in cols:
		if x['name'] == name: x.update(o)
	return cols
rename = lambda cols, old, new: [{**x, 'name': new} if x['name'] == old else x for x in cols]
EMP, DEP = TID['employees'], 'f6d02516-abf1-4f86-9204-8d61f33a8732'
def refused(c, s, *names):
	"""plan / apply reject, the database is unchanged, the new API does not start and the old API does."""
	b = s.digest(); p = s.migrate('--plan'); x = s.migrate('--apply'); c(x[0] != 0, 'migrate --apply exits non-zero', x[0]); c(all(n in x[1] for n in names), f'the message names {names}', x[1][-700:]); c(s.digest() == b, 'data, reg, schema_history, physical columns and indexes unchanged after plan / apply'); st = s.q('SELECT count(*) n FROM reg.deploy_state')[0]['n']
	n = s.api(); c(n is not True and n is not False and n[0] != 0 and 'Schema Version Check' in n[1], 'the new API refuses to start', n if n in (True, False) else n[1][-300:]); c(s.digest() == b, 'unchanged after the refused start'); c(s.old() is True, 'the old API starts'); return p, x
W = sys.argv[1:]
def scenario(n, tid, title):
	def deco(f):
		if n in W:
			def g(c):
				s = Case(n, {'c11': 'c04'}.get(n))
				try: f(c, s)
				finally: s.down(); open(f'{ROOT}/evidence/logs/conflict-{tid}.log', 'w', encoding='utf-8', newline='\n').write('\n'.join(LOG[n]))
			case(tid, title)(g)
		return f
	return deco
@scenario('c03', 'TC-BA-04-03', 'redeploy failure: not_null on a column with null rows')
def _(c, s): c(s.q('SELECT count(*) n FROM items.employees WHERE kana IS NULL')[0]['n'] > 0, 'null rows exist'); p, x = refused(c, s, 'kana'); c(p[0] == 0, 'the plan (no data check) succeeds', p[0])
@scenario('c04', 'TC-BA-04-04', 'conflict with a runtime change (same label, plus a new Editor column)')
def _(c, s): assert s.old() is True; columns(admin(s), EMP, lambda k_: change(k_, 'kana', label='Kana (Admin)')); s.down(); p, x = refused(c, s, 'employees', 'kana', 'label'); c(p[0] != 0 and 'label' in p[1], 'migrate --plan rejects too', (p[0], p[1][-400:])); c(not s.q("SELECT 1 x FROM information_schema.columns WHERE table_name='employees' AND column_name='memo'"), 'no DDL ran')
@scenario('c09', 'TC-BA-04-09', 'removal of a table changed at runtime (AllowDropTables true)')
def _(c, s): assert s.old() is True; a = admin(s); columns(a, DEP, lambda k_: k_ + [newcol('extra')]); r = a.add(DEP, {'name': 'Keep', 'extra': 'kept'}); assert r.s == 201, r.j; s.down(); refused(c, s, 'departments'); c([x['extra'] for x in s.q("SELECT extra FROM items.departments WHERE name='Keep'")] == ['kept'], 'the table, the added column and its data are kept')
@scenario('c10', 'TC-BA-04-10', 'physical runtime change of an Editor column, then renamed back')
def _(c, s):
	assert s.old() is True; columns(admin(s), EMP, lambda k_: rename(k_, 'kana', 'kana_renamed')); s.down(); before = s.q('SELECT uuid, kana_renamed k FROM items.employees ORDER BY 1'); refused(c, s, 'kana'); columns(admin(s), EMP, lambda k_: rename(k_, 'kana_renamed', 'kana')); s.down()
	x = s.migrate('--apply'); c(x[0] == 0, 'the repeated update succeeds', x[1][-400:]); c(s.api() is True, 'the new API starts'); c(s.q('SELECT uuid, kana k FROM items.employees ORDER BY 1') == before, 'the data is kept'); d = s.digest(); y = s.migrate('--apply'); c(y[0] == 0 and s.digest() == d, 'a second apply changes nothing', y[1])
@scenario('c11', 'TC-BA-04-11', 'same column name added on both sides')
def _(c, s): assert s.old() is True; a = admin(s); columns(a, EMP, lambda k_: k_ + [newcol('memo')]); r = a.add('employees', {'name': 'Memo', 'memo': 'kept'}); assert r.s == 201, r.j; s.down(); refused(c, s, 'memo'); c([x['memo'] for x in s.q("SELECT memo FROM items.employees WHERE name='Memo'")] == ['kept'], 'the admin column and its data are kept')
@scenario('c12', 'TC-BA-04-12', 'enum value removal used by a runtime column')
def _(c, s): assert s.old() is True; a = admin(s); e = s.q("SELECT uuid::text u FROM reg.enum_registry WHERE name='department_kind'")[0]['u']; columns(a, EMP, lambda k_: k_ + [newcol('runtime_kind', 'enum', enum=e)]); r = a.add('employees', {'name': 'SecretRowName', 'runtime_kind': 'c'}); assert r.s == 201, r.j; s.down(); p, x = refused(c, s, 'runtime_kind'); c('SecretRowName' not in x[1], 'no row value is printed', x[1][-300:])
@scenario('c13', 'TC-BA-04-13', 'conflict without a schema change')
def _(c, s):
	assert s.old() is True; columns(admin(s), EMP, lambda k_: change(k_, 'kana', label='Kana (Admin)')); s.down(); K = ('reg.deploy_state',); b = s.digest(*K); n = s.api(); c(n not in (True, False) and n[0] != 0, 'the new API exits non-zero', n if n in (True, False) else n[1][-400:]); d = s.q('SELECT status, summary::text s FROM reg.deploy_state ORDER BY started_at DESC LIMIT 1')[0]; c(d['status'] == 'failed' and 'label' in d['s'], 'deploy_state failed naming the field', d['s'][:500]); c(s.digest(*K) == b, 'reg and data unchanged'); c(s.old() is True, 'the old API starts')
save(f'conflict_{"_".join(W)}.json')
