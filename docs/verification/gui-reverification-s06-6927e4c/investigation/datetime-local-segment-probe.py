import json, sys
from playwright.sync_api import sync_playwright
SEQS = {
 "map-current": list("1201") + list("2026") + list("1000") + list("00") + ["A"],
 "year-then-ArrowRight": list("1201") + list("2026") + ["ArrowRight"] + list("1000") + list("00") + ["A"],
 "date-1231-1999": list("1231") + list("1999"),
}
with sync_playwright() as pw:
    b = pw.chromium.connect_over_cdp("http://127.0.0.1:9261")
    p = [pg for c in b.contexts for pg in c.pages if "workbench" in pg.url][0]
    p.wait_for_selector(".monaco-workbench")
    out = {"chromium": b.version}
    for name, keys in SEQS.items():
        kind, init = ("date", "2000-01-01") if name.startswith("date") else ("datetime-local", "2026-11-01T09:00")
        p.evaluate("""([k, v]) => { document.getElementById('dtprobe')?.remove(); const i = document.createElement('input'); i.id='dtprobe';
          i.type=k; if (k !== 'date') i.step='1'; i.value=v; i.style='position:fixed;top:10px;left:10px;z-index:99999';
          window.__seen=[]; i.addEventListener('input', () => window.__seen.push(i.value)); window.__change=[]; i.addEventListener('change', () => window.__change.push(i.value));
          window.__blur=0; i.addEventListener('blur', () => window.__blur++); document.body.appendChild(i); }""", [kind, init])
        p.focus("#dtprobe")
        for k in keys:
            p.keyboard.press(k)
        v = p.eval_on_selector("#dtprobe", "e => e.value")
        p.keyboard.press("Tab")
        out[name] = {"keys": keys, "initial": init, "value": v, "seen": p.evaluate("window.__seen"), "change": p.evaluate("window.__change"),
                     "left_on_tab": p.evaluate("document.activeElement?.id !== 'dtprobe'"), "blur": p.evaluate("window.__blur")}
    p.evaluate("document.getElementById('dtprobe')?.remove()")
    print(json.dumps(out, indent=1))
