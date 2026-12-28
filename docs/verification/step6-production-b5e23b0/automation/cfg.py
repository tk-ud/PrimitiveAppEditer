exec(open('bind.py', encoding='utf-8').read()); exec(open('lib3.py', encoding='utf-8').read())
def cfg(): view('Build'); page.locator('.part.sidebar').get_by_text('Build / Export Configuration', exact=True).last.click(); time.sleep(1.5); return page.locator('.editor-group-container.active .editor-container')
def plan(n=700): x = editor_text(); i = x.index('Schema Migration Plan'); return x[i:i+n]
def table(name): view('Registry'); select_node(name); time.sleep(.8)
def selects(): return [(s.get_attribute('data-pae-marker'), s.input_value(), s.inner_text().replace(NL, ',')) for s in page.locator('.editor-group-container.active select').all()]
def export(): page.locator('.editor-group-container.active').get_by_text('Build / Export / Scaffold', exact=True).first.click(); time.sleep(5); print(status().replace(NL, ' '), notifications()[:400])
def release():
    """Chooses the offered Decision of every operation, records the release, exports."""
    ed = page.locator('.editor-group-container.active .editor-container')
    ctl = ed.locator('[data-pae-marker^="build.export.schema"] input, [data-pae-marker*="decision"], [data-pae-marker*="migration"] input'); print([(x.get_attribute('data-pae-marker'), x.evaluate('e=>e.tagName+":"+e.type'), x.is_disabled()) for x in ctl.all()])
    for x in ctl.all():
        if x.evaluate('e=>e.type') == 'checkbox' and not x.is_checked(): x.click(); time.sleep(.6)
    b = ed.get_by_text('Record Schema Release', exact=True).first
    if not b.is_disabled(): b.click(); time.sleep(1.5)
    print(plan(300)); export()
