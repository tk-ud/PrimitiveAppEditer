# Step 6 runtime verification (E): drives the deployed API and compares DB state with the expected values.
import json, subprocess, urllib.request, urllib.error, uuid, sys
API = 'http://localhost:8080'
CRED = json.load(open(r'E:\User\AppEditer\pae-step6-r2\seed-config\test-credentials.json', encoding='utf-8'))
OUT = r'E:\User\AppEditer\pae-step6-r2\evidence\logs\runtime-api-results.json'
results = []

def call(method, path, body=None, token=None):
	data = None if body is None else json.dumps(body).encode()
	req = urllib.request.Request(API + path, data=data, method=method, headers={'Content-Type': 'application/json', **({'Authorization': 'Bearer ' + token} if token else {})})
	try:
		with urllib.request.urlopen(req) as r:
			t = r.read().decode(); return r.status, (json.loads(t) if t else None)
	except urllib.error.HTTPError as e:
		t = e.read().decode(); return e.code, (json.loads(t) if t else None)

def sql(q):
	return subprocess.run(['docker', 'exec', 'step6r2-database-1', 'psql', '-U', 'application', '-d', 'application', '-At', '-c', q], capture_output=True, text=True).stdout.strip()

def check(rid, name, expected, actual, evidence=None):
	ok = expected == actual
	results.append({'id': rid, 'name': name, 'expected': expected, 'actual': actual, 'result': 'passed' if ok else 'failed', 'evidence': evidence})
	print(('PASS' if ok else 'FAIL'), rid, name, '| expected', expected, '| actual', actual)

admin_id = CRED['admin']['id'] if 'admin' in CRED else CRED['id']
admin_pass = CRED['admin']['password'] if 'admin' in CRED else CRED['password']

# --- auth
s, b = call('POST', '/api/auth/sign-in', {'id': admin_id, 'pass': 'wrong-pass'})
check('R-01', 'sign-in with a wrong pass is rejected', 401, s)
s, b = call('POST', '/api/auth/sign-in', {'id': admin_id, 'pass': admin_pass})
admin = b['token'] if s == 200 else None
check('R-02', 'admin sign-in returns token and role', (200, 'admin'), (s, b and b.get('user_role')))
check('R-03', 'logs.auth records sign_in', '1', sql("select count(*) from logs.auth where action='sign_in'"))
s, b = call('GET', '/api/crud/search?table_id=x')
check('R-04', 'private API without token is 401', 401, s)
s, b = call('POST', '/api/auth/sign-up', {'id': 'normal1', 'pass': 'Normal-Step6-Test!', 'pass_confirm': 'different'})
check('R-05', 'sign-up with pass_confirm mismatch is 400', 400, s)
s, b = call('POST', '/api/auth/sign-up', {'id': 'normal1', 'pass': 'Normal-Step6-Test!', 'pass_confirm': 'Normal-Step6-Test!'})
normal_uuid = b and b.get('user_uuid')
check('R-06', 'sign-up creates a normal user and logs.auth sign_up', (201, 'normal', '1'), (s, sql("select role from items.users where name='normal1'"), sql("select count(*) from logs.auth where action='sign_up'")))
s, b = call('POST', '/api/auth/sign-up', {'id': 'normal1', 'pass': 'Normal-Step6-Test!', 'pass_confirm': 'Normal-Step6-Test!'})
check('R-07', 'duplicate sign-up id is 409', 409, s)
s, b = call('POST', '/api/auth/sign-in', {'id': 'normal1', 'pass': 'Normal-Step6-Test!'})
normal = b['token'] if s == 200 else None
check('R-08', 'normal sign-in', (200, 'normal'), (s, b and b.get('user_role')))

