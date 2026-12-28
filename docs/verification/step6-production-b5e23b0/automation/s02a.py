print(page.evaluate("() => [...document.querySelectorAll('.onboarding-a-overlay button, .onboarding-a-overlay a')].map(e => (e.getAttribute('aria-label')||'')+'/'+e.innerText).join(' | ')"))
for n in ('Get Started','Skip','Continue without Signing In'):
    b = page.locator('.onboarding-a-overlay').get_by_text(n, exact=False)
    if b.count(): print('click', n); b.first.click(); time.sleep(1.5); break
print(page.locator('.onboarding-a-overlay.visible').count()); shot('00-startup')
