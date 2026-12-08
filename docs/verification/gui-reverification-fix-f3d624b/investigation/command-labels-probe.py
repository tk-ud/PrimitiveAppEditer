import json, sys
from gui_debugger.driver import PlaywrightDriver, _QUICK_INPUT_JS
from gui_debugger.expectations import normalize_text
sys.path.insert(0, "."); from tests.test_designed_maps import COMMAND_PALETTE_LABELS
d = PlaywrightDriver("127.0.0.1", 9241); d.connect("workbench"); p = d.page; p.wait_for_selector(".monaco-workbench", timeout=60000); p.wait_for_timeout(8000); out = {}
for v in sorted(COMMAND_PALETTE_LABELS):
    p.keyboard.press("F1"); p.keyboard.type(v); p.wait_for_timeout(1200)
    st = p.evaluate(_QUICK_INPUT_JS)
    out[v] = {"input": st["input"], "exact": sum(normalize_text(l) == v for l in st["labels"]), "rows": len(st["labels"])}
    p.keyboard.press("Escape"); p.wait_for_timeout(400)
d.disconnect(); print(json.dumps(out, indent=1))
