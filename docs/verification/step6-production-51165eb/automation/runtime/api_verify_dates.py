# Supplementary (E): date / hybrid search on logs.aggregated (the only table with start_date / end_date).
import json, uuid
exec(open('E:/User/AppEditer/pae-step6-r2/automation/runtime/api_verify.py', encoding='utf-8').read().split('admin_id =')[0]); OUT = 'E:/User/AppEditer/pae-step6-r2/evidence/logs/runtime-api-dates-results.json'
c = CRED['admin']
token = call('POST', '/api/auth/sign-in', {'id': c['id'], 'pass': c['password']})[1]['token']
tables = {f"{t['schema']}.{t['name']}": t for t in call('GET', '/api/registry/tables', token=token)[1]['data']}
agg = tables['logs.aggregated']
print('columns', [(x['name'], x['kind'], x['searchable']) for x in agg['columns']])
s, b = call('POST', '/api/crud', {'table_id': agg['uuid'], 'idempotency_key': str(uuid.uuid4()), 'data': {'kind': 'monthly-sales', 'start_date': '2026-11-01', 'end_date': '2026-11-30'}}, token)
row = b and b.get('table_uuid')
check('R-43', 'insert a logs.aggregated row with a period', 200, s, b)
q = lambda extra: [r['uuid'] for r in call('GET', f"/api/crud/search?table_id={agg['uuid']}&{extra}", token=token)[1].get('data', [])]
check('R-44', 'date only search: overlapping period finds it', [row], q('start_date=2026-11-15&end_date=2026-12-15'))
check('R-45', 'date only search: non overlapping period excludes it', [], q('start_date=2026-12-01&end_date=2026-12-31'))
check('R-46', 'hybrid search: period + text', ([row], []), (q('start_date=2026-11-01&end_date=2026-11-30&text=monthly'), q('start_date=2026-11-01&end_date=2026-11-30&text=weekly')))
json.dump(results, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('passed', sum(r['result'] == 'passed' for r in results), 'of', len(results))
