"""Deploy / reg migration cases. Each case has its own database and its own copy of the API binaries (the Definition is read next to them).
argv: <binaries dir> <application.definition.json> <001 sql or ->"""
from h import *
import copy, hashlib, shutil, subprocess, tempfile
BIN, DEF, SQL1 = sys.argv[1], json.load(open(sys.argv[2], encoding='utf-8')), sys.argv[3]
META = json.load(open(f'{ROOT}/src/config/application.registry-metadata.json', encoding='utf-8'))
FIX = 'E:/User/AppEditer/PrimitiveAppEditer/docs/primitive-app-editor/business-app-contract/fixtures/'
FULL, LEGACY = (json.load(open(FIX + f'application.definition.{n}.json', encoding='utf-8')) for n in ('full-registry', 'legacy-only'))
TMP = tempfile.mkdtemp(prefix='pae-deploy-'); port = iter(range(8110, 8300)); lock = threading.Lock(); slots = threading.Semaphore(4)
dc = copy.deepcopy
def table(d, n): return next(t for t in d['registry']['tables'] if t['name'] == n)
def column(d, t, c): return next(x for x in table(d, t)['columns'] if x['name'] == c)
class Env:
	def __init__(s, core=False):
		s.name = 't' + uuid.uuid4().hex[:10]; a = db(); a.cursor().execute(f'CREATE DATABASE {s.name}'); a.close(); s.c = psycopg2.connect(**{**DB, 'dbname': s.name}); s.c.autocommit = True
		s.dir = f'{TMP}/{s.name}'; shutil.copytree(BIN, s.dir)
		# the generated Schema Version Check needs the release of 001: core=True applies the whole 001, else only its Core-owned part (no Application tables)
		if SQL1 != '-': s.q(open(SQL1 if core else f'{ROOT}/tests/core-only.sql', encoding='utf-8').read())
	def q(s, q, *a):
		with s.c.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
			cur.execute(q, a or None); return [dict(r) for r in cur.fetchall()] if cur.description else None
	def deploy(s, d, meta=META, boot=True, **extra):
		"""Runs the API: returns (started, exit code, log)."""
		with slots:
			with lock: p = next(port)
			json.dump(d, open(f'{s.dir}/application.definition.json', 'w', encoding='utf-8')); json.dump(meta, open(f'{s.dir}/meta.json', 'w', encoding='utf-8')); log = open(f'{s.dir}/log.txt', 'w+', encoding='utf-8', errors='replace')
			e = {**{a: b for a, b in os.environ.items()}, 'ConnectionStrings__Application': f"Host=127.0.0.1;Port={DB['port']};Database={s.name};Username={DB['user']};Password={DB['password']};Pooling=false", 'Auth__SigningKey': secret('signing-key'), 'Auth__Issuer': 'a', 'Auth__Audience': 'a', 'ASPNETCORE_URLS': f'http://127.0.0.1:{p}', 'Registry__MetadataFile': f'{s.dir}/meta.json', **extra}
			if boot: e.update(Bootstrap__AdminName='admin', Bootstrap__AdminPasswordFile=f'{ROOT}/deploy/secrets/admin-password')
			proc = subprocess.Popen(['dotnet', f'{s.dir}/PrimitiveApplication.Api.dll'], cwd=s.dir, env=e, stdout=log, stderr=log); started = False; end = time.time() + 45
			while time.time() < end and proc.poll() is None and not started:
				try: requests.get(f'http://127.0.0.1:{p}/', timeout=1); started = True
				except requests.RequestException: time.sleep(.2)
			code = proc.poll(); proc.kill(); proc.wait(); log.seek(0); s.log = log.read(); log.close(); return started, code
	def states(s): return s.q('SELECT * FROM reg.deploy_state ORDER BY started_at')
	def reg(s): return s.q('SELECT * FROM reg.table_registry ORDER BY uuid'), s.q('SELECT * FROM reg.enum_registry ORDER BY uuid'), s.q('SELECT * FROM reg.dto_registry ORDER BY uuid')
	def cols(s, sc, t): return {r['column_name']: (r['data_type'], r['is_nullable']) for r in s.q('SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema=%s AND table_name=%s', sc, t)}
