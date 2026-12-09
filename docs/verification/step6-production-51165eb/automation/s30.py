exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
view('Data')
page.locator('.part.sidebar li.pae-group', has_text='Raw Data').first.locator('[role=treeitem]', has_text='Users').first.click(); time.sleep(1.5)
print(editor_text())
for a in page.locator('.editor-group-container.active [data-pae-marker]').all()[:15]:
    print(a.get_attribute('data-pae-marker'), '|', a.get_attribute('aria-label'))
shot('19-rawdata-users-empty')
