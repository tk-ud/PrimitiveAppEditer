page.keyboard.press('Control+k'); page.keyboard.press('Control+o'); time.sleep(2)
page.locator('.quick-input-widget input.input').first.fill('E:/User/AppEditer/pae-step6-r5/' + open('open-target.txt').read().strip() + '/'); time.sleep(1)
page.locator('.quick-input-widget .monaco-button', has_text='OK').first.click()
