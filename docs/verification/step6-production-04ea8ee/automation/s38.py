exec(open('lib.py', encoding='utf-8').read())
view('Functions'); time.sleep(.8); print(page.inner_text('.part.sidebar')[:300]); page.locator('.part.sidebar [role=treeitem]', has_text='Employees / Kana').last.click(); time.sleep(1.2); print(aux()[:900])
boxes = page.locator('.part.auxiliarybar [data-pae-marker*="context"]'); print([(b.get_attribute('data-pae-marker'), b.get_attribute('data-pae-item'), b.inner_text()[:80]) for b in boxes.all()]); shot('25b-binding-contexts')
