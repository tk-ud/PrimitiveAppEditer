exec(open('cfg.py', encoding='utf-8').read())
cfg(); ed = page.locator('.editor-group-container.active .editor-container')
c = ed.locator('[data-pae-marker="build.export.schema-drop"]').first
if c.evaluate('e=>e.type') == 'checkbox' and not c.is_checked(): c.click(); time.sleep(.6)
i = ed.locator('[data-pae-marker="build.export.schema-drop-confirm"]').first; i.click(); page.keyboard.type('items.departments'); page.keyboard.press('Tab'); time.sleep(.8); shot('64-c09-drop-confirm')
ed.get_by_text('Record Schema Release', exact=True).first.click(); time.sleep(1.5); print(plan(200)); export()
