"""Deploy / reg migration cases. Each case has its own database and its own copy of the API binaries (the Definition is read next to them).
argv: <binaries dir> <application.definition.json> <001 sql or -> [Output of a Project whose first table has every kind]"""
from h import *
import copy, hashlib, shutil, subprocess, tempfile
BIN, DEF, SQL1 = sys.argv[1], json.load(open(sys.argv[2], encoding='utf-8')), sys.argv[3]
META = json.load(open(f'{ROOT}/src/config/application.registry-metadata.json', encoding='utf-8'))
FIX = 'E:/User/AppEditer/PrimitiveAppEditer/docs/primitive-app-editor/business-app-contract/fixtures/'
FULL, LEGACY = (json.load(open(FIX + f'application.definition.{n}.json', encoding='utf-8')) for n in ('full-registry', 'legacy-only'))
TMP = tempfile.mkdtemp(prefix='pae-deploy-'); port = iter(range(8110, 8300)); lock = threading.Lock(); slots = threading.Semaphore(4)
dc = copy.deepcopy
def table(d, n): return next(t for t in d['registry']['tables'] if t['name'] == n)
PG = dict(uuid='UUID', text='TEXT', int='BIGINT', double='DOUBLE PRECISION', bool='BOOLEAN', date='DATE', timestamp='TIMESTAMPTZ', enum='TEXT', json='JSONB')
def ddl(ts):
	"""Test-side stand-in for the DDL of the Core, only for fixtures that have no exported 001_init_postgresql.sql."""
	out = ['CREATE SCHEMA IF NOT EXISTS items; CREATE SCHEMA IF NOT EXISTS logs;']
	for t in ts:
		n = f'"{t["schema"]}"."{t["name"]}"'; ty = lambda x: PG[x['element_kind']] + '[]' if x['kind'] == 'array' else PG[x['kind']]
		out.append(f'CREATE TABLE {n} (uuid UUID PRIMARY KEY' + ''.join(f', "{x["name"]}" {ty(x)}' + ' NOT NULL' * x['not_null'] + ' UNIQUE' * x['unique'] for x in t['columns']) + ');'); out += [f'CREATE INDEX ON {n} ("{x["name"]}");' for x in t['columns'] if x['searchable']]
	return '\n'.join(out)
def canon(v):
	"""Json.Canonical of the Application: sorted keys and the default escaping of System.Text.Json."""
	if isinstance(v, dict): return '{' + ','.join(canon(a) + ':' + canon(v[a]) for a in sorted(v)) + '}'
	if isinstance(v, list): return '[' + ','.join(map(canon, v)) + ']'
	if not isinstance(v, str): return json.dumps(v)
	esc = {'\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f'}; return '"' + ''.join(esc.get(ch) or (ch if 32 <= ord(ch) < 127 and ch not in '"&\'+<>`' else ''.join(f'\\u{int.from_bytes(ch.encode("utf-16-be")[x:x+2], "big"):04X}' for x in range(0, len(ch.encode("utf-16-be")), 2))) for ch in v) + '"'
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
	def tx(s, source, q, *a):
		"""One statement with a declared change source (None = undeclared)."""
		s.q('BEGIN')
		try:
			if source: s.q(f"SET LOCAL reg.change_source = '{source}'")
			r = s.q(q, *a); s.q('COMMIT'); return r
		except psycopg2.Error: s.q('ROLLBACK'); raise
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
INT = 'bigint'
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
def _(c): e = Env(core=True); r = e.deploy(DEF); t = {str(x['uuid']): x['app_metadata'] for x in e.reg()[0]}; c(r[0] and all(t[k_] == v for k_, v in META['tables'].items()), 'app_metadata equals the file', r)
def equal(c, e, d, origin='editor'):
	t, en, dt = e.reg(); pick = lambda row, src: {a: (str(row[a]) if a in ('uuid', 'main_table') else row[a] == __import__('datetime').datetime.fromisoformat(src[a].replace('Z', '+00:00')) and src[a] if a == 'created_at' else row[a]) for a in src}
	for rows, key in ((t, 'tables'), (en, 'enums'), (dt, 'relations')):
		src = sorted(d['registry'][key], key=lambda x: x['uuid']); got = [pick(r, s) for r, s in zip(rows, src)]; srt = lambda x: {**x, 'columns': sorted(x['columns'], key=lambda y: y['index'])} if 'columns' in x else x
		c(len(rows) == len(src) and [srt(x) for x in got] == [srt(x) for x in src] and all(r['origin'] == origin for r in rows), f'reg {key} equal field by field', [(g, s) for g, s in zip(got, src) if srt(g) != srt(s)][:1])
