exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
view('Registry'); select_node('Employees'); time.sleep(1); print(editor_text()[:900]); print(markers('.editor-group-container.active')[:1500]); shot('07-registry-column-kind')
view('Functions'); time.sleep(1); print(page.inner_text('.part.sidebar')[:500]); shot('08-functions')
open_raw('Employees'); editor_click('editor.grid.add-row'); time.sleep(1); print(props()); print(page.evaluate("() => [...document.querySelectorAll('.part.auxiliarybar [data-pae-marker=\"inspector.property.control\"]')].map(e=>e.title+' disabled='+e.disabled).join('\\n')")); print(aux()[:1500]); shot('15-raw-data-add-row')
