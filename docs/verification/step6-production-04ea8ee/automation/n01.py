exec(open('cfg.py', encoding='utf-8').read())
S = lambda ed, i: ed.locator(f'[data-pae-marker="build.export.raw-data.toggle"][data-pae-item="{i}"]').is_checked()
EMP, DEP = '93973718-5e42-5f43-a08a-ca7c63117830', 'df8a809f-3d79-4e20-a61b-7597c9f3a378'
ed = cfg(); print('initial emp', S(ed, EMP), 'dep', S(ed, DEP)); ed.locator(f'[data-pae-marker="build.export.raw-data.toggle"][data-pae-item="{EMP}"]').click(); time.sleep(1); print('after exclude', S(ed, EMP))
view('Explorer (Ctrl+Shift+E)'); page.mouse.click(200, 560); time.sleep(.3); page.locator('.part.sidebar .action-label[aria-label^="New File"]').first.click(); time.sleep(.6); page.keyboard.insert_text('functions/observe.txt'); page.keyboard.press('Enter'); time.sleep(1.5); page.keyboard.type('x'); page.keyboard.press('Control+s'); time.sleep(1.5)
ed = cfg(); print('after new file', S(ed, EMP), 'dep', S(ed, DEP)); shot('65-raw-data-exclusion-kept')