@dcase('TC-BA-02-04 / TC-BA-04-06', 'registry subtree is the input (fixture)')
def _(c):
	e = Env(); e.q(ddl(FULL['registry']['tables'])); r = e.deploy(FULL, {}, boot=False); c(r[0], 'started', (r, e.log[-300:])); equal(c, e, FULL); st = e.states()[-1]; dj = st['definition'] if isinstance(st['definition'], str) else json.dumps(st['definition'])
	d = json.loads(dj); c(set(d) == {'registry', 'metadata'}, 'definition stores registry + metadata', list(d)); h = hashlib.sha256(canon(d).encode()).hexdigest(); c(h == st['definition_hash'], 'definition_hash is the SHA-256 of the canonical definition', (h[:16], st['definition_hash'][:16]))
@dcase('TC-BA-02-05', 'missing registry key')
def _(c):
	v1, v2 = dc(FULL), dc(FULL); del v1['registry']['enums']; del v2['registry']['tables'][0]['columns'][0]['writable']
	for d, n in ((LEGACY, 'registry'), (v1, 'enums'), (v2, 'writable')): e = Env(); failed(c, e, e.deploy(d, {}, boot=False), n)
col = lambda n, kd='text', i=0, **o: {'uuid': k(), 'index': i, 'name': n, 'label': '', 'kind': kd, 'not_null': False, 'unique': False, 'writable': True, 'searchable': False, 'enum': None, 'element_kind': None, **o}
def ins(e, who, name, cols): i = k(); e.tx(who, "INSERT INTO reg.table_registry(uuid, index, schema, name, label, columns, app_metadata, origin, created_at, updated_at) VALUES (%s, 90, 'items', %s, '', %s, '{}', 'application', now(), now())", i, name, json.dumps(cols)); return i
def up(e, who, i, cols): e.tx(who, 'UPDATE reg.table_registry SET columns=%s WHERE uuid=%s', json.dumps(cols), i)
PHYS = """SELECT table_schema, table_name, column_name, data_type, is_nullable, NULL FROM information_schema.columns WHERE table_schema IN ('items', 'logs') UNION ALL SELECT schemaname, tablename, indexname, indexdef, '', NULL FROM pg_indexes WHERE schemaname IN ('items', 'logs') ORDER BY 1, 2, 3"""
def raises(c, e, what, f, *names):
	"""f must raise; reg and the physical schema stay as they were."""
	b = e.reg(), e.q(PHYS)
	try: f(); return c(False, what + ': raises')
	except psycopg2.Error as x: return c((e.reg(), e.q(PHYS)) == b and all(n in str(x) for n in names), what + ': exception, reg and physical schema unchanged', str(x).splitlines()[0])
@dcase('TC-BA-03-01', 'insert creates table (admin)')
def _(c):
	e = Env(core=True); assert e.deploy(DEF)[0]; ins(e, 'admin', 't1', [col('a', not_null=True, unique=True), col('b', 'int', 1, searchable=True), col('c', 'array', 2, element_kind='date')]); c(e.cols('items', 't1') == {'uuid': ('uuid', 'NO'), 'a': ('text', 'NO'), 'b': (INT, 'YES'), 'c': ('ARRAY', 'YES')}, 'table created', e.cols('items', 't1')); ix = [x['indexdef'] for x in e.q("SELECT indexdef FROM pg_indexes WHERE schemaname='items' AND tablename='t1'")]; c(any('(uuid)' in x for x in ix) and any('UNIQUE' in x and '(a)' in x for x in ix) and any('(b)' in x for x in ix), 'PK / UNIQUE / INDEX', ix)
	e.q('CREATE TABLE items.t2 (uuid uuid PRIMARY KEY)'); raises(c, e, 'admin insert on an existing physical table', lambda: ins(e, 'admin', 't2', []), 'already used')
@dcase('TC-BA-03-02 / TC-BA-03-03', 'existing table under deploy')
def _(c):
	e = Env(core=True); assert e.deploy(DEF)[0]; good = [col('v', 'int', searchable=True), col('w', not_null=True, unique=True)]; e.q(ddl([{'schema': 'items', 'name': f't{n}', 'columns': good} for n in range(9)])); b = e.q(PHYS); ins(e, 'deploy', 't0', good); c(e.q(PHYS) == b, '03-02 matching table accepted, table unchanged')
	for n, (what, x) in enumerate({'type': [{**good[0], 'kind': 'text'}, good[1]], 'NOT NULL': [good[0], {**good[1], 'not_null': False}], 'UNIQUE': [good[0], {**good[1], 'unique': False}], 'INDEX missing in the Registry': [{**good[0], 'searchable': False}, good[1]], 'INDEX missing in the database': [good[0], {**good[1], 'searchable': True}], 'extra physical column': [good[0]], 'missing physical column': good + [col('z', index=2)], 'name': [{**good[0], 'name': 'v2'}, good[1]]}.items()): raises(c, e, f'03-03 {what} differs', lambda: ins(e, 'deploy', f't{n + 1}', x))
	raises(c, e, '03-03 no physical table', lambda: ins(e, 'deploy', 'absent', good), 'does not exist')
