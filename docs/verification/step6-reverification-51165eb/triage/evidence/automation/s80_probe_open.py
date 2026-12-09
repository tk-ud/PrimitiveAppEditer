# Probe (defect reproduction, not production): open a new empty folder as a Project through the GUI.
page.keyboard.press('Escape')
page.keyboard.press('Control+k'); page.keyboard.press('Control+o'); time.sleep(2.5)
inp = page.locator('.quick-input-widget input.input').first
inp.fill('E:/User/AppEditer/pae-step6-r2/projects/probe-oq01-dependency/'); time.sleep(1.2)
page.locator('.quick-input-widget .monaco-button', has_text='OK').first.click(); time.sleep(14)
print(status())
view('Explorer (Ctrl+Shift+E)')
print(tree())
shot('p01-probe-empty-project')
