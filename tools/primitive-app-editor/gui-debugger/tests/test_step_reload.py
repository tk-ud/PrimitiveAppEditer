"""Window Reload Step and Step Error (GUI Debug Tool.md §10) against a scripted driver.

A `reloads: true` step records the Workbench document, acts, waits for the navigation away from it within
--workspace-timeout-ms and re-establishes CDP / page selection before its expectations; any other Driver Error ends as the
step's operation_error and never leaves the Checkpoint, so a Regression Run finishes every Checkpoint and writes result.yaml.
"""

import tempfile
import unittest
from pathlib import Path

import yaml

from gui_debugger import gui_map, runner
from gui_debugger.artifacts import RunArtifacts
from gui_debugger.runner import ConnectionLost, DriverError
from gui_debugger.session import Config, Session
from tests.helpers import fresh_map, minimal_roadmap
from tests.test_runner import Clock, FakeDriver, el


class ReloadingDriver(FakeDriver):
	"""FakeDriver whose window reloads (new document) when `reload_on` is performed; `after` is the post-reload world."""

	def __init__(self, world, after=None, reload_on=("press", "Enter"), navigates=True):
		super().__init__(world)
		self.after, self.reload_on, self.navigates = after, reload_on, navigates
		self.document = 1
		self.reloaded = False  # the page navigated but CDP / page selection is not re-established yet
		self.calls: list[tuple] = []
		self.reconnect_error = None
		self.raise_on_perform = None  # e.g. ConnectionLost / DriverError raised by the action while the window reloads

	def _els(self, chain, item):
		self.calls.append(("query", chain[-1]["value"]))
		if self.reloaded:
			raise DriverError("Execution context was destroyed, most likely because of a navigation")
		return super()._els(chain, item)

	def document_token(self):
		self.calls.append(("token", self.document))
		return str(self.document)

	def perform(self, action, chain, item, value, timeout_ms=5000):
		super().perform(action, chain, item, value)
		if (action, value) == self.reload_on and self.navigates:
			self.document += 1
			self.reloaded = True
			if self.after is not None:
				self.world = self.after
		if self.raise_on_perform:
			raise self.raise_on_perform

	def wait_navigation(self, token, timeout_ms):
		self.calls.append(("wait_navigation", token, timeout_ms))
		return str(self.document) != token

	def reconnect(self, window, timeout_ms):
		self.calls.append(("reconnect", window, timeout_ms))
		if self.reconnect_error:
			raise ConnectionLost(self.reconnect_error)
		self.reloaded = False


BEFORE = {"workbench.parts.statusbar": [el()], "status.x": [el(text="Project: Opening")]}
AFTER = {"workbench.parts.statusbar": [el()], "status.x": [el(text="Project: Ready")]}


def reload_steps(reloads=True, **extra):
	step = {"id": "s01", "title": "Open the folder", "action": "press", "value": "Enter",
			"expect": [{"assert": "text_contains", "target": "entry", "value": "Project: Ready"}], **extra}
	if reloads is not None:
		step["reloads"] = reloads
	return [step, {"id": "s02", "action": "wait", "expect": [{"assert": "visible", "target": "entry"}]}]


class Base(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)

	def make(self, driver, steps, reload_timeout_ms=700):
		data = fresh_map()
		data["gui_map"]["steps"] = steps
		data["gui_map"]["preconditions"]["markers"] = []
		p = Path(self.tmp.name, "cp.test.sample.yaml")
		p.write_text(yaml.safe_dump(data))
		gm = gui_map.load_map(p, {"b.one"})
		clock = Clock()
		self.art = RunArtifacts(Path(self.tmp.name, "runs"), "run-1")
		return runner.CheckpointRun(gm, driver, self.art, {"b.one": "implemented"}, repository_commit="abc", tool_version="t",
									default_timeout_ms=1000, clock=clock.now, sleep=clock.sleep, reload_timeout_ms=reload_timeout_ms)


