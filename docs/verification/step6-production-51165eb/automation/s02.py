page.locator('.part.auxiliarybar .action-label[aria-label*="Hide"], .part.auxiliarybar .codicon-close').first.click() if page.locator('.part.auxiliarybar .codicon-close').count() else None
time.sleep(1)
print(page.evaluate("() => [...document.querySelectorAll('.activitybar .action-label')].map(e => e.getAttribute('aria-label')).join(' | ')"))
view('Registry')
time.sleep(1)
print(tree())
print(buttons())
shot('03-registry-empty')
