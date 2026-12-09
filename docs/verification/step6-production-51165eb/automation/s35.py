exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
D1 = '[{"location": "Warehouse A", "season_stock": {"term": {"date": {"start": "2026-12-01", "end": "2027-02-28"}}}, "set_count": 4}]'
for k, v in [('Name','Brake pad'),('Product ID','BP-001'),('Details',D1),('Current','3')]: set_prop(k, v)
page.keyboard.press('Tab'); time.sleep(0.3); save()
print(props2().replace(NL,'; '), inline_messages())
print(add_row([('Name','Oil filter'),('Product ID','OF-010'),('Details','[]'),('Current','0')]))
# duplicate product_id negative test
editor_click('editor.grid.add-row')
for k, v in [('Name','Dup'),('Product ID','BP-001')]: set_prop(k, v)
page.keyboard.press('Tab'); time.sleep(0.5)
print('DUP:', props2().replace(NL,'; '), '| MSG:', inline_messages(), '| save disabled:', page.locator('.part.auxiliarybar [data-pae-marker="inspector.action.save"]').first.is_disabled())
shot('22-rawdata-stock_config-duplicate')
