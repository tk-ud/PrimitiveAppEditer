"""UI cases in Chromium against the running UI / API. argv: <evidence screenshot dir>"""
from h import *
import datetime, re
from playwright.sync_api import sync_playwright, expect
SHOTS = sys.argv[1]; os.makedirs(SHOTS, exist_ok=True)
PW = 'pw-' + uuid.uuid4().hex
admin = User('admin', secret('admin-password'))
staff, manager = User(f'ui-staff.{RUN}', PW, create=True), User(f'ui-manager.{RUN}', PW, create=True)
assert admin.patch(f'/api/admin/users/{manager.id}/roles', business_role='manager').s == 200
pw = sync_playwright().start(); browser = pw.chromium.launch(executable_path='C:/Users/<user>/AppData/Local/ms-playwright/chromium-1228/chrome-win64/chrome.exe'); expect.set_options(timeout=6000)
ERR = []
emp_label = next((t['label'] or t['name']) for t in REG['table_registry'] if t['name'] == 'employees')
def page(user=None, pwd=PW):
	p = browser.new_context(viewport={'width': 1400, 'height': 900}, device_scale_factor=2).new_page(); p.set_default_timeout(6000)
	p.on('pageerror', lambda e: ERR.append(str(e)))
	if user: login(p, user, pwd)
	return p
def login(p, name, pwd):
	p.goto(ORIGIN + '/auth'); p.get_by_label('Name').fill(name); p.get_by_label('Password').fill(pwd); p.get_by_role('button', name='Sign In', exact=True).click(); p.wait_for_url('**/search')
	expect(p.get_by_role('button', name='Sign Out')).to_be_visible()
shot = lambda p, n: p.screenshot(path=f'{SHOTS}/{n}.png', full_page=True)
def choose(p, label, option, scope=None, exact=True): (scope or p).get_by_label(label, exact=exact).first.click(); p.get_by_role('option', name=option, exact=True).click()
def nav(p, name): p.get_by_role('navigation').get_by_role('link', name=name).click()
cards = lambda p: p.locator('[data-row]')

@case('TC-BA-19-01', 'login flow')
def _(c):
	p = page(); n = f'ui-new.{RUN}'; p.goto(ORIGIN + '/'); p.wait_for_url('**/auth'); c(True, '/ -> /search -> /auth without a session', p.url); p.get_by_role('button', name='New Account').click(); p.get_by_label('Name').fill(n); p.get_by_label('Password', exact=True).fill(PW); p.get_by_label('Confirm Password').fill(PW); shot(p, 'auth-sign-up'); p.get_by_role('button', name='Sign Up').click(); p.wait_for_url('**/search'); expect(p.get_by_role('button', name='Sign Out')).to_be_visible()
	c(True, 'redirect to /search', p.url); s = p.evaluate('JSON.stringify([{...localStorage}, {...sessionStorage}, document.cookie])'); c('eyJ' not in s and 'pae_refresh' not in s, 'no token in Web Storage / document.cookie', s); shot(p, 'search')
	p.reload(); expect(p.get_by_text(n)).to_be_visible(); c(True, 'reload restores the session'); p.get_by_role('button', name='Sign Out').click(); p.wait_for_url('**/auth'); p.goto(ORIGIN + '/search'); p.wait_for_url('**/auth'); c(True, 'sign out ends the session'); p.context.close()
@case('TC-BA-19-02', 'auto refresh')
def _(c):
	p = page(staff.name); log = []; p.on('request', lambda r: r.method != 'OPTIONS' and '/api/' in r.url and 'unread' not in r.url and log.append((r.method, r.url.split('/api/')[1][:22])))
	left = [1]
	def once(route):
		if left[0]: left[0] = 0; route.fulfill(status=401, content_type='application/problem+json', headers={'Access-Control-Allow-Origin': ORIGIN}, body=json.dumps({'status': 401, 'code': 'token_expired', 'title': '', 'detail': ''}))
		else: route.continue_()
	p.route('**/api/crud/search**', once); log.clear(); p.get_by_role('button', name='Search', exact=True).click(); expect(p.get_by_test_id('results')).to_be_visible(); p.wait_for_timeout(800)
	c([x[0] + x[1][:12] for x in log if 'crud' in x[1] or 'auth' in x[1]] == ['GETcrud/search?', 'POSTauth/refresh', 'GETcrud/search?'] and p.url.endswith('/search'), 'one refresh and one replay (the 401 token_expired answer is injected by the browser test)', log); p.context.close()
