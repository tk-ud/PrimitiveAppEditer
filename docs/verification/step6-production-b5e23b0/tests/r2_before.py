from h import *
a = User('admin', secret('admin-password')); c = lambda n, kd='text', i=0, **o: {'index': i, 'name': n, 'label': '', 'kind': kd, 'not_null': False, 'unique': False, 'writable': True, 'searchable': False, 'enum': None, 'element_kind': None, **o}
r = a.post('/api/admin/registry/tables', data={'index': 200, 'schema': 'items', 'name': 'runtime_notes', 'label': 'Runtime Notes', 'columns': [c('title', searchable=True, not_null=True), c('count', 'int', 1)], 'app_metadata': {'crud': {'read': 'all', 'write': 'all'}}}); print(r, r.j)
t = r.j['uuid']; ids = [a.add(t, {'title': f'note {i}', 'count': i}).j['uuid'] for i in range(3)]
e = a.add('employees', {'name': 'History Employee', 'kana': 'v0'}).j['uuid']; m = [a.upd('employees', e, {'name': f'History {i}', 'kana': f'v{i}'}).j['mutation_uuid'] for i in (1, 2)]; print(a.add('employees', {'name': 'No Kana'}))
json.dump({'runtime_table': t, 'rows': ids, 'employee': e, 'mutations': m, 'history': a.get(f'/api/crud/{e}/history', table_id=TID['employees']).j}, open(f'{ROOT}/evidence/logs/r2-before-state.json', 'w'), indent=1)
