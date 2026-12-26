c = page.locator('.onboarding-a-overlay.visible button[aria-label="Close"]')
if c.count(): c.first.click(); time.sleep(1.5)
print('overlay', page.locator('.onboarding-a-overlay.visible').count())