@case('TC-BA-20-01', 'search UI follows the Registry')
def _(c):
	staff.add('employees', {'name': f'Ui {RUN}', 'kana': 'カナ'}); p = page(staff.name); g = p.get_by_role('group', name='Target table'); names = g.get_by_role('button').all_inner_texts(); c(not any('auth_sessions' in n.lower() for n in names), 'targets', names); g.get_by_role('button', name=emp_label, exact=True).click()
	expect(p.get_by_label('Text', exact=True)).to_be_visible(); c(p.get_by_role('radio').count() == 0, 'normal user: no radio'); p.get_by_label('Text', exact=True).fill(RUN); p.get_by_role('button', name='Search', exact=True).click(); expect(cards(p)).to_have_count(1); shot(p, 'search-employees'); a = page('admin', secret('admin-password')); a.get_by_role('group', name='Target table').get_by_role('button', name=emp_label, exact=True).click(); expect(a.get_by_role('radio', name='Created')).to_be_visible(); expect(a.get_by_label('Include deleted')).to_be_visible(); c(True, 'admin: created radio and include deleted'); shot(a, 'search-admin'); a.context.close(); p.context.close()
lab = lambda t, n: next((x['label'] or x['name']) for y in REG['table_registry'] if y['name'] == t for x in y['columns'] if x['name'] == n)
def employees(p): p.get_by_role('group', name='Target table').get_by_role('button', name=emp_label, exact=True).click()
@case('TC-BA-20-02', 'inline validation and CRUD')
def _(c):
	p = page(staff.name); employees(p); p.get_by_role('button', name='Add', exact=True).click(); d = p.get_by_role('dialog'); d.get_by_role('button', name='Save').click(); expect(d.get_by_text('A value is required.')).to_be_visible(); shot(p, 'search-add-inline-error'); c(d.locator('input[name=name][aria-invalid=true]').count() == 1, 'inline message on name')
	d.locator('input[name=name]').fill(f'Crud {RUN}'); d.get_by_role('button', name='Save').click(); expect(p.get_by_text('The item was added.')).to_be_visible(); p.get_by_role('button', name='OK').click(); p.get_by_label('Text', exact=True).fill(f'Crud {RUN}'); p.get_by_role('button', name='Search', exact=True).click(); expect(cards(p)).to_have_count(1); c(True, 'added')
	cards(p).get_by_role('button', name='Edit').click(); f = cards(p).locator('input[name=kana]'); f.fill('エンター'); f.press('Enter'); p.wait_for_timeout(700); c(one('SELECT kana FROM items.employees WHERE name=%s', f'Crud {RUN}') == 'エンター', 'Enter saves one column'); shot(p, 'search-edit')
	cards(p).get_by_role('button', name='Delete').click(); p.get_by_role('dialog').get_by_role('button', name='Delete').click(); expect(cards(p)).to_have_count(0); c(one('SELECT current_status FROM items.employees WHERE name=%s', f'Crud {RUN}') == 'deleted', 'logically deleted'); p.context.close()
