exec(open('bind.py', encoding='utf-8').read())
open_raw('Employees'); row_click('Seed Employee'); set_prop('Kana', 'initial'); page.keyboard.press('Tab'); save(); print(editor_text()[:300]); shot('60a-c03-kana-value')
