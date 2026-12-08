import json, sys
from gui_debugger.driver import PlaywrightDriver, _QUICK_INPUT_JS
from gui_debugger.runner import DriverError
d = PlaywrightDriver("127.0.0.1", 9241); d.connect("workbench")
p = d.page; out = {}
tabs = lambda: p.evaluate("() => Array.from(document.querySelectorAll('.tabs-container .tab')).map(t => t.getAttribute('aria-label'))")
def open_file(name):
    p.keyboard.press("Control+P"); p.keyboard.type(name); p.wait_for_timeout(800); p.keyboard.press("Enter"); p.wait_for_timeout(600)
open_file("a.txt"); open_file("b.txt"); out["tabs0"] = tabs()
d.perform("command", None, None, "View: Close All Editor Groups", timeout_ms=5000); p.wait_for_timeout(500); out["after_close_all"] = tabs()
open_file("a.txt"); open_file("b.txt"); out["tabs1"] = tabs()
p.keyboard.press("F1"); p.keyboard.type("View: Close Editor"); p.wait_for_timeout(800)
out["palette_read"] = p.evaluate(_QUICK_INPUT_JS); p.keyboard.press("Escape"); p.wait_for_timeout(300)
d.perform("command", None, None, "View: Close Editor", timeout_ms=5000); p.wait_for_timeout(500); out["after_close_editor"] = tabs()
try:
    d.perform("command", None, None, "View: Close", timeout_ms=2000); out["nomatch"] = "no error"
except DriverError as e:
    out["nomatch"] = str(e)
out["nomatch_tabs"] = tabs(); out["palette_after"] = p.evaluate(_QUICK_INPUT_JS)
d.disconnect(); print(json.dumps(out, indent=1))