@dcase('TC-BA-03-04', 'rename / kind change / not null (admin)')
def _(c):
	e = Env(core=True); assert e.deploy(DEF)[0]; cs = [col('a', not_null=True, unique=True), col('b', 'int', 1, searchable=True)]; i = ins(e, 'admin', 't1', cs); e.q("INSERT INTO items.t1(uuid, a, b) VALUES (gen_random_uuid(), 'x', 1), (gen_random_uuid(), 'y', NULL)"); n = dc(cs); n[0]['name'] = 'a2'; n[1]['kind'] = 'double'; up(e, 'admin', i, n)
	c(e.cols('items', 't1')['a2'] == ('text', 'NO') and e.cols('items', 't1')['b'] == ('double precision', 'YES') and e.q('SELECT a2, b FROM items.t1 ORDER BY 1') == [{'a2': 'x', 'b': 1.0}, {'a2': 'y', 'b': None}], 'rename and type change, data kept'); m = dc(n); m[1]['not_null'] = True; raises(c, e, 'not_null with nulls', lambda: up(e, 'admin', i, m), 'no value')
@dcase('TC-BA-03-06', 'deploy source runs no DDL')
def _(c):
	e = Env(core=True); assert e.deploy(DEF)[0]; t = e.q("SELECT uuid::text AS uuid, columns FROM reg.table_registry WHERE name='employees'")[0]; n = t['columns'] + [col('extra', index=99)]
	raises(c, e, 'column added, physical column absent', lambda: up(e, 'deploy', t['uuid'], n), 'does not have the column'); e.q('ALTER TABLE items.employees ADD COLUMN extra TEXT'); b = e.q(PHYS); up(e, 'deploy', t['uuid'], n); c(e.q(PHYS) == b and e.q("SELECT columns FROM reg.table_registry WHERE name='employees'")[0]['columns'] == n, 'physical column present: succeeds without DDL')
	d = lambda: e.tx('deploy', 'DELETE FROM reg.table_registry WHERE uuid=%s', t['uuid']); raises(c, e, 'delete while the table exists', d, 'still exists'); e.q('DROP TABLE items.employees'); d(); c(not e.q("SELECT 1 FROM reg.table_registry WHERE name='employees'"), 'delete after the drop: succeeds')
@dcase('TC-BA-03-07', 'undeclared change source')
def _(c):
	e = Env(core=True); assert e.deploy(DEF)[0]; t = e.q("SELECT uuid::text AS uuid, columns FROM reg.table_registry WHERE name='employees'")[0]
	for w in (None, 'other'):
		raises(c, e, f'update, source {w}', lambda: e.tx(w, "UPDATE reg.table_registry SET label='x' WHERE uuid=%s", t['uuid']), 'change_source'); raises(c, e, f'insert, source {w}', lambda: ins(e, w, 'n1', []), 'change_source'); raises(c, e, f'delete, source {w}', lambda: e.tx(w, 'DELETE FROM reg.table_registry WHERE uuid=%s', t['uuid']), 'change_source')
	e.tx('admin', "UPDATE reg.table_registry SET label='y' WHERE uuid=%s", t['uuid']); raises(c, e, 'the declaration ends with its transaction', lambda: e.tx(None, "UPDATE reg.table_registry SET label='z' WHERE uuid=%s", t['uuid']), 'change_source')
if len(sys.argv) > 4:
	@dcase('TC-BA-03-05', 'kind map equals the Core projection (001 of a Project with every kind)')
	def _(c):
		K = json.load(open(sys.argv[4] + '/application.definition.json', encoding='utf-8'))['registry']['tables'][0]; core = Env(); core.q('DROP SCHEMA IF EXISTS items, logs, registry, primitive_app CASCADE'); core.q(open(sys.argv[4] + '/001_init_postgresql.sql', encoding='utf-8').read()); e = Env(core=True); assert e.deploy(DEF)[0]
		cs = [{**x, 'enum': EID['action'] if x['enum'] else None} for x in K['columns']]; ins(e, 'admin', K['name'], cs); ty = lambda v: {r['attname']: r['t'] for r in v.q('SELECT attname, format_type(atttypid, atttypmod) AS t FROM pg_attribute WHERE attrelid=%s::regclass AND attnum > 0', f'items.{K["name"]}')}; a, b = ty(core), ty(e)
		c(a == b and len(a) == len(cs) + 1, 'identical PostgreSQL types', b); g = {x['name']: b[x['name']] for x in cs}; kinds = {(x['kind'], x['element_kind']) for x in cs}; c({x[0] for x in kinds} == {*PG, 'array'} and {x[1] for x in kinds if x[1]} == {*PG} - {'json'}, 'every kind and element kind present', sorted(map(str, kinds))); c(all(b[x['name']] == 'bigint' for x in cs if x['kind'] == 'int') and all(b[x['name']] == 'bigint[]' for x in cs if x['element_kind'] == 'int'), 'int BIGINT, array of int BIGINT[]')