# --- registry
s, b = call('GET', '/api/registry/tables', token=admin)
tables = {f"{t['schema']}.{t['name']}": t for t in b['data']} if s == 200 else {}
check('R-09', 'registry tables lists the 10 tables', (200, 10), (s, len(tables)))
s, b = call('GET', '/api/registry/enums', token=admin)
check('R-10', 'registry enums (enum_registry not in Application Definition) answers 501', 501, s)
s, b = call('GET', '/api/registry/dtos', token=admin)
dtos = {d['name']: d for d in b['data']} if s == 200 else {}
check('R-11', 'registry dtos lists the 3 relations', (200, 3), (s, len(dtos)))

T = lambda n: tables[n]['uuid']
# --- CRUD + idempotency + mutation history
key = str(uuid.uuid4())
body = {'table_id': T('items.employees'), 'idempotency_key': key, 'data': {'name': 'Taro Step6', 'user': normal_uuid, 'status': None}}
body['data'] = {k: v for k, v in body['data'].items() if v is not None}
cols = [c['name'] for c in tables['items.employees']['columns']]
s, b = call('POST', '/api/crud', body, normal)
emp = b and b.get('table_uuid'); mut = b and b.get('mutation_uuid')
check('R-12', 'POST /api/crud creates an employee (columns: ' + ','.join(cols) + ')', (200, False), (s, b and b.get('replayed')), b)
s, b = call('POST', '/api/crud', body, normal)
check('R-13', 'same idempotency_key replays the same mutation without a second row', (200, True, mut, emp, '1', '1'),
	(s, b and b.get('replayed'), b and b.get('mutation_uuid'), b and b.get('table_uuid'), sql(f"select count(*) from logs.mutations where idempotency_key='{key}'"), sql("select count(*) from items.employees where name='Taro Step6'")))
check('R-14', 'items_status insert and items_data rows recorded for the insert', ('insert', True),
	(sql(f"select action from logs.items_status where table_uuid='{emp}'"), int(sql(f"select count(*) from logs.items_data where table_uuid='{emp}'") or 0) >= 1))
s, b = call('PATCH', f'/api/crud/{emp}', {'table_id': T('items.employees'), 'idempotency_key': str(uuid.uuid4()), 'data': {'name': 'Taro Step6 Updated'}}, normal)
check('R-15', 'PATCH updates the row and records items_data', (200, 'Taro Step6 Updated', '1'), (s, sql(f"select name from items.employees where uuid='{emp}'"), sql(f"select count(*) from logs.items_data where table_uuid='{emp}' and column_name='name' and column_value='Taro Step6 Updated'")))
s, b = call('PATCH', f'/api/crud/{emp}', {'table_id': T('items.employees'), 'idempotency_key': str(uuid.uuid4()), 'data': {'no_such_column': 1}}, normal)
check('R-16', 'PATCH with an unknown column is 400', 400, s)
s, b = call('GET', f"/api/crud/search?table_id={T('items.employees')}&text=Updated", token=normal)
check('R-17', 'text search finds the employee', (200, [emp]), (s, [r['uuid'] for r in (b or {}).get('data', [])]))
dto = next((d for d in dtos.values() if d['main_table'] == T('items.employees')), None)
if dto:
	s, b = call('GET', f"/api/crud/search?table_id={T('items.employees')}&dto_id={dto['uuid']}&text=Updated", token=normal)
	row = (b or {}).get('data', [{}])[0] if s == 200 and b['data'] else {}
	check('R-18', 'dto search joins the users table as a nested object', (200, 'normal1'), (s, (row.get('users') or {}).get('name') if isinstance(row.get('users'), dict) else row.get('users')), row)
s, b = call('GET', f"/api/crud/search?table_id={T('logs.mutations')}&start_date=2026-01-01", token=normal)
check('R-19', 'date search on a table without start_date / end_date is 400', 400, s)
s, b = call('DELETE', f'/api/crud/{emp}', {'table_id': T('items.employees'), 'idempotency_key': str(uuid.uuid4())}, normal)
s2, b2 = call('GET', f"/api/crud/search?table_id={T('items.employees')}&text=Updated", token=normal)
check('R-20', 'DELETE is a logical delete (row kept, items_status delete, excluded from search)', (200, '1', 'delete', []),
	(s, sql(f"select count(*) from items.employees where uuid='{emp}'"), sql(f"select action from logs.items_status where table_uuid='{emp}' order by created_at desc limit 1"), [r['uuid'] for r in (b2 or {}).get('data', [])]))
