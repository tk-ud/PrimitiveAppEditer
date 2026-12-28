# Null targets of double / bool, then an overlay on a null target (frame reject). Project copy only.
exec(open('bind.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
def bsave(): page.locator('.part.auxiliarybar [data-pae-marker="inspector.binding.save"]').first.click(); time.sleep(1.2)
def dbg(): view('App Debug'); page.locator('.part.sidebar').get_by_text('Debug Viewer', exact=True).last.click(); time.sleep(1.2)
err = lambda: page.locator('.editor-group-container.active .pae-debug-preview > .pae-error').first.inner_text()
for n, k in (('score', 'double'), ('flag', 'bool')):
    d = {"name": f"set_{n}", "label": f"Set {n.title()}", "executor": "Set", "input": [{"name": "value", "kind": k}], "constructor": [], "parameters": [], "output": {"kind": k}}
    print(n, create_file(f'set_{n}.function.json', json.dumps(d, indent='\t')))
view('Registry'); select_node('Users'); select_node('Employees'); time.sleep(.8)
if page.locator('.monaco-dialog-box').count(): print('dialog', page.locator('.monaco-dialog-box').inner_text())
for n, k in (('score', 'double'), ('flag', 'bool')): add_column(k); print(configure_column(n, n.title())[:50])
def bind(fn, target, value, merge=None):
    open_raw('Employees'); row_click('Seed Employee'); add_binding(fn); ctl('Target').select_option(label=target); time.sleep(.3)
    ctl('value').select_option(label='constant'); time.sleep(.4)
    if merge: ctl('Merge').select_option(label=merge); time.sleep(.3)
    page.locator('.part.auxiliarybar [data-pae-marker="inspector.binding.context"][data-pae-item="frontend"]').click(); time.sleep(.3)
    print(forms())
    c = page.locator('.part.auxiliarybar').get_by_label('value value', exact=True).last
    if c.evaluate('e => e.type') == 'checkbox': c.check()
    else: c.fill(value)
    page.keyboard.press('Tab'); time.sleep(.3); bsave(); print('MSG', aux()[-300:].replace(NL, ' | '))