@dcase('TC-BA-04-01 / TC-BA-05-01', 'first deploy with the Core schema')
def _(c):
	e = Env(core=True); r = e.deploy(DEF); c(r[0], 'started', (r, e.log[-300:])); equal(c, e, DEF); c(e.states()[-1]['status'] == 'succeeded', 'succeeded' + (' on the tables of 001' if SQL1 != '-' else ' (without 001)')); u = e.q('SELECT name, auth_role, business_role FROM items.users'); c(u == [{'name': 'admin', 'auth_role': 'admin', 'business_role': 'staff'}], '05-01 one admin (staff)', u)
	n = len(e.reg()[0]); r = e.deploy(DEF); st = e.states(); c(r[0] and len(st) == 2 and st[1]['status'] == 'succeeded' and st[1]['summary'] == {'changes': []} and len(e.reg()[0]) == n, '04-05 unchanged definition: succeeded, no change', st[1]['summary']); c(len(e.q('SELECT 1 FROM items.users')) == 1 and 'bootstrap settings are ignored' in e.log, '05-02 settings ignored')
@dcase('TC-BA-05-03', 'no bootstrap settings')
def _(c): e = Env(core=True); r = e.deploy(DEF, boot=False); c(r[0] and 'warn' in e.log and 'No administrator is registered' in e.log and not e.q('SELECT 1 FROM items.users'), 'succeeds with a warning', r)
@dcase('TC-BA-04-13', 'conflict without a schema change (start-up path)')
def _(c):
	e = Env(core=True); assert e.deploy(DEF)[0]; e.tx('admin', "UPDATE reg.table_registry SET label='Admin label' WHERE name='employees'"); b = e.reg(), e.q(PHYS); d = dc(DEF); table(d, 'employees')['label'] = 'Editor label'; failed(c, e, e.deploy(d), 'employees', 'label'); c((e.reg(), e.q(PHYS)) == b, 'reg unchanged'); r = e.deploy(DEF); c(r[0] and e.states()[-1]['summary'] == {'changes': []} and (e.reg(), e.q(PHYS)) == b, 'the old API starts, baseline unchanged', r)
@dcase('EXTRA-DEPLOY-VERIFY', 'a new definition without its DDL is rejected at start-up (no silent repair)')
def _(c):
	e = Env(core=True); assert e.deploy(DEF)[0]; b = e.reg(), e.q(PHYS); d = dc(DEF); table(d, 'employees')['columns'].append(col('extra', index=40)); failed(c, e, e.deploy(d), 'employees', 'extra'); c((e.reg(), e.q(PHYS)) == b, 'reg and physical schema unchanged')
@dcase('TC-BA-04-14 (setting)', 'missing Registry__MetadataFile names the setting')
def _(c): e = Env(core=True); failed(c, e, e.deploy(DEF, Registry__MetadataFile=''), 'Registry:MetadataFile'); c(not e.reg()[0], 'no reg entry')
@dcase('TC-BA-04-07', 'diff from the registry subtree only')
def _(c):
	e = Env(); e.q(ddl(FULL['registry']['tables'])); assert e.deploy(FULL, {}, boot=False)[0]; d = dc(FULL); d['registry']['tables'][0]['label'] = 'New'; d['registry']['tables'][1]['columns'][0]['writable'] ^= True; r = e.deploy(d, {}, boot=False); s = e.states()[-1]['summary']['changes']; c(r[0] and len(s) == 2, 'label / writable applied', s); equal(c, e, d); d['tables'][0]['columns'][1]['notNull'] = False; r = e.deploy(d, {}, boot=False); c(r[0] and e.states()[-1]['summary'] == {'changes': []}, 'projection-only change: no diff')
@dcase('TC-BA-04-08', 'redeploy without registry')
def _(c): e = Env(); e.q(ddl(FULL['registry']['tables'])); assert e.deploy(FULL, {}, boot=False)[0]; b = e.reg(); failed(c, e, e.deploy(LEGACY, {}, boot=False), 'registry'); c(e.reg() == b, 'reg unchanged')
parallel([lambda x=x: case(x[0], x[1])(x[2]) for x in CASES])
RESULTS.sort(key=lambda r: r['tc'])
for n in [d for d in os.listdir(TMP)]: a = db(); a.cursor().execute(f'DROP DATABASE IF EXISTS {n} WITH (FORCE)'); a.close()
shutil.rmtree(TMP, ignore_errors=True)
save('deploy_test.json')
