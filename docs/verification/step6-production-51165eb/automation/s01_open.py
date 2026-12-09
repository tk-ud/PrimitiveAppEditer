page.get_by_text('Get Started').click(); time.sleep(2)
page.keyboard.press('Control+k'); page.keyboard.press('Control+o'); time.sleep(2.5)
inp = page.locator('.quick-input-widget input.input').first
inp.fill('E:/User/AppEditer/pae-step6-r2/projects/business-management-app/'); time.sleep(1)
shot('01-open-folder-dialog')
print(page.evaluate("() => document.querySelector('.quick-input-widget').innerText"))
