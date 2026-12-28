"""Checkpoint間の未保存Editorの分離 (GUI Debug Tool.md §17 Per-Checkpoint Workspace) against a scripted Workbench driver.

A Checkpoint that leaves an unsaved (dirty) editor must not make the next Checkpoint's Open Folder fail: with --fixtures, and only
for dirty files inside the Fixture Working Directory this Tool session ran the previous Checkpoint on, the Tool records the
evidence, closes them without saving (View: Revert and Close Editor) and then opens the next Fixture. Anything else is kept and
the next Checkpoint is precondition_failed (workspace isolation failed).
"""

import json
import tempfile
import unittest
from pathlib import Path

import yaml

from gui_debugger.controller import RunController
from gui_debugger.session import Config, Session
from tests.helpers import fresh_map, minimal_roadmap
from tests.test_workspace import WorkbenchDriver, write_fixture

CHECKPOINTS = (("cp.test.a", "empty-project"), ("cp.test.b", "seeded-project"), ("cp.test.c", "empty-project"))


def events(session: Session) -> list[dict]:
	return [json.loads(line) for line in (session.artifacts.root / "run.jsonl").read_text(encoding="utf-8").splitlines()]


class IsolationRegression(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)
		tmp = Path(self.tmp.name)
		self.root = tmp / "fixtures"
		self.dirs = {cp: write_fixture(self.root, fixture, fixture, checkpoint=cp) for cp, fixture in CHECKPOINTS}
		self.roadmap = tmp / "roadmap.yaml"
		self.roadmap.write_text(minimal_roadmap({"b.one": "implemented"}), encoding="utf-8")
		self.maps = tmp / "maps"
		self.maps.mkdir()
		self.write_maps(fail_a=True)
		self.driver = WorkbenchDriver(folder="/user/project")
		self.leave: dict[str, list[dict]] = {}  # checkpoint id -> dirty editors its step leaves behind
		self.on_revert = None
		driver = self.driver

		def on_perform(d):
			for cp, editors in self.leave.items():
				if d.folder == str(self.dirs[cp]):
					d.dirty.extend(dict(e) for e in editors)
		driver.on_perform = on_perform
		original = driver.revert_and_close_editor

		def revert(label):
			if self.on_revert:
				self.on_revert(label)
			original(label)
		driver.revert_and_close_editor = revert

	def write_maps(self, fail_a: bool):
		for cp, fixture in CHECKPOINTS:
			m = fresh_map()
			m["gui_map"]["checkpoint"]["id"] = cp
			m["gui_map"]["checkpoint"]["writes"] = "working-directory"
			m["gui_map"]["preconditions"]["workspace"] = f"fixture:{fixture}"
			# the click is the step's write (it leaves the scripted dirty editors); cp.test.a's expect fails when fail_a
			want = 99 if (cp == "cp.test.a" and fail_a) else 1
			m["gui_map"]["steps"] = [{"id": "s01", "action": "click", "target": "entry", "timeout_ms": 1,
									  "expect": [{"assert": "count", "target": "bar", "op": "eq", "value": want}]}]
			(self.maps / f"{cp}.yaml").write_text(yaml.safe_dump(m))

	def session(self, fixtures=True) -> Session:
		return Session(Config(str(self.roadmap), str(self.maps), artifacts_dir=str(Path(self.tmp.name) / "runs"),
							  fixtures_dir=str(self.root) if fixtures else None, workspace_timeout_ms=300), self.driver)

	def file_in(self, cp: str, rel: str) -> dict:
		path = self.dirs[cp] / rel
		return {"label": str(path), "path": str(path)}

	def test_failed_checkpoint_dirty_editor_is_isolated_and_the_next_checkpoint_runs(self):
		self.leave["cp.test.a"] = [self.file_in("cp.test.a", "notes.txt")]
		s = self.session()
		seen = {}

		def snapshot(label):
			# at the first Revert and Close Editor the previous Checkpoint is final and the isolation evidence is recorded
			if seen:
				return
			seen["log"] = events(s)
			seen["result"] = yaml.safe_load((s.artifacts.root / "result.yaml").read_text(encoding="utf-8"))["checkpoints"]
			seen["records"] = yaml.safe_load(self.roadmap.read_text(encoding="utf-8"))["diagnostics"]["gui_debug"]["records"]
			seen["failure_png"] = (s.artifacts.root / "screenshots/cp.test.a/s01.png").read_bytes()
			seen["isolation_png"] = (s.artifacts.root / "screenshots/cp.test.a/isolation-dirty.png").exists()
		self.on_revert = snapshot
		results = s.regression()
		self.assertEqual([(r.checkpoint, r.result) for r in results],
						 [("cp.test.a", "failed"), ("cp.test.b", "passed"), ("cp.test.c", "passed")])
		self.assertEqual(self.driver.reverted, [str(self.dirs["cp.test.a"] / "notes.txt")])
		self.assertEqual(self.driver.opened, [str(self.dirs[cp]) for cp, _ in CHECKPOINTS])
		self.assertEqual(self.driver.dirty, [])
		# the previous Checkpoint's failure evidence (screenshot, run.jsonl, diagnostics, result.yaml) was final before the isolation
		kinds = [e["event"] for e in seen["log"]]
		self.assertLess(kinds.index("step_failed"), kinds.index("workspace_isolation"))
		self.assertEqual([c["checkpoint"] for c in seen["result"]], ["cp.test.a"])
		self.assertEqual(seen["result"][0]["result"], "failed")
		self.assertEqual(len(seen["records"]), 1)
		self.assertTrue(seen["isolation_png"])
		detected = [e for e in seen["log"] if e["event"] == "workspace_isolation"]
		self.assertEqual([(e["checkpoint"], e["next_checkpoint"], e["dirty_editors"], e["result"]) for e in detected],
						 [("cp.test.a", "cp.test.b", ["notes.txt"], "detected")])
		# ... and unchanged by it
		self.assertEqual((s.artifacts.root / "screenshots/cp.test.a/s01.png").read_bytes(), seen["failure_png"])
		final = yaml.safe_load((s.artifacts.root / "result.yaml").read_text(encoding="utf-8"))["checkpoints"]
		self.assertEqual(final[0], seen["result"][0])
		records = yaml.safe_load(self.roadmap.read_text(encoding="utf-8"))["diagnostics"]["gui_debug"]["records"]
		self.assertEqual(records, seen["records"])
		self.assertEqual(events(s)[:len(seen["log"])], seen["log"])
		isolation = [(e["result"], e.get("cause")) for e in events(s) if e["event"] == "workspace_isolation"]
		self.assertEqual(isolation, [("detected", None), ("isolated", None)])
		# the evidence precedes the next Checkpoint's Open Folder
		kinds = [(e["event"], e.get("checkpoint")) for e in events(s)]
		self.assertLess(kinds.index(("workspace_isolation", "cp.test.a")), kinds.index(("workspace_open", "cp.test.b")))

	def test_passed_checkpoint_dirty_editors_are_isolated_too(self):
		self.write_maps(fail_a=False)
		self.leave["cp.test.a"] = [self.file_in("cp.test.a", "notes.txt"), self.file_in("cp.test.a", "sub/data.json")]
		s = self.session()
		results = s.regression()
		self.assertEqual({r.result for r in results}, {"passed"})
		self.assertEqual(sorted(self.driver.reverted), sorted(e["label"] for e in self.leave["cp.test.a"]))
		detected = [e for e in events(s) if e["event"] == "workspace_isolation" and e["result"] == "detected"]
		self.assertEqual(detected[0]["dirty_editors"], ["notes.txt", "sub/data.json"])
		self.assertTrue((s.artifacts.root / "screenshots/cp.test.a/isolation-dirty.png").exists())

	def test_no_dirty_editor_means_no_isolation(self):
		s = self.session()
		s.regression()
		self.assertEqual(self.driver.reverted, [])
		self.assertFalse([e for e in events(s) if e["event"] == "workspace_isolation"])
		self.assertFalse((s.artifacts.root / "screenshots/cp.test.a/isolation-dirty.png").exists())

	def _assert_kept_and_next_precondition_failed(self, dirty: list[dict], cause: str):
		self.leave["cp.test.a"] = dirty
		s = self.session()
		results = s.regression()
		# nothing is discarded; every later Checkpoint makes the same judgment and the Regression Run continues
		self.assertEqual([r.result for r in results], ["failed", "precondition_failed", "precondition_failed"])
		self.assertEqual(self.driver.reverted, [])
		self.assertEqual(self.driver.dirty, dirty)
		self.assertEqual(self.driver.opened, [str(self.dirs["cp.test.a"])])
		for r in results[1:]:
			self.assertTrue(r.message.startswith("workspace isolation failed: "), r.message)
			self.assertIn(cause, r.message)
			self.assertEqual(r.records, [])  # precondition_failed writes no diagnostics
			self.assertTrue(all(st.state == "pending" for st in r.steps))
		failed = [e for e in events(s) if e["event"] == "workspace_isolation" and e["result"] == "failed"]
		self.assertEqual([e["next_checkpoint"] for e in failed], ["cp.test.b", "cp.test.c"])
		self.assertTrue(all(cause in e["cause"] for e in failed))
		pre = [e for e in events(s) if e["event"] == "workspace_precondition" and e["checkpoint"] == "cp.test.b"]
		self.assertTrue(pre[0]["problem"].startswith("workspace isolation failed"))
		self.assertEqual(len(yaml.safe_load(self.roadmap.read_text(encoding="utf-8"))["diagnostics"]["gui_debug"]["records"]), 1)  # cp.test.a only
		return s

	def test_untitled_dirty_editor_is_kept_and_the_next_checkpoint_is_precondition_failed(self):
		self._assert_kept_and_next_precondition_failed([self.file_in("cp.test.a", "notes.txt"), {"label": "Untitled-1", "path": None}],
													   "outside the Fixture Working Directory")

	def test_dirty_file_outside_the_fixture_is_kept(self):
		outside = Path(self.tmp.name) / "elsewhere.txt"
		self._assert_kept_and_next_precondition_failed([{"label": str(outside), "path": str(outside)}],
													   "outside the Fixture Working Directory")

	def test_dirty_file_of_a_sibling_fixture_checkpoint_is_kept(self):
		# a file of another Checkpoint's Fixture is not inside the connected Fixture Working Directory
		self._assert_kept_and_next_precondition_failed([self.file_in("cp.test.b", "notes.txt")], "outside the Fixture Working Directory")

	def test_folder_not_opened_for_the_previous_checkpoint_is_out_of_scope(self):
		# the connected folder holds a manifest of another Checkpoint: not this session's Fixture of the previous Checkpoint
		manifest = self.dirs["cp.test.a"] / "fixture.manifest.json"
		data = json.loads(manifest.read_text())
		self.leave["cp.test.a"] = [self.file_in("cp.test.a", "notes.txt")]
		s = self.session()
		original = self.driver.dirty_editors

		def dirty_after_tamper():
			data["checkpoint"] = "cp.test.other"
			manifest.write_text(json.dumps(data))
			return original()
		self.driver.dirty_editors = dirty_after_tamper
		results = s.regression()
		self.assertEqual(results[1].result, "precondition_failed")
		self.assertIn("does not name generator tooling.gui-fixtures / checkpoint cp.test.a", results[1].message)
		self.assertEqual(self.driver.reverted, [])

	def test_dirty_editor_remaining_after_revert_is_an_isolation_failure(self):
		self.leave["cp.test.a"] = [self.file_in("cp.test.a", "notes.txt")]
		self.driver.revert_and_close_editor = lambda label: self.driver.reverted.append(label)  # the editor stays dirty
		s = self.session()
		results = s.regression()
		self.assertEqual(results[1].result, "precondition_failed")
		self.assertIn("dirty editors remain after Revert and Close Editor: ['notes.txt']", results[1].message)
		self.assertEqual(self.driver.opened, [str(self.dirs["cp.test.a"])])

	def test_revert_error_is_an_isolation_failure_not_a_switch(self):
		from gui_debugger.runner import DriverError
		self.leave["cp.test.a"] = [self.file_in("cp.test.a", "notes.txt")]

		def fail(label):
			raise DriverError("2 Editor tabs have the resource label")
		self.driver.revert_and_close_editor = fail
		s = self.session()
		results = s.regression()
		self.assertEqual(results[1].result, "precondition_failed")
		self.assertIn("workspace isolation failed: Revert and Close Editor failed: 2 Editor tabs", results[1].message)

	def test_without_fixtures_dirty_editors_are_not_handled(self):
		for cp, _ in CHECKPOINTS:
			m = yaml.safe_load((self.maps / f"{cp}.yaml").read_text())
			del m["gui_map"]["checkpoint"]["writes"]  # single-fixture operation runs only Checkpoints without writes
			(self.maps / f"{cp}.yaml").write_text(yaml.safe_dump(m))
		self.driver.folder = str(self.dirs["cp.test.a"])
		self.leave["cp.test.a"] = [self.file_in("cp.test.a", "notes.txt")]
		self.driver.dirty_editors = lambda: self.fail("dirty editors must not be read without --fixtures")
		s = self.session(fixtures=False)
		results = s.regression()
		self.assertEqual([r.result for r in results], ["failed", "passed", "passed"])
		self.assertEqual(self.driver.reverted, [])
		self.assertEqual(len(self.driver.dirty), 3)  # every click left one; nothing was discarded
		self.assertFalse([e for e in events(s) if e["event"] == "workspace_isolation"])

	def test_no_save_command_is_run(self):
		self.leave["cp.test.a"] = [self.file_in("cp.test.a", "notes.txt")]
		s = self.session()
		s.regression()
		self.assertFalse([a for a in self.driver.actions if a[0] == "command"])
		self.assertEqual(self.driver.reverted, [str(self.dirs["cp.test.a"] / "notes.txt")])
		self.assertFalse((self.dirs["cp.test.a"] / "notes.txt").exists())  # the unsaved content never reached the Fixture

	def test_tool_detail_shows_the_isolation_failure(self):
		self.leave["cp.test.a"] = [{"label": "Untitled-1", "path": None}]
		self.write_maps(fail_a=False)
		s = self.session()
		s.reload()
		details: list[str] = []
		c = RunController(s, on_detail=lambda text, shot: details.append(text))
		c.select("cp.test.a")
		c.run()
		c.select("cp.test.b")
		c.run()
		self.assertTrue(details[-1].startswith("precondition_failed: workspace isolation failed: "), details[-1])
		self.assertIn("Untitled-1", details[-1])


if __name__ == "__main__":
	unittest.main()
