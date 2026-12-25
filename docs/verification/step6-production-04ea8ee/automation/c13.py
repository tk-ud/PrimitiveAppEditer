exec(open('cfg.py', encoding='utf-8').read())
print(page.title()); table('Employees'); select_column('Kana'); set_prop('Label', 'Kana (Editor)'); page.keyboard.press('Tab'); save(); cfg(); print(plan(200)); export()