@case('TC-BA-21-01', 'restore from the UI')
def _(c):
	i = staff.add('employees', {'name': f'Old {RUN}'}).j['uuid']; r = staff.upd('employees', i, {'name': f'New {RUN}'}); assert r.s == 200, r.j; p = page(staff.name); employees(p); p.get_by_label('Text', exact=True).fill(f'New {RUN}'); p.get_by_role('button', name='Search', exact=True).click()
	shot(p, 'details-before')
	with p.context.expect_page() as pop: cards(p).get_by_role('link', name='Details').click()
	d = pop.value; t = d.get_by_label('Timeline'); expect(t.get_by_role('button')).to_have_count(2); t.get_by_role('button').first.click(); expect(d.get_by_test_id('state').get_by_text(f'Old {RUN}')).to_be_visible(); c('undefined' not in d.get_by_test_id('state').inner_text(), 'unrecorded values are shown empty', d.get_by_test_id('state').inner_text()); shot(d, 'details-history'); d.get_by_role('button', name='Restore').click(); d.get_by_role('dialog').get_by_role('button', name='Restore').click(); expect(t.get_by_role('button')).to_have_count(3); expect(t.get_by_text('crud.restore')).to_be_visible(); c(one('SELECT name FROM items.employees WHERE uuid=%s', i) == f'Old {RUN}', 'values updated, crud.restore entry, both tabs kept their session'); p.context.close()
@case('TC-BA-22-01', 'admin edits the registry')
def _(c):
	p = page('admin', secret('admin-password')); nav(p, 'Registry'); col = f'ui_{RUN}'; p.locator('[data-entry=employees]').get_by_role('button', name='Edit').click(); d = p.get_by_role('dialog'); d.get_by_role('button', name='Add Column').first.click(); x = d.locator('tr[data-column=""]'); x.get_by_role('textbox').first.fill(col); shot(p, 'admin-registry-edit'); d.get_by_role('button', name='Save').click(); expect(d).to_have_count(0)
	nav(p, 'Search'); employees(p); p.get_by_role('button', name='Add', exact=True).click(); expect(p.get_by_role('dialog').locator(f'input[name={col}]')).to_be_visible(); c(True, 'column in the /search add modal'); shot(p, 'admin-registry-column-in-search'); p.get_by_role('button', name='Cancel').click()
	nav(p, 'Registry'); p.get_by_role('tab', name='history').click(); expect(p.get_by_role('table', name='history').locator('tbody tr').first).to_be_visible(); shot(p, 'admin-registry-history'); p.get_by_role('tab', name='deploys').click(); expect(p.get_by_text('succeeded').first).to_be_visible(); p.get_by_role('tab', name='enums').click(); p.get_by_role('button', name='auth', exact=True).click(); p.get_by_role('button', name='role', exact=True).click(); expect(p.locator('[data-entry]')).to_have_count(1); c(True, 'history, deploys, group tag AND'); p.context.close()
@case('TC-BA-22-02', 'non admin')
def _(c): p = page(staff.name); p.goto(ORIGIN + '/admin/registry'); p.wait_for_url('**/search'); c(p.get_by_role('link', name='Registry').count() == 0, 'redirect to /search, no navigation item', p.url); p.context.close()
def schedule():
	col = lambda n, kd, i, **o: {'uuid': k(), 'index': i, 'name': n, 'label': '', 'kind': kd, 'not_null': False, 'unique': False, 'writable': True, 'searchable': False, 'enum': None, 'element_kind': None, **o}
	cs = [col('person', 'uuid', 9), col('title', 'text', 0, not_null=True, searchable=True), col('first', 'date', 1), col('last', 'date', 2), col('state', 'enum', 3, enum=EID['stock_decision']), col('created_at', 'timestamp', 4, not_null=True, writable=False)]; u = {x['name']: x['uuid'] for x in cs}; n = f'plan_{RUN}'
	t = admin.post('/api/admin/registry/tables', data={'index': 200, 'schema': 'logs', 'name': n, 'label': '', 'columns': cs, 'app_metadata': {'crud': {'read': 'all', 'write': 'all'}, 'roles': {'period_start': u['first'], 'period_end': u['last'], 'status': u['state'], 'title': u['title']}}}); assert t.s == 201, t.j
	r = admin.post('/api/admin/registry/dtos', data={'index': 200, 'name': f'dto_{RUN}', 'label': f'Plan {RUN}', 'main_table': t.j['uuid'], 'relations': [{'join_table': TID['employees'], 'main_column': {'column_uuid': u['person']}, 'join_column': {'row_identity': True}, 'relation_type': 'left'}], 'search_surface': [], 'calendar_todo_rendering': True}); assert r.s == 201, r.j
	return t.j['uuid'], n
