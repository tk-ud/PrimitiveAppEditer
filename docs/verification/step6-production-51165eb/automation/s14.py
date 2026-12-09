exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
print(configure_column('role', 'Role'))
select_column('column_1'); print(configure_column('index', 'Index'))
for l in build_columns([
  ('name', 'Name', 'text', {'nn': True, 'uq': True, 's': True}),
  ('pass_hash', 'Password hash', 'text', {'w': False}),
  ('current_status', 'Current status', 'enum', {'enum': 'User status'}),
  ('created_at', 'Created at', 'timestamp', {'w': False}),
]): print(l)
move_column('name', 'up', 2)
select_node('table_1', group='Table')
print(configure_table('users', 'Users', 'items'))
print(editor_text())
shot('12-table-users')
