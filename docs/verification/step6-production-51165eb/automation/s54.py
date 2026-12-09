exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
def row_select(table, text):
    open_raw(table)
    page.locator('.editor-group-container.active tr, .editor-group-container.active [role=row]', has_text=text).first.click(); time.sleep(1)
def add_renderer_binding(name, col):
    c = page.locator('.part.auxiliarybar [data-pae-marker="inspector.binding.candidate"]').first
    c.select_option(label=name); time.sleep(1)
    print(page.evaluate(r"""() => [...document.querySelectorAll('.part.auxiliarybar .pae-binding-definition')].map(d => d.innerText.replace(/\n/g,' / ')).join(' || ')"""))
    set_binding_input('value', 'Column: ' + col)
    page.locator('.part.auxiliarybar [data-pae-marker="inspector.binding.save"]').first.click(); time.sleep(1.5)
row_select('Stock config', 'Brake pad')
add_renderer_binding('Stock name', 'Name')
add_renderer_binding('Stock current', 'Current')
print(aux())
shot('32-renderer-bindings')
