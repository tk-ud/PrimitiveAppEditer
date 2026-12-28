from h import *
PW = 'pw-' + uuid.uuid4().hex
admin = User('admin', secret('admin-password'))
staff, manager, manager2 = parallel([lambda n=n: User(f'inv-{n}.{RUN}', PW, create=True) for n in ('staff', 'manager', 'manager2')])
for m in (manager, manager2): assert admin.patch(f'/api/admin/users/{m.id}/roles', business_role='manager').s == 200
I = '/api/inventory/'
seq = iter(range(1000))
def product(tracked=True, audit=False):
	r = manager.post(I + 'products', product_id=f'P{next(seq):03}-{RUN}', name='n', individual_tracking=tracked, audit_archive=audit); assert r.s == 201, r.j
	return r.j['uuid']
def stock(p, n):
	o = staff.post(I + 'purchases', stock_config=p, quantity=n); assert o.s == 201, o.j
	r = staff.post(I + f"purchases/{o.j['uuid']}/receive"); assert r.s == 200, r.j
	return o.j['uuid']
cur = lambda p: one('SELECT current FROM items.stock_config WHERE uuid=%s', p)
items = lambda p, *st: [str(x['uuid']) for x in sql('SELECT uuid FROM logs.trade_unique_item WHERE stock_config=%s' + (' AND status = ANY(%s)' if st else '') + ' ORDER BY buying_date, uuid', *([p, list(st)] if st else [p]))]
stat = lambda *u: [one('SELECT status FROM logs.trade_unique_item WHERE uuid=%s', x) for x in u]
snap = lambda p: (sql('SELECT * FROM items.stock_config WHERE uuid=%s', p), sql('SELECT * FROM logs.trade_unique_item WHERE stock_config=%s ORDER BY uuid', p), [one(f'SELECT count(*) FROM logs.{t} WHERE product_id=(SELECT product_id FROM items.stock_config WHERE uuid=%s)', p) for t in ('sales', 'maintenance', 'purchase', 'stocks_verification')])
sell = lambda p, n, **o: staff.post(I + 'sales', stock_config=p, quantity=n, **o)
ask = lambda p, n, u=None, **o: (u or staff).post(I + 'verifications', stock_config=p, location='A', current=n, **o)
decide = lambda u, v, d: u.post(I + f'verifications/{v}/decision', decision=d)
ver = lambda v: sql('SELECT * FROM logs.stocks_verification WHERE uuid=%s', v)[0]
S = lambda xs: sorted(map(str, xs or []))

@case('TC-INV-01-02', 'generic CRUD forbidden')
def _(c):
	ts = ['stock_config', 'purchase', 'sales', 'maintenance', 'stocks_verification', 'trade_unique_item', 'stock_databank', 'trade_unique_item_archive']; p = product()
	c(all((r.s, r.code) == (403, 'forbidden') for t in ts for r in (admin.add(t, {}), admin.upd(t, p, {}), admin.rm(t, p))), 'POST / PATCH / DELETE of 8 tables 403')
@case('TC-INV-02-01', 'mode change')
def _(c):
	p = product(); f = lambda v: manager.post(I + f'products/{p}/tracking', individual_tracking=v); o = staff.post(I + 'purchases', stock_config=p, quantity=1).j['uuid']; a = f(False); staff.post(I + f'purchases/{o}/receive'); b = f(False); sell(p, 1); d = f(False)
	c([(x.s, x.code) for x in (a, b)] == [(409, 'management_mode_locked')] * 2 and d.s == 200, 'open item 409, stock 409, empty 200', (a, b, d))
@case('TC-INV-02-02', 'duplicate product_id')
def _(c):
	p = product(); n = one('SELECT product_id FROM items.stock_config WHERE uuid=%s', p); r = manager.post(I + 'products', product_id=n, name='x', individual_tracking=True, audit_archive=False); c((r.s, r.code) == (409, 'unique_violation'), '409', r)
	r = staff.post(I + 'products', product_id='x', name='x', individual_tracking=True, audit_archive=False); c(r.s == 403, 'staff 403', r)
@case('TC-INV-03-01', 'tracked order and receipt')
def _(c):
	p = product(); o = staff.post(I + 'purchases', stock_config=p, quantity=3).j['uuid']; i = items(p); c(stat(*i) == ['await stock'] * 3 and cur(p) == 0, '3 await stock, current 0'); r = staff.post(I + f'purchases/{o}/receive')
	c(r.s == 200 and stat(*i) == ['buyed'] * 3 and cur(p) == 3 and one('SELECT count(*) FROM logs.trade_unique_item WHERE stock_config=%s AND buying_date IS NOT NULL AND purchase=%s', p, o) == 3, 'buyed with buying_date, current 3', cur(p)); c(S(one('SELECT items FROM logs.purchase WHERE uuid=%s', o)) == S(i), 'purchase.items set')
