"""Derives the authoring input from the requirement specification tables (業務管理アプリ.md §3 / §4, -在庫管理.md §1 / §2):
  registry/business-app.registry.json            Registry JSON Import file (App Editer.md §6 Registry JSON Import)
  config/application.registry-metadata.json      Application Metadata (業務管理アプリ.md §2.3)
  functions/BusinessApp/RegistryIds.cs, functions/ui/application/registryIds.ts   UUID references (tables / columns are never identified by name, §1)
Nothing here touches a Project; the files are authored in the Editor.
"""
import json, os, uuid, sys

OUT = sys.argv[1]
NS = uuid.UUID('6f1d1d52-5a0e-4f0e-9a53-3b1ff196b296')
uid = lambda *p: str(uuid.uuid5(NS, '/'.join(p)))
title = lambda n: ' '.join(w.capitalize() for w in n.split('_'))

ENUMS = [
	('action', ['sign_in', 'sign_up', 'refresh', 'sign_out', 'insert', 'update', 'delete'], ['log']),
	('mutation_status', ['success', 'failure'], ['log']),
	('auth_status', ['success', 'failure'], ['log', 'auth']),
	('items_status', ['active', 'deleted'], ['item']),
	('auth_role', ['admin', 'normal'], ['auth', 'role']),
	('business_role', ['manager', 'staff'], ['business', 'role']),
	('notification_kind', ['announcement', 'approval_request', 'approval_result'], ['notify']),
	('stock_decision', ['pending', 'approve', 'reject'], ['inventory']),
	('trade_item_status', ['await stock', 'buyed', 'reserved', 'sold', 'used', 'lost'], ['inventory']),
]

# column = name kind[:enum|element] flags exposure   flags: n not_null, u unique, w writable, s searchable
T = {}
def table(schema, name, read, write, cols, roles=None):
	T[name] = dict(schema=schema, read=read, write=write, roles=roles, cols=[c.split() for c in cols.strip().splitlines()])

table('items', 'users', 'admin', 'none', '''
name text nus all
auth_role enum:auth_role n admin
business_role enum:business_role n all
pass_hash text n hidden
current_status enum:items_status n all
created_at timestamp n admin''')
table('items', 'employees', 'all', 'all', '''
user uuid uw all
name text nws all
kana text ws all
others json w all
current_status enum:items_status n all
created_at timestamp n admin''')
table('items', 'auth_sessions', 'none', 'none', '''
user uuid n all
family_id uuid n all
token_hash text nu hidden
expires_at timestamp n all
revoked_at timestamp - all
replaced_by uuid - all
created_at timestamp n all''')
table('items', 'stock_config', 'all', 'none', '''
product_id text nus all
name text ns all
details json - all
current double n all
individual_tracking bool n all
audit_archive bool n all
current_status enum:items_status n all
created_at timestamp n all''')
table('logs', 'mutations', 'admin', 'none', '''
idempotency_key uuid nu admin
request_hash text n hidden
user uuid n all
action enum:action n all
operation text n all
target_table_id uuid n all
target_uuid uuid - all
status enum:mutation_status n all
response json - hidden
error_code text - all
created_at timestamp n all
completed_at timestamp - all
applied_order int u all''')
table('logs', 'auth', 'admin', 'none', '''
user uuid - all
name text ns all
action enum:action n all
status enum:auth_status n all
reason text - all
created_at timestamp n all''')
table('logs', 'items_status', 'admin', 'none', '''
mutation_uuid uuid n all
table_id uuid n all
row_uuid uuid n all
action enum:action n all
status enum:items_status n all
created_at timestamp n all''')
table('logs', 'items_data', 'admin', 'none', '''
mutation_uuid uuid n all
table_id uuid n all
row_uuid uuid n all
column_uuid uuid n all
column_name text n all
column_kind text n all
value json - all
created_at timestamp n all''')
table('logs', 'dashboard', 'all', 'none', '''
body_markdown text ns all
author uuid n all
created_at timestamp n all''')
table('logs', 'notifications', 'none', 'none', '''
recipient uuid n all
kind enum:notification_kind n all
title text ns all
body text ns all
source_table_id uuid - all
source_uuid uuid - all
read_at timestamp - all
created_at timestamp n all''')
table('logs', 'aggregated', 'all', 'none', '''
aggregate_id uuid - all
spec json n all
period_kind text n all
start_date date n all
end_date date n all
values json n all
status json n all
operator uuid n all
recomputed_from uuid - all
created_at timestamp n all''')
table('logs', 'purchase', 'all', 'none', '''
product_id text ns all
stock_config uuid n all
quantity double n all
ordered_by uuid n all
ordered_at timestamp n all
received_by uuid - all
received_at timestamp - all
items array:uuid - all
created_at timestamp n all''')
table('logs', 'sales', 'all', 'none', '''
product_id text ns all
stock_config uuid n all
quantity double n all
sold_by uuid n all
sold_at timestamp n all
items array:uuid - all
created_at timestamp n all''')
table('logs', 'maintenance', 'all', 'none', '''
product_id text ns all
stock_config uuid n all
quantity double n all
used_by uuid n all
used_at timestamp n all
bringout_user uuid - all
items array:uuid - all
note text s all
created_at timestamp n all''')
table('logs', 'stocks_verification', 'all', 'none', '''
target uuid n all
product_id text ns all
location text ns all
current double n all
book_current double n all
diff double - all
requested_lost_items array:uuid - all
await_lost_items array:uuid - all
lost_items array:uuid - all
added_items array:uuid - all
request_date timestamp n all
request_user uuid n all
decision enum:stock_decision n all
verdicter uuid - all
decided_at timestamp - all
created_at timestamp n all''', roles={'title': 'product_id'})
table('logs', 'trade_unique_item', 'all', 'none', '''
product_id text ns all
stock_config uuid n all
purchase uuid - all
sales uuid - all
maintenance uuid - all
verification uuid - all
buying_date timestamp - all
sold_date timestamp - all
used_date timestamp - all
losted timestamp - all
status enum:trade_item_status n all
bringout_user uuid - all
created_at timestamp n all''')
table('logs', 'stock_databank', 'all', 'none', '''
product_id text ns all
stock_config uuid n all
term_start date n all
term_end date n all
sold_count int n all
used_count int n all
lost_count int n all
archived_count int n all
removed_count int n all
book_current double n all
current_items int n all
created_at timestamp n all''')
table('logs', 'trade_unique_item_archive', 'admin', 'none', '''
item_uuid uuid n admin
item json n admin
archived_at timestamp n admin
created_at timestamp n admin''')