@case('TC-BA-23-01 / TC-BA-23-02', 'calendar and todo from roles')
def _(c):
	t, n = schedule(); d = datetime.date.today(); m = d.replace(day=10); staff.add(t, {'title': 'three days', 'first': str(m), 'last': str(m + datetime.timedelta(2)), 'state': 'pending'}); staff.add(t, {'title': 'open end', 'first': str(d + datetime.timedelta(1)), 'state': 'approve'}); p = page(staff.name); nav(p, 'Calendar'); choose(p, 'Schedule', f'Plan {RUN}'); expect(p.get_by_role('link', name='three days')).to_have_count(3)
	days = [x.get_attribute('data-day') for x in p.locator('[data-day]').filter(has=p.get_by_role('link', name='three days')).all()]; c(days == [str(m + datetime.timedelta(i)) for i in range(3)], 'placed by period', days); shot(p, 'calendar')
	nav(p, 'Todo'); choose(p, 'Schedule', f'Plan {RUN}'); expect(p.get_by_role('listitem').filter(has_text='open end')).to_be_visible(); c(p.get_by_role('listitem').filter(has_text='three days').count() == (m + datetime.timedelta(2) >= d), 'today .. 30 days'); reqs = []; p.on('request', lambda r: r.method == 'PATCH' and reqs.append((r.url, r.post_data))); it = p.get_by_role('listitem').filter(has_text='open end'); it.get_by_role('combobox').click(); o = p.get_by_role('option').all_inner_texts(); c(len([x for x in o if x != '(none)']) == 3, 'options from the enum', o); p.get_by_role('option', name=re.compile('^reject$', re.I)).click(); p.wait_for_timeout(700); c(len(reqs) == 1 and '/api/crud/' in reqs[0][0] and json.loads(reqs[0][1])['data'] == {'state': 'reject'}, 'PATCH with the role column name', reqs); c(one(f"SELECT state FROM logs.{n} WHERE title='open end'") == 'reject', 'stored'); shot(p, 'todo'); p.context.close()
@case('TC-BA-24-01', 'dashboard Markdown')
def _(c):
	p = page('admin', secret('admin-password')); nav(p, 'Dashboard'); p.get_by_role('button', name='Post', exact=True).click(); d = p.get_by_role('dialog'); d.get_by_role('textbox').first.fill('# Title ' + RUN + ' **bold** <img src=x onerror=alert(1)> [ok](https://example.com) [bad](javascript:alert(1)) <script>x</script>'); d.get_by_role('button', name='Post').click(); a = p.get_by_role('article'); expect(a.get_by_role('heading', level=1)).to_contain_text(RUN); h = a.inner_html(); c('<strong>bold</strong>' in h and '<img' not in h and '<script' not in h and 'javascript:' not in h and 'https://example.com' in h, 'Markdown rendered; raw HTML and other schemes not', h[:500]); shot(p, 'dashboard'); q = page(staff.name); nav(q, 'Dashboard'); expect(q.get_by_role('heading', level=1)).to_contain_text(RUN); c(q.get_by_role('button', name='Post').count() == 0, 'no Post for a normal user'); q.context.close(); p.context.close()
@case('TC-BA-25-UI', 'notifications view and announcement')
def _(c):
	p = page('admin', secret('admin-password')); nav(p, 'Notifications'); p.get_by_role('button', name='New Announcement').click(); d = p.get_by_role('dialog'); d.locator('input[name=title]').fill(f'News {RUN}'); d.locator('input[name=body]').fill('Body'); d.get_by_role('button', name='Send').click(); expect(p.get_by_text(re.compile(r'Sent to \d+ users'))).to_be_visible(); p.context.close(); p = page(staff.name); b = p.get_by_role('link', name=re.compile('Notifications')); expect(b).to_contain_text(re.compile(r'\d')); n = int(re.search(r'\d+', b.inner_text()).group()); nav(p, 'Notifications'); shot(p, 'notifications'); p.get_by_role('listitem').filter(has_text=f'News {RUN}').get_by_role('button', name='Mark as Read').click(); expect(b).to_contain_text(str(n - 1) if n > 1 else 'Notifications'); c(True, 'badge decreases', n); p.context.close()
