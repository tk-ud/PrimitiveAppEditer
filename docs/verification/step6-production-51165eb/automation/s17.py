exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
NW = {'w': False}
TABLES = [
 ('employees', 'Employees', 'items', [
   ('user', 'User', 'uuid', {}), ('index', 'Index', 'int', {}), ('name', 'Name', 'text', {'s': True}),
   ('kana', 'Kana', 'text', {'s': True}), ('current_status', 'Current status', 'enum', {'enum': 'Employee status'}),
   ('others', 'Others', 'json', {}), ('created_at', 'Created at', 'timestamp', NW)]),
 ('mutations', 'Mutations', 'logs', [
   ('idempotency_key', 'Idempotency key', 'uuid', {'nn': True, 'uq': True, 'w': False}), ('user', 'User', 'uuid', NW),
   ('action', 'Action', 'enum', {'enum': 'Action', 'w': False}), ('status', 'Status', 'enum', {'enum': 'Mutation status', 'w': False}),
   ('created_at', 'Created at', 'timestamp', NW)]),
 ('auth', 'Auth', 'logs', [
   ('user', 'User', 'uuid', NW), ('action', 'Action', 'enum', {'enum': 'Action', 'w': False}),
   ('status', 'Status', 'enum', {'enum': 'Auth status', 'w': False}), ('created_at', 'Created at', 'timestamp', NW)]),
 ('items_status', 'Items status', 'logs', [
   ('mutation_uuid', 'Mutation', 'uuid', NW), ('table', 'Table', 'text', NW), ('table_uuid', 'Table row', 'uuid', NW),
   ('action', 'Action', 'enum', {'enum': 'Action', 'w': False}), ('status', 'Status', 'enum', {'enum': 'Items status', 'w': False}),
   ('created_at', 'Created at', 'timestamp', NW)]),
 ('items_data', 'Items data', 'logs', [
   ('mutation_uuid', 'Mutation', 'uuid', NW), ('table', 'Table', 'text', NW), ('table_uuid', 'Table row', 'uuid', NW),
   ('column_name', 'Column name', 'text', NW), ('column_type', 'Column type', 'text', NW), ('column_value', 'Column value', 'text', NW),
   ('created_at', 'Created at', 'timestamp', NW)]),
 ('aggregated', 'Aggregated', 'logs', [
   ('kind', 'Kind', 'text', {'s': True}), ('start_date', 'Start date', 'date', {}), ('end_date', 'End date', 'date', {}),
   ('operator', 'Operator', 'text', {'s': True}), ('values', 'Values', 'json', {}), ('status', 'Status', 'json', {}),
   ('created_at', 'Created at', 'timestamp', NW)]),
 ('stock_config', 'Stock config', 'items', [
   ('name', 'Name', 'text', {'s': True}), ('product_id', 'Product ID', 'text', {'nn': True, 'uq': True, 's': True}),
   ('details', 'Details', 'json', {}), ('current', 'Current', 'double', {})]),
 ('stocks_verification', 'Stocks verification', 'logs', [
   ('target', 'Target', 'uuid', {}), ('location', 'Location', 'text', {'s': True}), ('current', 'Current', 'double', {}),
   ('request_date', 'Request date', 'timestamp', {}), ('request_user', 'Request user', 'text', {'s': True}),
   ('decision', 'Decision', 'enum', {'enum': 'Decision'}), ('verdicter', 'Verdicter', 'text', {'s': True})]),
 ('trade_unique_item', 'Trade unique item', 'logs', [
   ('product_id', 'Product ID', 'text', {'nn': True, 's': True}), ('buying_date', 'Buying date', 'timestamp', {}),
   ('sold_date', 'Sold date', 'timestamp', {}), ('used_date', 'Used date', 'timestamp', {}), ('losted', 'Losted', 'timestamp', {}),
   ('status', 'Status', 'enum', {'enum': 'Trade status', 'nn': True}), ('bringout_user', 'Bringout user', 'text', {'s': True})]),
]
import sys
only = sys.argv[2:] if len(sys.argv) > 2 else None
for name, label, schema, cols in TABLES:
    view('Registry'); new_def('Table')
    print('TABLE', name, configure_table(name, label, schema))
    for l in build_columns(cols): print('  ', l)
    print(editor_text().replace(NL, ' | '))
    shot('13-table-' + name)
