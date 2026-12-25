exec(open('cfg.py', encoding='utf-8').read())
print(page.title()); table('Employees'); select_column('Kana'); set_prop('Label', 'Kana (Editor)'); page.keyboard.press('Tab'); save(); add_column('text'); print(configure_column('memo', 'Memo')[:60]); cfg(); print(plan(400)); shot('62-c04-plan'); export()
