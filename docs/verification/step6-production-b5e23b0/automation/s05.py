page.locator('.monaco-dialog-box').get_by_role('button', name='Import').click(); time.sleep(3)
print(notifications()); view('Registry'); time.sleep(1); print(tree()[:200]); print(page.inner_text('.part.sidebar')[:1500]); shot('06-registry-imported')