@case('TC-INV-03-02', 'quantity managed')
def _(c): p = product(False); stock(p, 2.5); r = sell(p, .5); c(r.s == 201 and items(p) == [] and cur(p) == 2, 'no items, 2.5 then 2.0', cur(p)); r = sell(p, 1, items=[k()]); c((r.s, r.code) == (400, 'validation_failed'), 'items 400', r)
@case('TC-INV-03-03', 'receive twice')
def _(c): p = product(); o = stock(p, 1); r = staff.post(I + f'purchases/{o}/receive'); c((r.s, r.code) == (409, 'invalid_state_transition') and cur(p) == 1, '409', r)
@case('TC-INV-04-01', 'FIFO and explicit')
def _(c):
	p = product(); stock(p, 2); stock(p, 2); i = items(p, 'buyed'); r = sell(p, 2, items=[i[3]]); c(r.s == 201 and stat(*i) == ['sold', 'buyed', 'buyed', 'sold'] and cur(p) == 2, 'explicit + oldest', stat(*i))
	l = sql('SELECT * FROM logs.sales WHERE uuid=%s', r.j['uuid'])[0]; c(S(l['items']) == S([i[0], i[3]]) and one('SELECT count(*) FROM logs.trade_unique_item WHERE sales=%s AND sold_date IS NOT NULL', r.j['uuid']) == 2, 'sales log and items linked'); r = sell(p, 1, items=[i[0]]); c((r.s, r.code) == (409, 'invalid_state_transition'), 'sold item 409', r)
@case('TC-INV-04-02', 'shortage')
def _(c):
	p, q = product(), product(False); stock(p, 2); stock(q, 1.5); staff.post(I + 'purchases', stock_config=p, quantity=5); b = snap(p), snap(q); r = sell(p, 3), sell(q, 2); c([(x.s, x.code) for x in r] == [(409, 'insufficient_stock')] * 2 and (snap(p), snap(q)) == b, '409, nothing changed', r)
@case('TC-INV-04-03', 'maintenance')
def _(c): p = product(); stock(p, 1); u = k(); r = staff.post(I + 'maintenance', stock_config=p, quantity=1, bringout_user=u, note='x'); x = sql('SELECT * FROM logs.trade_unique_item WHERE stock_config=%s', p)[0]; c(r.s == 201 and x['status'] == 'used' and x['used_date'] and str(x['bringout_user']) == u and cur(p) == 0, 'used with used_date and bringout_user', x['status'])
@case('TC-INV-05-01', 'decrease approve')
def _(c):
	p = product(); stock(p, 3); i = items(p); v = ask(p, 1, requested_lost_items=[i[2]]); c(v.s == 201 and cur(p) == 3, 'pending leaves the stock'); r = decide(manager, v.j['uuid'], 'approve'); x = ver(v.j['uuid'])
	c(r.s == 200 and stat(*i) == ['lost', 'buyed', 'lost'] and cur(p) == 1 and S(x['lost_items']) == S([i[0], i[2]]) and x['diff'] == -2 and x['decision'] == 'approve', 'requested + FIFO lost, current 1', (stat(*i), x['diff']))
	t = one('SELECT count(DISTINCT xmin::text) FROM (SELECT xmin FROM items.stock_config WHERE uuid=%s UNION ALL SELECT xmin FROM logs.stocks_verification WHERE uuid=%s UNION ALL SELECT xmin FROM logs.trade_unique_item WHERE uuid = ANY(%s::uuid[])) x', p, v.j['uuid'], [i[0], i[2]]); c(t == 1, 'all rows written by one transaction', t)
	v = ask(p, 3); r = decide(manager, v.j['uuid'], 'approve'); x = ver(v.j['uuid']); c(r.s == 200 and cur(p) == 3 and len(x['added_items']) == 2 and stat(*map(str, x['added_items'])) == ['buyed'] * 2, 'increase issues items', x['added_items'])
@case('TC-INV-05-02', 'reject / pending')
def _(c):
	p = product(); stock(p, 2); b = snap(p)[:2]; v = ask(p, 1).j['uuid']; r2 = ask(p, 1); c((r2.s, r2.code) == (409, 'invalid_state_transition'), 'second pending 409', r2); r = decide(manager, v, 'reject'); c(r.s == 200 and snap(p)[:2] == b and ver(v)['decision'] == 'reject', 'no stock change'); r = decide(manager, v, 'approve'); c((r.s, r.code) == (409, 'invalid_state_transition'), 'decided 409', r)