reg = {'format': 'primitive-app-editor.registry', 'version': 1, 'enum_registry': [], 'table_registry': [], 'relation_registry': []}
for name, values, tags in ENUMS:
	reg['enum_registry'].append({'uuid': uid('enum', name), 'name': name, 'label': title(name),
		'values': [{'value': v, 'label': ' '.join(w.capitalize() for w in v.replace('_', ' ').split())} for v in values], 'group_tags': tags})
meta = {'tables': {}, 'dtos': {}, 'aggregates': []}
for name, t in T.items():
	tid = uid('table', name)
	cols = []
	for cname, kind, flags, exposure in t['cols']:
		k, _, ref = kind.partition(':')
		cols.append({'uuid': uid('column', name, cname), 'name': cname, 'label': title(cname), 'kind': k,
			'not_null': 'n' in flags, 'unique': 'u' in flags, 'writable': 'w' in flags, 'searchable': 's' in flags,
			'enum': uid('enum', ref) if k == 'enum' else None, 'element_kind': ref if k == 'array' else None})
	reg['table_registry'].append({'uuid': tid, 'schema': t['schema'], 'name': name, 'label': title(name), 'columns': cols})
	entry = {'crud': {'read': t['read'], 'write': t['write']}}
	if t['roles']:
		entry['roles'] = {r: uid('column', name, c) for r, c in t['roles'].items()}
	entry['columns'] = {uid('column', name, c[0]): {'exposure': c[3]} for c in t['cols']}
	meta['tables'][tid] = entry
reg['relation_registry'].append({'uuid': uid('relation', 'employee_user'), 'name': 'employee_user', 'label': 'Employee User', 'main_table': uid('table', 'employees'),
	'relations': [{'join_table': uid('table', 'users'), 'main_column': {'column_uuid': uid('column', 'employees', 'user')}, 'join_column': {'row_identity': True}, 'relation_type': 'left'}]})
meta['dtos'][uid('relation', 'employee_user')] = {'search_surface': [], 'calendar_todo_rendering': False}


def write(path, text):
	p = os.path.join(OUT, path)
	os.makedirs(os.path.dirname(p), exist_ok=True)
	open(p, 'w', encoding='utf-8', newline='\n').write(text)

write('config/business-app.registry.json', json.dumps(reg, ensure_ascii=False, indent='\t') + '\n')
write('config/application.registry-metadata.json', json.dumps(meta, ensure_ascii=False, indent='\t') + '\n')
cs = ['namespace BusinessApp;', '', '/// <summary>UUIDs of the Editor Registry entries the business functions refer to (tables and columns are identified by UUID, never by name).</summary>',
	'public static class RegistryIds', '{', '\tpublic static readonly IReadOnlyDictionary<string, (Guid Table, IReadOnlyDictionary<string, Guid> Columns)> Tables = new Dictionary<string, (Guid, IReadOnlyDictionary<string, Guid>)>', '\t{']
ts = ['/** UUIDs of the Editor Registry entries the UI refers to; names, labels and kinds are always resolved through the Registry. */', 'export const registryIds = {']
for name, t in T.items():
	cs += [f'\t\t["{name}"] = (new("{uid("table", name)}"), new Dictionary<string, Guid>', '\t\t{'] + [f'\t\t\t["{c[0]}"] = new("{uid("column", name, c[0])}"),' for c in t['cols']] + ['\t\t}),']
	ts += [f'\t{name}: {{', f'\t\ttable: \'{uid("table", name)}\',', '\t\tcolumns: {'] + [f'\t\t\t{c[0]}: \'{uid("column", name, c[0])}\',' for c in t['cols']] + ['\t\t},', '\t},']
cs += ['\t};', '}', '']
ts += ['} as const;', '']
write('functions/BusinessApp/RegistryIds.cs', '\n'.join(cs))
write('functions/ui/application/registryIds.ts', '\n'.join(ts))
print(len(reg['enum_registry']), 'enums', len(reg['table_registry']), 'tables', sum(len(t['columns']) for t in reg['table_registry']), 'columns')