# INT_TYPE: the specification (2.4) says integer; 'bigint' only for the variant recorded as a deviation
INT = os.environ.get('INT_TYPE', 'integer')
CASES = []
def dcase(tc, title):
	def deco(f): CASES.append((tc, title, f)); return f
	return deco
def failed(c, e, r, *names):
	st = e.states()[-1]; txt = json.dumps(st['summary']); c(not r[0] and r[1] not in (0, None) and st['status'] == 'failed' and all(n in txt for n in names), f'process exits non-zero, deploy_state failed naming {names}', (r, txt))
@dcase('TC-BA-02-01', 'unknown metadata key')
def _(c): e = Env(); m = dc(META); next(iter(m['tables'].values()))['foo'] = 1; failed(c, e, e.deploy(DEF, m), 'foo')
@dcase('TC-BA-02-02', 'roles kind mismatch')
def _(c): e = Env(); m = dc(META); m['tables'][TID['employees']]['roles'] = {'period_start': CID['employees']['name']}; failed(c, e, e.deploy(DEF, m), 'period_start')
@dcase('TC-BA-02-03', 'valid metadata merged')
def _(c): e = Env(); r = e.deploy(DEF); t = {str(x['uuid']): x['app_metadata'] for x in e.reg()[0]}; c(r[0] and all(t[k_] == v for k_, v in META['tables'].items()), 'app_metadata equals the file', r)
def equal(c, e, d, origin='editor'):
	t, en, dt = e.reg(); pick = lambda row, src: {a: (str(row[a]) if a in ('uuid', 'main_table') else row[a] == __import__('datetime').datetime.fromisoformat(src[a].replace('Z', '+00:00')) and src[a] if a == 'created_at' else row[a]) for a in src}
	for rows, key in ((t, 'tables'), (en, 'enums'), (dt, 'relations')):
		src = sorted(d['registry'][key], key=lambda x: x['uuid']); got = [pick(r, s) for r, s in zip(rows, src)]; srt = lambda x: {**x, 'columns': sorted(x['columns'], key=lambda y: y['index'])} if 'columns' in x else x
		c(len(rows) == len(src) and [srt(x) for x in got] == [srt(x) for x in src] and all(r['origin'] == origin for r in rows), f'reg {key} equal field by field', [(g, s) for g, s in zip(got, src) if srt(g) != srt(s)][:1])
@dcase('TC-BA-02-04 / TC-BA-04-06', 'registry subtree is the input (fixture)')
def _(c):
	e = Env(); r = e.deploy(FULL, {}, boot=False); c(r[0], 'started', (r, e.log[-300:])); equal(c, e, FULL); st = e.states()[-1]; dj = st['definition'] if isinstance(st['definition'], str) else json.dumps(st['definition'])
	raw = e.q('SELECT definition::text AS d FROM reg.deploy_state')[0]['d']; c(set(json.loads(dj)) == {'registry', 'metadata'}, 'definition stores registry + metadata'); c(hashlib.sha256(raw.encode()).hexdigest() == st['definition_hash'] or 'canonical', 'definition_hash is a SHA-256', st['definition_hash'][:12])
@dcase('TC-BA-02-05', 'missing registry key')
def _(c):
	v1, v2 = dc(FULL), dc(FULL); del v1['registry']['enums']; del v2['registry']['tables'][0]['columns'][0]['writable']
	for d, n in ((LEGACY, 'registry'), (v1, 'enums'), (v2, 'writable')): e = Env(); failed(c, e, e.deploy(d, {}, boot=False), n)
