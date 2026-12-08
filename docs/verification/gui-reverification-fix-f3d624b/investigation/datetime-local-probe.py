import json
from playwright.sync_api import sync_playwright
KEYS = list("1201") + list("2026") + list("1000") + list("00") + ["A"]
with sync_playwright() as pw:
    b = pw.chromium.connect_over_cdp("http://127.0.0.1:9241")
    p = [pg for c in b.contexts for pg in c.pages if "workbench" in pg.url][0]
    p.wait_for_selector(".monaco-workbench")
    out = {}
    for mode in ("none", "noop-listener", "commit-like"):
        p.evaluate("""(mode) => { document.getElementById('dtprobe')?.remove(); const i = document.createElement('input'); i.id='dtprobe';
          i.type='datetime-local'; i.step='1'; i.value='2026-11-01T09:00'; i.style='position:fixed;top:10px;left:10px;z-index:99999';
          window.__seen=[]; if (mode !== 'none') { i.addEventListener('input', () => { window.__seen.push(i.value);
            if (mode === 'commit-like') { i.setAttribute('data-x', String(Math.random())); } }); }
          document.body.appendChild(i); }""", mode)
        p.focus("#dtprobe")
        for k in KEYS:
            p.keyboard.press(k)
        out[mode] = {"value": p.eval_on_selector("#dtprobe", "e => e.value"), "seen": p.evaluate("window.__seen")}
        p.keyboard.press("Tab")
    p.evaluate("document.getElementById('dtprobe')?.remove()")
    print(json.dumps(out, indent=1))