@case('TC-INV-05-03', 'await stock loss')
def _(c):
	p = product(); stock(p, 1); staff.post(I + 'purchases', stock_config=p, quantity=2); a = items(p, 'await stock'); v = ask(p, 1, await_lost_items=[a[0]]).j['uuid']; r = decide(staff, v, 'approve'); c((r.s, r.code) == (403, 'forbidden'), 'staff 403', r)
	decide(manager, v, 'reject'); c(stat(*a) == ['await stock'] * 2, 'reject: unchanged'); v = ask(p, 1, await_lost_items=[a[0]]).j['uuid']; decide(manager, v, 'approve'); c(stat(*a) == ['lost', 'await stock'] and cur(p) == 1 and S(ver(v)['lost_items']) == [a[0]], 'approve: lost, current unchanged', stat(*a))
@case('TC-INV-05-04', 'book changed')
def _(c):
	p = product(); stock(p, 3); v = ask(p, 2).j['uuid']; sell(p, 1); b = snap(p); r = decide(manager, v, 'approve'); c((r.s, r.code) == (409, 'stock_changed_since_request') and snap(p) == b and ver(v)['decision'] == 'pending', '409, nothing changed', r); r = decide(manager, v, 'reject'); n = ask(p, 2); c((r.s, n.s) == (200, 201), 'reject 200, new request 201', (r, n))
@case('TC-INV-05-05', 'request selection validation')
def _(c):
	p, q = product(), product(); stock(p, 3); stock(q, 1); sell(p, 1); i = items(p, 'buyed'); staff.post(I + 'purchases', stock_config=p, quantity=1); a = items(p, 'await stock'); sold = items(p, 'sold'); b = snap(p)
	rs = [ask(p, 1, requested_lost_items=items(q)), ask(p, 0, requested_lost_items=[i[0]] * 2), ask(p, 1, requested_lost_items=[i[0]], await_lost_items=[i[0]]), ask(p, 1, requested_lost_items=[k()]), ask(p, 1, requested_lost_items=sold), ask(p, 1, requested_lost_items=i), ask(p, 1, await_lost_items=[i[0]]), ask(p, 1.5)]
	c([x.s for x in rs] == [400, 400, 400, 400, 409, 400, 409, 400] and snap(p) == b, 'codes of the contract, nothing created', rs)
@case('TC-INV-05-06', 'self-approval')
def _(c):
	p = product(); stock(p, 2); v = ask(p, 1, manager).j['uuid']; r = decide(admin, v, 'approve'); c((r.s, r.code) == (403, 'forbidden'), 'admin (staff) 403', r); r = decide(manager, v, 'approve'); x = ver(v); c(r.s == 200 and x['request_user'] == x['verdicter'] and str(x['verdicter']) == manager.id, 'recorded', r); v = ask(p, 0, manager2).j['uuid']; c(decide(manager2, v, 'reject').s == 200, 'own reject')
@case('TC-INV-05-07', 'stored selection no longer usable')
def _(c):
	p = product(); stock(p, 2); i = items(p); v = ask(p, 1, requested_lost_items=[i[0]]).j['uuid']; sell(p, 1, items=[i[0]]); stock(p, 1); b = snap(p); r = decide(manager, v, 'approve'); c((r.s, r.code) == (409, 'invalid_state_transition') and snap(p) == b, '409, nothing changed', r)
@case('TC-INV-05-08', 'notifications')
def _(c):
	p = product(); stock(p, 1); v = ask(p, 0).j['uuid']; n = sql("SELECT * FROM logs.notifications WHERE source_uuid=%s", v); m = S(x['uuid'] for x in sql("SELECT uuid FROM items.users WHERE business_role='manager' AND current_status='active'")); c({x['kind'] for x in n} == {'approval_request'} and S(x['recipient'] for x in n) == m, 'approval_request to every active manager', len(n))
	decide(manager, v, 'reject'); n = sql("SELECT * FROM logs.notifications WHERE source_uuid=%s AND kind='approval_result'", v); c([str(x['recipient']) for x in n] == [staff.id], 'approval_result to the requester', len(n))
rsv = lambda p, i, key=None: staff.post(I + 'reservations', key, stock_config=p, items=i)
rel = lambda p, i: staff.post(I + 'reservations/release', stock_config=p, items=i)
@case('TC-INV-07-01', 'reserve and release')
def _(c):
	p = product(); stock(p, 3); i = items(p); a = rsv(p, i[:2]); b = rel(p, i[:1]); c((a.s, b.s) == (200, 200) and stat(*i) == ['buyed', 'reserved', 'buyed'] and cur(p) == 3 and S(a.j['items']) == S(i[:2]), 'statuses, current unchanged', stat(*i))
	m = [x['operation'] for x in sql('SELECT operation FROM logs.mutations WHERE target_uuid=%s AND target_table_id=%s ORDER BY created_at', p, TID['trade_unique_item'])]; c(m == ['inventory.reserve', 'inventory.release'], 'mutations', m)