class WindowReloadStep(Base):
	def test_reload_then_reconnect_then_expect(self):
		d = ReloadingDriver(BEFORE, AFTER)
		res = self.make(d, reload_steps()).run()
		self.assertEqual(res.result, "passed", [(s.id, s.kind, s.error) for s in res.steps])
		kinds = [c[0] for c in d.calls]
		# document recorded before the action, navigation awaited, CDP re-established, and only then expect queries
		self.assertEqual(kinds[:3], ["token", "wait_navigation", "reconnect"])
		self.assertEqual(d.calls[1], ("wait_navigation", "1", 700))
		self.assertEqual(d.calls[2], ("reconnect", "workbench.html", 700))
		self.assertEqual(d.actions, [("press", None, "Enter")])
		self.assertEqual(res.records, [])

	def test_expect_is_never_evaluated_on_the_pre_reload_page(self):
		# the pre-reload page already satisfies the expectation; no navigation -> operation_error, expect not evaluated
		d = ReloadingDriver(AFTER, navigates=False)
		res = self.make(d, reload_steps()).run()
		self.assertEqual(res.result, "failed")
		s01 = res.steps[0]
		self.assertEqual((s01.state, s01.kind, s01.actual), ("failed", "operation_error", "no navigation"))
		self.assertIn("700ms", s01.expected)
		self.assertNotIn("reconnect", [c[0] for c in d.calls])
		self.assertNotIn("query", [c[0] for c in d.calls])
		self.assertTrue(s01.screenshot)
		self.assertEqual([r["kind"] for r in res.records], ["operation_error"])
		self.assertEqual(res.steps[1].state, "pending")

	def test_action_error_from_the_reload_is_not_a_failure_when_the_window_navigated(self):
		for error in (ConnectionLost("Target page, context or browser has been closed"), DriverError("Execution context was destroyed")):
			with self.subTest(error=type(error).__name__):
				d = ReloadingDriver(BEFORE, AFTER)
				d.raise_on_perform = error
				res = self.make(d, reload_steps()).run()
				self.assertEqual(res.result, "passed", [(s.id, s.kind, s.error) for s in res.steps])

	def test_action_error_without_navigation_is_operation_error(self):
		d = ReloadingDriver(BEFORE, navigates=False)
		d.raise_on_perform = DriverError("element is not interactable")
		res = self.make(d, reload_steps()).run()
		self.assertEqual((res.steps[0].kind, res.steps[0].error), ("operation_error", "element is not interactable"))

	def test_reconnect_failure_is_connection_error_without_diagnostics(self):
		d = ReloadingDriver(BEFORE, AFTER)
		d.reconnect_error = "CDP reconnect after workspace switch failed"
		res = self.make(d, reload_steps()).run()
		self.assertEqual(res.result, "connection_error")
		self.assertEqual(res.records, [])

	def test_undeclared_reload_is_the_steps_operation_error(self):
		# reloads not declared: the navigation surfaces as a Driver Error while evaluating -> operation_error, not carried over
		d = ReloadingDriver(BEFORE, AFTER)
		run = self.make(d, reload_steps(reloads=None))
		res = run.run()
		self.assertEqual(res.result, "failed")
		s01 = res.steps[0]
		self.assertEqual((s01.state, s01.kind, s01.actual), ("failed", "operation_error", "DriverError"))
		self.assertIn("Execution context was destroyed", s01.error)
		self.assertTrue(s01.screenshot)
		self.assertEqual(res.records[0]["kind"], "operation_error")
		self.assertEqual(run.state, runner.FAILED)

	def test_reloads_false_is_the_plain_step(self):
		d = ReloadingDriver(BEFORE, AFTER)
		res = self.make(d, reload_steps(reloads=False)).run()
		self.assertEqual(res.steps[0].kind, "operation_error")
		self.assertNotIn("token", [c[0] for c in d.calls])


class StepError(Base):
	def test_driver_errors_in_resolve_operate_evaluate_are_operation_error(self):
		class Flaky(FakeDriver):
			def __init__(self, where):
				super().__init__(dict(BEFORE))
				self.where = where

			def count(self, chain, item):
				if self.where == "resolve" and not self.actions:
					raise DriverError("element is detached from the DOM")
				if self.where == "evaluate" and self.actions:
					raise DriverError("Execution context was destroyed")
				return super().count(chain, item)

			def observe(self, chain, item):
				if self.where == "observe":
					raise DriverError("element is not attached")
				return super().observe(chain, item)

		for where in ("resolve", "evaluate", "observe"):
			with self.subTest(where=where):
				steps = [{"id": "s01", "action": "click", "target": "entry", "expect": [{"assert": "visible", "target": "entry"}]}]
				res = self.make(Flaky(where), steps).run()
				self.assertEqual((res.result, res.steps[0].kind), ("failed", "operation_error"))
				self.assertEqual(res.steps[0].marker, "entry")
				self.assertEqual(len(res.records), 1)

	def test_non_driver_exception_is_settled_in_the_checkpoint(self):
		class Broken(FakeDriver):
			def item_ids(self, chain):
				raise RuntimeError("unexpected driver state")
		steps = [{"id": "s01", "action": "click", "target": "entry", "capture": {"name": "n", "mode": "new_item", "target": "list"}}]
		res = self.make(Broken(dict(BEFORE)), steps).run()
		self.assertEqual((res.result, res.steps[0].kind, res.steps[0].actual), ("failed", "operation_error", "RuntimeError"))

	def test_driver_error_in_precondition_check_stays_in_the_checkpoint(self):
		class BadWindow(FakeDriver):
			def check_window(self, window):
				raise DriverError("Execution context was destroyed")
		res = self.make(BadWindow(dict(BEFORE)), reload_steps(reloads=None)).run()
		self.assertEqual(res.result, "precondition_failed")
		self.assertIn("Execution context was destroyed", res.message)
		self.assertEqual(res.records, [])


