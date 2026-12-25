"""TC-BA-04-02 / data retention / history restore after the update deploy (Release 1 -> 2)."""
from h import *
a = User('admin', secret('admin-password')); S = json.load(open(f'{ROOT}/evidence/logs/r2-before-state.json')); b1 = json.load(open(f'{ROOT}/evidence/logs/snap-r1.json')); b2 = json.load(open(f'{ROOT}/evidence/logs/snap-r2-applied.json')); E_ = TID['employees']; DEP = 'df8a809f-3d79-4e20-a61b-7597c9f3a378'
@case('TC-BA-04-02', 'redeploy applies the diff only (real Update Deploy)')
def _(c):
	st = sql('SELECT status, summary FROM reg.deploy_state ORDER BY started_at DESC LIMIT 1')[0]; ch = [(x['action'], x['entity'], x['fields']) for x in st['summary']['changes']]
	c(st['status'] == 'succeeded' and sorted(x[:2] for x in ch) == [('insert', "enum 'department_kind'"), ('insert', "table 'departments'"), ('update', "table 'employees'")], 'only the three Editor changes are applied to reg', ch)
	h = sql("SELECT actor, registry, action FROM reg.registry_history WHERE deploy = (SELECT uuid FROM reg.deploy_state ORDER BY started_at DESC LIMIT 1) ORDER BY 2, 3"); c([(x['actor'], x['registry'], x['action']) for x in h] == [('deploy', 'enum', 'insert'), ('deploy', 'table', 'insert'), ('deploy', 'table', 'update')], 'registry_history', h)
	c(sql('SELECT seq, mode FROM primitive_app.schema_history ORDER BY seq') == [{'seq': 1, 'mode': 'init'}, {'seq': 2, 'mode': 'migrate'}], 'schema_history 1 init, 2 migrate')
	r = a.search(S['runtime_table']); c(r.s == 200 and sorted(x['uuid'] for x in r.j['data']) == sorted(S['rows']) and one("SELECT origin FROM reg.table_registry WHERE name='runtime_notes'") == 'application', 'runtime table and its rows are kept', r.j and r.j['total'])
@case('REDEPLOY-DATA', 'existing rows are kept, the seed is not applied again')
def _(c):
	d = {t: (b1[t], b2[t]) for t in b1 if '.' in t and b1[t] != b2.get(t)}; c(set(d) == {'items.employees', 'primitive_app.schema_history'} and b1['items.employees'][0] == b2['items.employees'][0], 'digest of every table before / after migrate --apply: only employees (new null column) and schema_history differ', d)
	c(one("SELECT count(*) FROM items.employees WHERE name='Seed Employee'") == 1 and one("SELECT count(*) FROM items.stock_config WHERE product_id='SEED-001'") == 1, 'one seed row each')
@case('REDEPLOY-HISTORY', 'state before the redeploy is reconstructed and restored after it')
def _(c):
	e, m = S['employee'], S['mutations']; h = a.get(f'/api/crud/{e}/history', table_id=E_).j; c(h['data'][:3] == S['history']['data'], 'history identical to the one before the redeploy', len(h['data'])); s = a.get(f'/api/crud/{e}/state', table_id=E_, mutation_uuid=m[0]).j['data']; c((s['name'], s['kana']) == ('History 1', 'v1'), 'state at the first update', s)
	c(a.upd('employees', e, {'department': 'b'}).s == 200, 'new column written'); r = a.post(f'/api/crud/{e}/restore', table_id=E_, mutation_uuid=m[0]); g = a.get(f'/api/crud/{e}', table_id=E_).j['data']['values'][E_]; c(r.s == 200 and (g['name'], g['kana'], g['department']) == ('History 1', 'v1', 'b'), 'restored; the column added later is not changed (9.2)', g)
@case('REDEPLOY-NEW-DEFINITION', 'the new table, column and enum are usable')
def _(c):
	r = a.add(DEP, {'name': f'Sales {RUN}', 'kind': 'a'}); c(r.s == 201, 'row in the new table', r); r = a.add(DEP, {'name': f'Sales {RUN}'}); c((r.s, r.code) == (409, 'unique_violation'), 'UNIQUE of the new column', r); r = a.add(DEP, {'name': f'X {RUN}', 'kind': 'z'}); c(r.s == 400 and 'kind' in r.j['errors'], 'enum validated', r.j)
save('r2_after.json')
