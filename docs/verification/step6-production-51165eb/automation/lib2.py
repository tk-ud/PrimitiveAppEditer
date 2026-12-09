def array_add(label, value):
    rows = page.locator('.part.auxiliarybar [data-pae-marker="inspector.property"]')
    for i in range(rows.count()):
        r = rows.nth(i)
        if r.inner_text().split(NL)[0].strip() == label:
            r.locator('[data-pae-marker="inspector.property.array.add"]').first.click(); time.sleep(0.6)
            els = r.locator('[data-pae-marker="inspector.property.array.elements"] input')
            els.nth(els.count() - 1).fill(value); time.sleep(0.3)
            return
    raise RuntimeError('array prop not found ' + label)

def configure_enum(name, label, tags, values):
    for _ in range(len(values) - sum(1 for l in props().split(NL) if l.startswith('Value ') and ' label ' not in l)):
        editor_click('editor.registry.add-enum-value')
    set_prop('Name', name)
    set_prop('Label', label)
    for i, (v, vl) in enumerate(values):
        set_prop(f'Value {i+1}', v)
        set_prop(f'Value {i+1} label', vl)
    for t in tags:
        array_add('Group tags', t)
    page.keyboard.press('Tab'); time.sleep(0.3)
    save()
    return props()

def inline_messages():
    return page.evaluate(r"""() => [...document.querySelectorAll('.part.auxiliarybar [data-pae-marker*="message"], .part.auxiliarybar .pae-inspector-message')].map(e => e.innerText).join(' / ')""")

def props2():
    return page.evaluate(r"""() => [...document.querySelectorAll('.part.auxiliarybar [data-pae-marker="inspector.property"]')].map(r => { const c = r.querySelector('[data-pae-marker="inspector.property.control"]') || {}; const v = c.type === 'checkbox' ? (c.checked ? 'true' : 'false') : (c.value ?? ''); return r.innerText.split('\n')[0].trim() + ' = ' + v + (c.disabled ? ' (disabled)' : '') + ' [' + r.getAttribute('data-pae-state') + ']'; }).join('\n')""")

def set_check(label, val):
    c = prop(label)
    if c.is_checked() != bool(val):
        c.click(); time.sleep(0.25)

def configure_column(name, label, nn=False, uq=False, w=True, s=False):
    set_prop('Name', name)
    set_prop('Label', label)
    set_check('Not null', nn); set_check('Unique', uq); set_check('Writable', w); set_check('Searchable', s)
    page.keyboard.press('Tab'); time.sleep(0.2)
    b = page.locator('.part.auxiliarybar [data-pae-marker="inspector.action.save"]').first
    if not b.is_disabled():
        b.click(); time.sleep(1.0)
    m = inline_messages()
    return props2().replace(NL, '; ') + (' MSG: ' + m if m else '')

def add_column(kind, enum=None, elem=None):
    editor_click('editor.registry.add-column')
    pick(kind)
    if kind == 'enum' or (kind == 'array' and quick_pick()):
        if quick_pick() and 'enum' in (quick_pick() or '') and enum:
            pick(enum)
    time.sleep(0.5)

def configure_table(name, label, schema):
    set_prop('Name', name); set_prop('Label', label); set_prop('Schema', schema)
    page.keyboard.press('Tab'); time.sleep(0.2)
    save()
    return props2().replace(NL, '; ')

def select_column(name):
    cols = page.locator('.editor-group-container.active [data-pae-marker="editor.registry.column"]')
    for i in range(cols.count()):
        if cols.nth(i).inner_text().strip().startswith(name):
            cols.nth(i).click(); time.sleep(0.8); return
    raise RuntimeError('column not found ' + name)

def move_column(name, direction, times=1):
    for _ in range(times):
        page.locator(f'.editor-group-container.active [aria-label="Move {name} {direction}"]').first.click(); time.sleep(0.8)

def build_columns(cols):
    out = []
    for c in cols:
        name, label, kind = c[0], c[1], c[2]
        opts = c[3] if len(c) > 3 else {}
        add_column(kind, enum=opts.get('enum'))
        if kind == 'array' and opts.get('elem'):
            set_prop('Element kind', opts['elem'])
        out.append(name + ': ' + configure_column(name, label, opts.get('nn', False), opts.get('uq', False), opts.get('w', True), opts.get('s', False)))
    return out

def open_raw(table):
    view('Data')
    page.locator('.part.sidebar li.pae-group', has_text='Raw Data').first.locator('[role=treeitem]', has_text=table).first.click(); time.sleep(1.5)

def add_row(values):
    editor_click('editor.grid.add-row')
    for k, v in values:
        set_prop(k, v)
    page.keyboard.press('Tab'); time.sleep(0.3)
    save()
    return props2().replace(NL, '; ') + (' MSG:' + inline_messages() if inline_messages() else '')

def create_file(relpath, content):
    view('Explorer (Ctrl+Shift+E)')
    root = page.locator('.part.sidebar .explorer-folders-view [role=treeitem]').first
    root.click(); time.sleep(0.5)
    page.locator('.part.sidebar .action-label[aria-label^="New File"]').first.click(); time.sleep(1)
    page.keyboard.insert_text(relpath); page.keyboard.press('Enter'); time.sleep(1.5)
    page.keyboard.press('Control+a'); page.keyboard.press('Delete')
    page.keyboard.insert_text(content); time.sleep(0.5)
    page.keyboard.press('Control+s'); time.sleep(1.0)
    page.keyboard.press('Control+w'); time.sleep(0.5)