@case('TC-INV-07-02', 'invalid transition')
def _(c): p = product(); stock(p, 2); i = items(p); rsv(p, i[:1]); b = snap(p); r = rsv(p, i), rel(p, i); c([(x.s, x.code) for x in r] == [(409, 'invalid_state_transition')] * 2 and snap(p) == b, '409, no item changed', r)
@case('TC-INV-07-03', 'quantity managed product')
def _(c): p = product(False); stock(p, 2); r = rsv(p, [k()]); c((r.s, r.code) == (400, 'validation_failed'), '400', r)
@case('TC-INV-07-04', 'item validation')
def _(c): p, q = product(), product(); stock(p, 1); stock(q, 1); i = items(p); r = [rsv(p, x) for x in ([k()], i * 2, items(q), [])]; c(all((x.s, x.code) == (400, 'validation_failed') and 'items' in x.j['errors'] for x in r), '400 errors.items', r)
@case('TC-INV-07-05', 'concurrent reserve')
def _(c): p = product(); stock(p, 1); i = items(p); r = parallel([lambda: rsv(p, i)] * 2); c(sorted((x.s, x.code or '') for x in r) == [(200, ''), (409, 'invalid_state_transition')], 'one 200, one 409', r)
@case('TC-INV-07-06', 'reserved items stay usable')
def _(c): p = product(); stock(p, 3); i = items(p); rsv(p, i); sell(p, 1); v = ask(p, 1).j['uuid']; r = decide(manager, v, 'approve'); c(r.s == 200 and stat(*i) == ['sold', 'lost', 'reserved'] and cur(p) == 1, 'FIFO over reserved items', stat(*i))
@case('OBS-INV-LOCK', 'parallel sales of one product')
def _(c): p = product(); stock(p, 3); r = parallel([lambda: sell(p, 1)] * 6); c(sorted(x.s for x in r) == [201] * 3 + [409] * 3 and cur(p) == 0, '3 sold, 3 insufficient', r)
# The end dates are moved back directly in the test database: 365 days cannot pass during a test
@case('TC-INV-06-01', 'cleanup')
def _(c):
	p, q = product(audit=True), product(); stock(p, 4); stock(q, 2); i, j = items(p), items(q); sell(p, 2, items=i[:2]); staff.post(I + 'maintenance', stock_config=p, quantity=1, items=[i[2]]); sell(q, 1, items=[j[0]])
	sql("UPDATE logs.trade_unique_item SET sold_date = now() - interval '400 days' WHERE uuid = ANY(%s::uuid[])", [i[0], j[0]]); sql("UPDATE logs.trade_unique_item SET used_date = now() - interval '400 days' WHERE uuid=%s", i[2]); logs = snap(p)[2], snap(q)[2]
	r = admin.post(I + 'cleanup'); d = sql('SELECT * FROM logs.stock_databank WHERE uuid = ANY(%s::uuid[]) AND stock_config = ANY(%s::uuid[]) ORDER BY product_id', r.j.get('databank', []), [p, q]); c(r.s == 200 and S(items(p)) == S([i[1], i[3]]) and items(q) == [j[1]], 'only the older removed', r.j)
	c([(x['sold_count'], x['used_count'], x['lost_count'], x['archived_count'], x['removed_count'], x['book_current'], x['current_items']) for x in d] == [(1, 1, 0, 2, 2, 1, 1), (1, 0, 0, 0, 1, 1, 1)] and all(x['term_start'].day == 1 and x['term_start'].month == x['term_end'].month for x in d), 'databank per month', d)
	c(one('SELECT count(*) FROM logs.trade_unique_item_archive WHERE item::text LIKE %s', '%' + p + '%') == 2 and one('SELECT count(*) FROM logs.trade_unique_item_archive WHERE item::text LIKE %s', '%' + q + '%') == 0 and (snap(p)[2], snap(q)[2]) == logs, 'archive only for audit_archive, logs unchanged')
@case('TC-INV-06-02', 'integrity failure (the mismatch is made directly in the test database)')
def _(c):
	p = product(); stock(p, 2); i = items(p); sell(p, 1, items=[i[0]]); sql("UPDATE logs.trade_unique_item SET sold_date = now() - interval '400 days' WHERE uuid=%s", i[0]); sql('UPDATE items.stock_config SET current = 7 WHERE uuid=%s', p); b = snap(p)
	try: r = admin.post(I + 'cleanup'); c((r.s, r.code) == (409, 'integrity_check_failed') and snap(p) == b, '409, nothing changed', r.j)
	finally: sql('UPDATE items.stock_config SET current = 1 WHERE uuid=%s', p)
save('inv_test.json')