class RegressionContinues(unittest.TestCase):
	def test_driver_error_ends_one_checkpoint_and_the_run_writes_result_yaml(self):
		with tempfile.TemporaryDirectory() as tmp:
			tmp = Path(tmp)
			(tmp / "roadmap.yaml").write_text(minimal_roadmap({"b.one": "implemented"}), encoding="utf-8")
			maps = tmp / "maps"
			maps.mkdir()
			steps = {
				# a: undeclared reload -> Driver Error while evaluating (Run #3 cp.workbench.project-switch s13)
				"cp.test.a": [{"id": "s01", "action": "press", "value": "Enter"},
							  {"id": "s02", "action": "wait", "expect": [{"assert": "absent", "target": "list"}]}],
				# b: declared reload -> passes after reconnect
				"cp.test.b": [{"id": "s01", "action": "press", "value": "Enter", "reloads": True,
							   "expect": [{"assert": "text_contains", "target": "entry", "value": "Project: Ready"}]}],
				"cp.test.c": [{"id": "s01", "action": "wait", "expect": [{"assert": "visible", "target": "bar"}]}],
			}
			for cp_id, s in steps.items():
				m = fresh_map()
				m["gui_map"]["checkpoint"]["id"] = cp_id
				m["gui_map"]["preconditions"]["markers"] = []
				m["gui_map"]["steps"] = s
				(maps / f"{cp_id}.yaml").write_text(yaml.safe_dump(m))
			d = ReloadingDriver(dict(BEFORE), dict(AFTER))
			original_check = d.check_window

			def check_window(window):
				d.reloaded = False  # each Checkpoint starts on an established page (Per-Checkpoint Workspace)
				d.world = dict(BEFORE)
				return original_check(window)
			d.check_window = check_window
			s = Session(Config(str(tmp / "roadmap.yaml"), str(maps), artifacts_dir=str(tmp / "runs"), workspace_timeout_ms=900), d)
			results = s.regression()
			self.assertEqual([(r.checkpoint, r.result) for r in results],
							 [("cp.test.a", "failed"), ("cp.test.b", "passed"), ("cp.test.c", "passed")])
			self.assertEqual(results[0].steps[1].kind, "operation_error")
			self.assertIn(("wait_navigation", "2", 900), d.calls)
			written = yaml.safe_load((s.artifacts.root / "result.yaml").read_text(encoding="utf-8"))["checkpoints"]
			self.assertEqual([(c["checkpoint"], c["result"]) for c in written],
							 [("cp.test.a", "failed"), ("cp.test.b", "passed"), ("cp.test.c", "passed")])
			records = yaml.safe_load((tmp / "roadmap.yaml").read_text(encoding="utf-8"))["diagnostics"]["gui_debug"]["records"]
			self.assertEqual([(r["checkpoint"], r["kind"]) for r in records], [("cp.test.a", "operation_error")])


class Validation(unittest.TestCase):
	def load(self, reloads):
		data = fresh_map()
		data["gui_map"]["steps"][0]["reloads"] = reloads
		return gui_map.validate_map(data, "cp.test.sample", {"b.one"})

	def test_reloads_must_be_boolean(self):
		self.assertEqual(self.load(True), [])
		self.assertEqual(self.load(False), [])
		for bad in ("yes", 1, None):
			self.assertIn("step s01: reloads must be a boolean", self.load(bad))


if __name__ == "__main__":
	unittest.main()