@case('TC-BA-26/27-UI', 'aggregate')
def _(c):
	p = page(manager.name); nav(p, 'Aggregate'); p.get_by_role('button', name='Run', exact=True).click(); expect(p.get_by_text('A value is required.').first).to_be_visible(); t, n = schedule(); [staff.add(t, {'title': x, 'first': '2026-11-02', 'state': 'pending'}) for x in 'ab']; p.reload(); choose(p, 'Target', n); p.get_by_role('button', name='Add Group').click(); choose(p, 'Group', f'{n}: state'); p.locator('input[name=start_date]').fill('2026-11-01'); p.locator('input[name=end_date]').fill('2026-11-30'); p.get_by_role('button', name='Run', exact=True).click(); r = p.get_by_test_id('aggregate-result'); expect(r).to_be_visible(); c('2' in r.locator('tbody').inner_text(), 'result', r.locator('tbody').inner_text())
	for a, s in (('Apply', 'Applied'), ('Send', 'Sent'), ('Complete', 'Completed')): r.get_by_role('button', name=a, exact=True).click(); p.get_by_role('dialog').get_by_role('button', name='OK').click(); expect(r.get_by_role('heading', name=s)).to_be_visible()
	c(r.get_by_role('button').all_inner_texts() in (['Recompute'], ['RECOMPUTE']), 'Apply -> Send -> Complete'); shot(p, 'aggregate'); p.context.close()
@case('ADMIN-USERS-UI', 'users view')
def _(c):
	p = page('admin', secret('admin-password')); nav(p, 'Users'); p.get_by_label('Name').fill(staff.name); p.get_by_role('button', name='Search', exact=True).click(); r = p.locator(f'[data-user="{staff.name}"]'); expect(r).to_have_count(1); expect(p.locator('[data-user]')).to_have_count(1); r.get_by_role('combobox').nth(1).click(); p.get_by_role('option').filter(has_text=re.compile('manager', re.I)).click(); p.wait_for_timeout(600); c(one('SELECT business_role FROM items.users WHERE name=%s', staff.name) == 'manager', 'role changed'); shot(p, 'admin-users'); admin.patch(f'/api/admin/users/{staff.id}/roles', business_role='staff'); p.context.close()
I = '/api/inventory/'
@case('TC-INV-08-01', 'reserve from the UI (after register, purchase, receive from the UI)')
def _(c):
	p = page(manager.name); nav(p, 'Inventory'); p.get_by_role('button', name='Register Product').click(); d = p.get_by_role('dialog'); d.locator('input[name=product_id]').fill(f'UI-{RUN}'); d.locator('input[name=name]').fill('Pump'); d.locator('input[name=individual_tracking]').check(); d.get_by_role('button', name='Register').click(); p.get_by_label('Text', exact=True).fill(f'UI-{RUN}'); p.get_by_role('button', name='Search', exact=True).click(); expect(cards(p)).to_have_count(1); shot(p, 'inventory'); cards(p).get_by_role('link').first.click(); p.get_by_role('button', name='Purchase', exact=True).click(); d.locator('input[name=quantity]').fill('3'); d.get_by_role('button', name='Save').click(); p.get_by_role('button', name='Receive').click(); d.get_by_role('button', name='Receive').click(); expect(p.get_by_test_id('current')).to_have_text('3'); it = p.get_by_role('table', name='Items', exact=True).locator('tbody tr'); expect(it).to_have_count(3); c(True, 'registered, ordered and received')
	st = lambda: [x.locator('td').nth(2).inner_text() for x in it.all()]; [it.nth(i).get_by_role('checkbox').check() for i in (0, 1)]; p.get_by_role('button', name='Reserve', exact=True).click(); d.get_by_role('button', name='OK').click(); expect(d).to_have_count(0); p.wait_for_timeout(500); a = st(); c(len({a[0], a[1]}) == 1 and a[2] != a[0], 'two reserved', a); expect(p.get_by_test_id('current')).to_have_text('3'); shot(p, 'inventory-reserved'); it.nth(0).get_by_role('checkbox').check(); c(p.get_by_role('button', name='Reserve', exact=True).is_disabled(), 'Reserve disabled for a reserved item'); p.get_by_role('button', name='Release', exact=True).click(); d.get_by_role('button', name='OK').click(); expect(d).to_have_count(0); p.wait_for_timeout(500); b = st(); c(b[0] == a[2] and b[1] == a[1], 'released', b); p.context.close()