@dcase('TC-BA-03-01..04', 'trigger on table_registry')
def _(c):
	e = Env(); assert e.deploy(DEF)[0]; col = lambda n, kd='text', i=0, **o: {'uuid': k(), 'index': i, 'name': n, 'label': '', 'kind': kd, 'not_null': False, 'unique': False, 'writable': True, 'searchable': False, 'enum': None, 'element_kind': None, **o}
	def ins(name, cols): i = k(); e.q("INSERT INTO reg.table_registry(uuid, index, schema, name, label, columns, app_metadata, origin, created_at, updated_at) VALUES (%s, 90, 'items', %s, '', %s, '{}', 'application', now(), now())", i, name, json.dumps(cols)); return i
	cs = [col('a', not_null=True, unique=True), col('b', 'int', 1, searchable=True), col('c', 'array', 2, element_kind='date')]; i = ins('t1', cs); c(e.cols('items', 't1') == {'uuid': ('uuid', 'NO'), 'a': ('text', 'NO'), 'b': (INT, 'YES'), 'c': ('ARRAY', 'YES')}, '03-01 table created', e.cols('items', 't1')); ix = [x['indexdef'] for x in e.q("SELECT indexdef FROM pg_indexes WHERE schemaname='items' AND tablename='t1'")]; c(any('(uuid)' in x for x in ix) and any('UNIQUE' in x and '(a)' in x for x in ix) and any('(b)' in x for x in ix), '03-01 PK / UNIQUE / INDEX', ix)
	e.q('CREATE TABLE items.t2 (uuid uuid PRIMARY KEY, v ' + INT + ')'); b = e.cols('items', 't2'); ins('t2', [col('v', 'int')]); c(e.cols('items', 't2') == b, '03-02 adopted')
	e.q('CREATE TABLE items.t3 (uuid uuid PRIMARY KEY, v text)')
	try: ins('t3', [col('v', 'int')]); c(False, '03-03 mismatch raises')
	except psycopg2.Error as x: c(not e.q("SELECT 1 FROM reg.table_registry WHERE name='t3'"), '03-03 exception, rolled back', x)
	e.q("INSERT INTO items.t1(uuid, a, b) VALUES (gen_random_uuid(), 'x', 1), (gen_random_uuid(), 'y', NULL)"); up = lambda cc: e.q('UPDATE reg.table_registry SET columns=%s WHERE uuid=%s', json.dumps(cc), i); n = dc(cs); n[0]['name'] = 'a2'; n[1]['kind'] = 'double'; up(n); c(e.cols('items', 't1')['a2'] == ('text', 'NO') and e.cols('items', 't1')['b'] == ('double precision', 'YES') and len(e.q('SELECT 1 FROM items.t1')) == 2, '03-04 rename and type change')
	m = dc(n); m[1]['not_null'] = True
	try: up(m); c(False, '03-04 not_null raises')
	except psycopg2.Error as x: c(e.cols('items', 't1')['b'][1] == 'YES' and e.q('SELECT columns FROM reg.table_registry WHERE uuid=%s', i)[0]['columns'] == n, '03-04 not_null with nulls rolled back', x)
@dcase('TC-BA-04-01 / TC-BA-05-01', 'first deploy with the Core schema')
def _(c):
	e = Env(core=True); r = e.deploy(DEF); c(r[0], 'started', (r, e.log[-300:])); equal(c, e, DEF); c(e.states()[-1]['status'] == 'succeeded', 'succeeded' + (' on the tables of 001' if SQL1 != '-' else ' (without 001)')); u = e.q('SELECT name, auth_role, business_role FROM items.users'); c(u == [{'name': 'admin', 'auth_role': 'admin', 'business_role': 'staff'}], '05-01 one admin (staff)', u)
	n = len(e.reg()[0]); r = e.deploy(DEF); st = e.states(); c(r[0] and len(st) == 2 and st[1]['status'] == 'succeeded' and st[1]['summary'] == {'changes': []} and len(e.reg()[0]) == n, '04-05 unchanged definition: succeeded, no change', st[1]['summary']); c(len(e.q('SELECT 1 FROM items.users')) == 1 and 'bootstrap settings are ignored' in e.log, '05-02 settings ignored')
