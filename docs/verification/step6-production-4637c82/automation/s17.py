page.keyboard.press('Control+k'); page.keyboard.press('Control+o'); time.sleep(2)
page.locator('.quick-input-widget input.input').first.fill('E:/User/AppEditer/pae-step6-r5/projects-copy/redeploy-check/'); time.sleep(1)
shot('31-open-copy'); print(page.evaluate("() => document.querySelector('.quick-input-widget').innerText"))
page.locator('.quick-input-widget .monaco-button', has_text='OK').first.click()