s, b = call('DELETE', f"/api/crud/{uuid.uuid4()}", {'table_id': T('logs.auth'), 'idempotency_key': str(uuid.uuid4())}, normal)
check('R-21', 'logs schema delete is not defined (501)', 501, s)

# --- inventory
def inv(path, body, token=admin):
	return call('POST', '/api/inventory/' + path, {'idempotency_key': str(uuid.uuid4()), **body}, token)
items_of = lambda p: call('GET', f'/api/inventory/items?product_id={p}', token=admin)[1]['data']
status_of = lambda p: sorted(i['status'] for i in items_of(p))
k = str(uuid.uuid4())
s, b = call('POST', '/api/inventory/purchase', {'idempotency_key': k, 'product_id': 'OF-010', 'quantity': 3}, normal)
check('R-22', 'purchase 3 issues 3 await stock items', (200, ['await stock'] * 3), (s, status_of('OF-010')))
s, b = call('POST', '/api/inventory/purchase', {'idempotency_key': k, 'product_id': 'OF-010', 'quantity': 3}, normal)
check('R-23', 'purchase replay with the same key adds nothing', (200, True, 3), (s, b and b.get('replayed'), len(items_of('OF-010'))))
s, b = inv('sell', {'product_id': 'OF-010', 'quantity': 1}, normal)
check('R-24', 'sell is rejected while only await stock exists', 409, s)
awaiting = [i['uuid'] for i in items_of('OF-010')]
s, b = inv('receive', {'items': awaiting[:2]}, normal)
check('R-25', 'receive 2 -> buyed with buying_date', (200, ['await stock', 'buyed', 'buyed'], '2'), (s, status_of('OF-010'), sql("select count(*) from logs.trade_unique_item where product_id='OF-010' and buying_date is not null")))
s, b = inv('receive', {'items': awaiting[:1]}, normal)
check('R-26', 'receiving an already buyed item is 409', 409, s)
first = sql("select uuid from logs.trade_unique_item where product_id='OF-010' and status='buyed' order by buying_date asc nulls last, uuid limit 1")
s, b = inv('sell', {'product_id': 'OF-010', 'quantity': 1}, normal)
check('R-27', 'sell 1 consumes the earliest buyed item (上位から) with sold_date', (200, 'sold', True), (s, sql(f"select status from logs.trade_unique_item where uuid='{first}'"), sql(f"select sold_date is not null from logs.trade_unique_item where uuid='{first}'") == 't'))
s, b = inv('use', {'product_id': 'OF-010', 'quantity': 1, 'bringout_user': 'mechanic-a'}, normal)
check('R-28', 'use 1 -> used with used_date and bringout_user', (200, '1'), (s, sql("select count(*) from logs.trade_unique_item where product_id='OF-010' and status='used' and used_date is not null and bringout_user='mechanic-a'")))
s, b = inv('use', {'product_id': 'OF-010', 'quantity': 1}, normal)
check('R-29', 'use with no buyed / reserved left is 409 (await stock not usable)', 409, s)
s, b = inv('lost', {'items': [awaiting[2]]}, normal)
check('R-30', 'lost on await stock is rejected (needs verdicter)', 409, s)
s, b = inv('receive', {'items': [awaiting[2]]}, normal)
s, b = inv('lost', {'items': [awaiting[2]]}, normal)
check('R-31', 'lost on a buyed item -> lost', (200, 'lost'), (s, sql(f"select status from logs.trade_unique_item where uuid='{awaiting[2]}'")))
s, b = call('GET', '/api/inventory/cleanup-targets', token=normal)
check('R-32', 'cleanup targets list sold / used / lost', (200, 3), (s, len((b or {}).get('data', []))))
check('R-33', 'each successful mutating request is exactly one logs.mutations row; rejected ones leave none (9 successes so far)', '9', sql('select count(*) from logs.mutations'))

