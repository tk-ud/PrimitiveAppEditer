exec(open('lib.py', encoding='utf-8').read()); exec(open('lib2.py', encoding='utf-8').read())
set_prop('Name', 'Preview Employee'); set_prop('Current Status', 'Active'); set_prop('Created At', '2026-12-24T20:30:00'); save(); print(props()); shot('16-raw-data-saved')
view('App Debug'); page.locator('.part.sidebar').get_by_text('Debug Viewer', exact=True).last.click(); time.sleep(2); print(editor_text()[:500]); editor_click('editor.debug.preview.step'); print(editor_text()[:500], status()); shot('17-preview-with-row')
