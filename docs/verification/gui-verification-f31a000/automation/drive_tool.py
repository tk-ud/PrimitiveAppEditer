"""Drive the GUI Debug Tool window (MainWindow) through Worker.send, the same entry the toolbar buttons use.

usage: python drive_tool.py <out dir> regression|checkpoint:<id> -- <gui_debugger CLI args>
Run with cwd = tools/primitive-app-editor/gui-debugger.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))

from PySide6.QtCore import QTimer  # noqa: E402
from PySide6.QtWidgets import QApplication  # noqa: E402

from gui_debugger.app import MainWindow  # noqa: E402
from gui_debugger.cli import parse_args  # noqa: E402

out = Path(sys.argv[1])
mode = sys.argv[2]
cli = sys.argv[sys.argv.index("--") + 1:]
out.mkdir(parents=True, exist_ok=True)
config = parse_args(cli)
app = QApplication([])
win = MainWindow(config)
win.show()
w = win.worker
events = []
state = {"connected": False, "started": False, "done": False}
deadline = time.time() + 3 * 3600


def ev(kind, *v):
	events.append({"t": time.strftime("%H:%M:%S"), "kind": kind, "v": list(v)})
	print(kind, *v, flush=True)


def finish():
	if state["done"]:
		return
	state["done"] = True
	app.processEvents()
	win.grab().save(str(out / "tool-window.png"))
	(out / "tool-events.json").write_text(json.dumps(events, indent=1, ensure_ascii=False), encoding="utf-8")
	(out / "tool-log.txt").write_text(win.log.toPlainText(), encoding="utf-8")
	(out / "tool-detail.txt").write_text(win.detail.toPlainText(), encoding="utf-8")
	(out / "tool-status.txt").write_text(win.status_label.text(), encoding="utf-8")
	(out / "tool-steps.txt").write_text("\n".join(win.steps.item(i).text() for i in range(win.steps.count())), encoding="utf-8")
	QTimer.singleShot(500, app.quit)


def on_log(text):
	ev("log", text)
	if text.startswith("connected ") and not state["started"]:
		state["started"] = True
		if mode == "regression":
			w.send("regression")
		else:
			w.send("select", mode.split(":", 1)[1])
			w.send("run")
	if text.startswith(("connection_error", "error:")):
		QTimer.singleShot(2000, finish)


def on_status(text):
	ev("status", text)
	if state["started"] and text.startswith("diagnostics:"):
		QTimer.singleShot(1500, finish)


w.log.connect(on_log)
w.status.connect(on_status)
def on_detail(t, s):
	ev("detail", t, s)
	# single Checkpoint Run: a failed step leaves the run FAILED (Retry opportunity); no Retry -> Stop records the observed failure
	if mode != "regression" and state["started"] and not state["done"]:
		QTimer.singleShot(2000, lambda: w.send("stop"))


w.detail.connect(on_detail)
QTimer.singleShot(1500, lambda: w.send("connect"))
guard = QTimer()
guard.timeout.connect(lambda: finish() if time.time() > deadline else None)
guard.start(5000)
app.exec()