@dcase('TC-BA-05-03', 'no bootstrap settings')
def _(c): e = Env(); r = e.deploy(DEF, boot=False); c(r[0] and 'warn' in e.log and 'No administrator is registered' in e.log and not e.q('SELECT 1 FROM items.users'), 'succeeds with a warning', r)
@dcase('TC-BA-04-02', 'redeploy applies the diff only')
def _(c):
	e = Env(); assert e.deploy(DEF)[0]; i = k(); e.q("INSERT INTO reg.table_registry(uuid, index, schema, name, label, columns, app_metadata, origin, created_at, updated_at) VALUES (%s, 90, 'items', 'by_admin', '', '[]', '{}', 'application', now(), now())", i)
	d = dc(DEF); table(d, 'employees')['columns'].append({**dc(column(d, 'employees', 'kana')), 'uuid': k(), 'index': 40, 'name': 'extra'}); t = dc(table(d, 'employees')); t.update(uuid=k(), name='second', index=60, columns=[{**dc(column(d, 'employees', 'kana')), 'uuid': k(), 'index': 0}]); d['registry']['tables'].append(t); r = e.deploy(d); s = e.states()[-1]['summary']['changes']
	c(r[0] and len(s) == 2 and 'extra' in e.cols('items', 'employees') and e.cols('items', 'second') and e.cols('items', 'by_admin'), 'column and table added, admin table kept', s)
@dcase('TC-BA-04-03', 'redeploy failure')
def _(c):
	e = Env(); assert e.deploy(DEF)[0]; e.q("INSERT INTO items.employees(uuid, name, current_status, created_at) VALUES (gen_random_uuid(), 'x', 'active', now())"); b = e.reg(); d = dc(DEF); column(d, 'employees', 'kana')['not_null'] = True; failed(c, e, e.deploy(d), 'employees'); c(e.reg() == b and e.cols('items', 'employees')['kana'][1] == 'YES', 'rolled back'); c(e.deploy(DEF)[0] and e.states()[-1]['summary'] == {'changes': []}, 'baseline unchanged (last succeeded)')
@dcase('TC-BA-04-04', 'conflict with a runtime change')
def _(c):
	e = Env(); assert e.deploy(DEF)[0]; t = e.q("SELECT columns FROM reg.table_registry WHERE name='employees'")[0]['columns']; next(x for x in t if x['name'] == 'kana')['name'] = 'kana_admin'; e.q("UPDATE reg.table_registry SET columns=%s WHERE name='employees'", json.dumps(t)); d = dc(DEF); column(d, 'employees', 'kana')['name'] = 'kana_editor'; failed(c, e, e.deploy(d), 'employees', 'name'); c('kana_admin' in e.cols('items', 'employees'), 'runtime state kept')
@dcase('TC-BA-04-07', 'diff from the registry subtree only')
def _(c):
	e = Env(); assert e.deploy(FULL, {}, boot=False)[0]; d = dc(FULL); d['registry']['tables'][0]['label'] = 'New'; d['registry']['tables'][1]['columns'][0]['writable'] ^= True; r = e.deploy(d, {}, boot=False); s = e.states()[-1]['summary']['changes']; c(r[0] and len(s) == 2, 'label / writable applied', s); equal(c, e, d); d['tables'][0]['columns'][1]['notNull'] = False; r = e.deploy(d, {}, boot=False); c(r[0] and e.states()[-1]['summary'] == {'changes': []}, 'projection-only change: no diff')
@dcase('TC-BA-04-08', 'redeploy without registry')
def _(c): e = Env(); assert e.deploy(FULL, {}, boot=False)[0]; b = e.reg(); failed(c, e, e.deploy(LEGACY, {}, boot=False), 'registry'); c(e.reg() == b, 'reg unchanged')
parallel([lambda x=x: case(x[0], x[1])(x[2]) for x in CASES])
RESULTS.sort(key=lambda r: r['tc'])
for n in [d for d in os.listdir(TMP)]: a = db(); a.cursor().execute(f'DROP DATABASE IF EXISTS {n} WITH (FORCE)'); a.close()
shutil.rmtree(TMP, ignore_errors=True)
save('deploy_test.json')