# --- stocktaking
stocks = {r['product_id']: r for r in call('GET', '/api/inventory/stocks', token=admin)[1]['data']}
bp = stocks['BP-001']
s, b = inv('stocktaking', {'target': bp['uuid'], 'location': 'Shelf A', 'current': 2}, normal)
ver = sql("select uuid from logs.stocks_verification where location='Shelf A'")
check('R-34', 'stocktaking request is pending with request_user', (200, 'pending', 'normal1'), (s, sql(f"select decision from logs.stocks_verification where uuid='{ver}'"), sql(f"select request_user from logs.stocks_verification where uuid='{ver}'")))
s, b = inv(f'stocktaking/{ver}/decide', {'decision': 'approve'}, normal)
check('R-35', 'non-admin decision is 403', 403, s)
s, b = inv(f'stocktaking/{ver}/decide', {'decision': 'approve'}, admin)
check('R-36', 'admin approve applies the diff to stock_config.current (3 -> 2)', (200, 'approve', '2'), (s, sql(f"select decision from logs.stocks_verification where uuid='{ver}'"), sql("select current::text from items.stock_config where product_id='BP-001'").rstrip('0').rstrip('.') or '0'))
s, b = inv(f'stocktaking/{ver}/decide', {'decision': 'reject'}, admin)
check('R-37', 'deciding again is 409', 409, s)
s, b = inv('stocktaking', {'target': bp['uuid'], 'location': 'Shelf B', 'current': 10}, normal)
ver2 = sql("select uuid from logs.stocks_verification where location='Shelf B'")
s, b = inv(f'stocktaking/{ver2}/decide', {'decision': 'reject'}, admin)
check('R-38', 'reject changes nothing but decision / verdicter', (200, 'reject', '2'), (s, sql(f"select decision from logs.stocks_verification where uuid='{ver2}'"), sql("select current::text from items.stock_config where product_id='BP-001'").rstrip('0').rstrip('.')))
of = stocks['OF-010']
before = len(items_of('OF-010'))
s, b = inv('stocktaking', {'target': of['uuid'], 'location': 'Shelf C', 'current': 1}, normal)
ver3 = sql("select uuid from logs.stocks_verification where location='Shelf C'")
s, b = inv(f'stocktaking/{ver3}/decide', {'decision': 'approve'}, admin)
check('R-39', 'approve on an individually managed product with diff +1 issues one buyed item', (200, before + 1, '1'), (s, len(items_of('OF-010')), sql("select current::text from items.stock_config where product_id='OF-010'").rstrip('0').rstrip('.')))

# --- function binding / generic API / security observations
s, b = call('POST', '/api/functions/cabec276-407e-4a1a-8a22-044945bf087d', {'records': [{'a': 1}, {'a': 2}]})
check('R-40', 'Function Binding Aggregate (constructor op default count) via /api/functions', (200, 2), (s, b))
s, b = call('GET', '/api/tables/items/users')
check('R-41', 'generated /api/tables is reachable without sign-in (observation)', 200, s, {'columns_exposed': sorted((b or [{}])[0].keys()) if isinstance(b, list) and b else b})
s, b = call('PATCH', f'/api/crud/{normal_uuid}', {'table_id': T('items.users'), 'idempotency_key': str(uuid.uuid4()), 'data': {'role': 'admin'}}, normal)
check('R-42', 'normal user changing own role via /api/crud (writable undefined at runtime; observation)', 200, s, sql(f"select role from items.users where uuid='{normal_uuid}'"))

json.dump(results, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('passed', sum(r['result'] == 'passed' for r in results), 'of', len(results))