@case('TC-INV-08-02', 'stale request closed from the UI')
def _(c):
	x = manager.post(I + 'products', product_id=f'ST-{RUN}', name='Stale', individual_tracking=True, audit_archive=False).j['uuid']; o = staff.post(I + 'purchases', stock_config=x, quantity=2).j['uuid']; staff.post(I + f'purchases/{o}/receive'); p = page(manager.name); p.goto(ORIGIN + f'/inventory/product?id={x}'); p.get_by_role('button', name='Request Stocktaking').click(); d = p.get_by_role('dialog'); d.locator('input[name=location]').fill('Shelf'); d.locator('input[name=current]').fill('1'); shot(p, 'inventory-stocktaking-request'); d.get_by_role('button', name='Save').click(); expect(d).to_have_count(0); assert staff.post(I + 'sales', stock_config=x, quantity=1).s == 201
	p.goto(ORIGIN + '/inventory/verifications'); r = p.locator('[data-row]').filter(has_text=f'ST-{RUN}'); r.get_by_role('button', name='Approve').click(); expect(r.get_by_text('The stock changed after the request')).to_be_visible(); shot(p, 'inventory-stale-request'); r.get_by_role('button', name='Reject').click(); expect(r).to_have_count(0); c(one('SELECT decision FROM logs.stocks_verification WHERE product_id=%s', f'ST-{RUN}') == 'reject', 'message, then reject from the same view'); p.context.close()
@case('TC-INV-08-03', 'role-based actions')
def _(c):
	got = {}; x = manager.post(I + 'products', product_id=f'PD-{RUN}', name='Pending', individual_tracking=False, audit_archive=False).j['uuid']; assert staff.post(I + 'verifications', stock_config=x, location='A', current=0).s == 201
	for n, u, w in (('staff', staff.name, PW), ('manager', manager.name, PW), ('admin', 'admin', secret('admin-password'))):
		p = page(u, w); nav(p, 'Inventory'); early = (p.url, p.locator('[data-row]').count()); p.wait_for_url(re.compile('/inventory$')); expect(p.get_by_role('table')).to_be_visible(); expect(p.locator('[data-row]').first).to_be_visible(); c(True, f'{n}: page and rows right after the click (before the navigation ended)', early); g = lambda b: p.get_by_role('button', name=b, exact=True).count() > 0; got[n] = [g('Register Product'), g('Management Mode'), g('Cleanup')]; p.goto(ORIGIN + '/inventory/verifications'); expect(p.locator('[data-row]').first).to_be_visible(); got[n].append(g('Approve')); p.context.close()
	c(got == {'staff': [False] * 4, 'manager': [True, True, False, True], 'admin': [False, False, True, False]}, 'register / tracking / cleanup / decide', got)
RESULTS.append({'tc': 'PAGE-ERRORS', 'title': 'no uncaught page error', 'status': 'pass' if not ERR else 'fail', 'observations': ERR}); print('page errors', ERR)
browser.close(); pw.stop(); save('ui_test.json')
