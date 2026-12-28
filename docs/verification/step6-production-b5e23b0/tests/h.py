"""Helpers of the runtime tests: HTTP client per user, read access to the database, and a result recorder per contract test case."""
import base64, json, os, sys, threading, time, traceback, uuid
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pylib'))
import psycopg2, psycopg2.extras, requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get('API', 'http://127.0.0.1:8090')
ORIGIN = os.environ.get('UI', 'http://localhost:3000')
secret = lambda n: open(f'{ROOT}/deploy/secrets/{n}').read()
DB = dict(host='127.0.0.1', port=int(os.environ.get('DBPORT', '55432')), dbname='application', user=os.environ.get('DBUSER', 'postgres'), password=secret('db-password'))
REG = json.load(open(f'{ROOT}/src/config/business-app.registry.json', encoding='utf-8'))
TID = {t['name']: t['uuid'] for t in REG['table_registry']}
CID = {t['name']: {c['name']: c['uuid'] for c in t['columns']} for t in REG['table_registry']}
EID = {e['name']: e['uuid'] for e in REG['enum_registry']}
RUN = uuid.uuid4().hex[:6]
psycopg2.extras.register_uuid()


def db():
	c = psycopg2.connect(**DB)
	c.autocommit = True
	return c


_c = threading.local()


def sql(q, *a):
	if not hasattr(_c, 'c'):
		_c.c = db()
	with _c.c.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
		cur.execute(q, a or None)
		return [dict(r) for r in cur.fetchall()] if cur.description else cur.rowcount


def one(q, *a):
	r = sql(q, *a)
	return list(r[0].values())[0] if r else None


k = lambda: str(uuid.uuid4())


class R:
	def __init__(self, r):
		self.s, self.h, self.raw = r.status_code, r.headers, r
		try: self.j = r.json()
		except ValueError: self.j = None
		self.code = self.j.get('code') if isinstance(self.j, dict) else None
	def __repr__(self): return f'{self.s} {self.code or ""}'.strip()


class User:
	def __init__(self, name=None, pw=None, create=False):
		self.http = requests.Session()
		self.name, self.pw, self.token = name, pw, None
		if create:
			r = self.call('POST', '/api/auth/sign-up', {'name': name, 'pass': pw, 'pass_confirm': pw})
			assert r.s == 201, r.j
		if name: self.sign_in()
	def sign_in(self):
		r = self.call('POST', '/api/auth/sign-in', {'name': self.name, 'pass': self.pw})
		assert r.s == 200, r.j
		self.token, self.id = r.j['access_token'], r.j['user']['uuid']
		self.cookie = r.raw.cookies.get('pae_refresh')
		self.last = r
		return r
	def call(self, m, p, body=None, headers=None, token=None):
		h = dict(headers or {})
		t = token or self.token
		if t and not p.startswith('/api/auth/s') and not p.startswith('/api/auth/r'): h['Authorization'] = 'Bearer ' + t
		return R(requests.request(m, BASE + p, json=body, headers=h, timeout=60))
	def get(self, p, **q): return R(requests.get(BASE + p, params=q, headers={'Authorization': 'Bearer ' + self.token}, timeout=60))
	def post(self, p, key=None, **b): return self.call('POST', p, {'idempotency_key': key or k(), **b})
	def patch(self, p, key=None, **b): return self.call('PATCH', p, {'idempotency_key': key or k(), **b})
	def delete(self, p, key=None, **b): return self.call('DELETE', p, {'idempotency_key': key or k(), **b})
	# generic CRUD
	def add(self, t, data, key=None): return self.post('/api/crud', key, table_id=TID.get(t, t), data=data)
	def upd(self, t, i, data, key=None): return self.patch(f'/api/crud/{i}', key, table_id=TID.get(t, t), data=data)
	def rm(self, t, i, key=None): return self.delete(f'/api/crud/{i}', key, table_id=TID.get(t, t))
	def search(self, t, **q): return self.get('/api/crud/search', table_id=TID.get(t, t), **q)


def cookie_call(path, cookie, origin=ORIGIN, csrf='1'):
	h = {}
	if origin: h['Origin'] = origin
	if csrf: h['X-CSRF-Protection'] = csrf
	if cookie: h['Cookie'] = 'pae_refresh=' + cookie
	return R(requests.post(BASE + path, headers=h, timeout=60))


RESULTS = []
SHARD, SHARDS = map(int, os.environ.get('SHARD', '0/1').split('/'))
_n = iter(range(10 ** 6))


def case(tc, title=''):
	def deco(f):
		if next(_n) % SHARDS != SHARD: return f
		def run():
			obs = []
			def check(cond, what, value=None):
				obs.append({'check': what, 'observed': str(value)[:600], 'ok': bool(cond)})
				return cond
			try:
				f(check)
				status = 'pass' if obs and all(o['ok'] for o in obs) else 'fail'
			except Exception as e:
				obs.append({'check': 'exception', 'observed': traceback.format_exc()[-900:], 'ok': False})
				status = 'fail'
			RESULTS.append({'tc': tc, 'title': title, 'status': status, 'observations': obs})
			print(f'{status.upper():5} {tc} {title}', flush=True)
			if status != 'pass':
				for o in obs:
					if not o['ok']: print('      -', o['check'], '=>', o['observed'])
		run.__name__ = f.__name__
		run()
		return run
	return deco


def parallel(fs):
	out = [None] * len(fs)
	def w(i):
		try: out[i] = fs[i]()
		except Exception as e: out[i] = e
	ts = [threading.Thread(target=w, args=(i,)) for i in range(len(fs))]
	[t.start() for t in ts]; [t.join() for t in ts]
	return out


def save(name):
	p = os.path.join(ROOT, 'evidence', 'logs', os.environ.get('LOGSET', ''), name.replace('.json', f'.{SHARD}.json') if SHARDS > 1 else name)
	json.dump({'target': BASE, 'run': RUN, 'results': RESULTS}, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
	print(sum(r['status'] == 'pass' for r in RESULTS), 'pass /', len(RESULTS), '->', p)
