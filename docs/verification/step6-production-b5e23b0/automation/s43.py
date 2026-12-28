exec(open('lib.py', encoding='utf-8').read())
ed = page.locator('.editor-group-container.active .editor-container')
sd = ed.get_by_label('Include Seed Data'); print('seed checkbox', sd.count(), sd.first.is_checked())
if not sd.first.is_checked(): sd.first.click(); time.sleep(1); print('seed now', ed.get_by_label('Include Seed Data').first.is_checked())
ed = page.locator('.editor-group-container.active .editor-container')
sel = ed.locator('select'); print([(s.get_attribute('data-pae-marker'), s.inner_text().replace(NL, ',')) for s in sel.all()])
for s in sel.all():
    t = s.inner_text()
    if 'windows_wsl2' in t: s.select_option(label='windows_wsl2'); time.sleep(1)
for s in ed.locator('select').all():
    t = s.inner_text()
    if 'no Deploy Template' in t: s.select_option(index=1); time.sleep(1.5)
x = ed.inner_text(); i = x.index('Output Path'); print(x[i:i+900]); print(status())
ed.get_by_text('Validation', exact=True).first.scroll_into_view_if_needed(); shot('41-kinds-build-valid')
