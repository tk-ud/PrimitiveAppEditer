exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
open_raw('Employees'); print(editor_text()[:200]); print(props2())
if 'Created At' not in props2(): editor_click('editor.grid.add-row'); time.sleep(1); print('added', props2())
