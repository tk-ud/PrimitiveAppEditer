"""GUI Maps of the designed Checkpoints (GUI Debug Tool.md §17 Checkpoint Coverage, bundle tooling.gui-maps-designed).

The maps are loaded (§9 Validation) but never executed here: GUI execution is README GUI Verification Cycle step 4.
These tests check that every designed Checkpoint has a loadable GUI Map that follows its §17 design (bundles /
condition.require on registered bundles, writes, Fixture name) and that every Primitive App Editor locator value
(`kind: marker` / `status.primitiveAppEditor.*`) is a value the implemented UI code renders (Editor UI.md §19).
"""

from __future__ import annotations

import re
import unittest

import yaml

from gui_debugger import gui_map
from gui_debugger.roadmap_io import bundle_statuses
from gui_debugger.workspace import fixture_name
from tests.helpers import HERE, REAL_ROADMAP, REPO

MAPS = HERE / "maps"
GUI_DEBUG_TOOL_MD = REPO / "docs/primitive-app-editor/GUI Debug Tool.md"
UI_CODE = REPO / "src/vs/workbench/contrib/primitiveAppEditor"

MARKER_RE = re.compile(r"^[a-z][a-z0-9-]*(\.[a-z0-9<>-]+)+$")
STRING_RE = re.compile(r"'([^'\\\n]*)'|\"([^\"\\\n]*)\"|`([^`\\]*)`")
PLACEHOLDER_RE = re.compile(r"\$\{[^}]*\}")
TOKEN_RE = re.compile(r"^[a-z][a-z0-9_-]*$")
COMMENT_RE = re.compile(r"/\*.*?\*/|(?:^|(?<=\s))//[^\n]*", re.S)


def designed_checkpoints() -> list[dict]:
	"""The `designed:` YAML block of GUI Debug Tool.md §17 Checkpoint Coverage."""
	text = GUI_DEBUG_TOOL_MD.read_text(encoding="utf-8")
	section = text.split("### 設計済み (designed)", 1)[1]
	block = re.search(r"```yaml\n(designed:.*?)```", section, re.S)
	assert block, "designed YAML block not found in GUI Debug Tool.md §17"
	return yaml.safe_load(block.group(1))["designed"]


def ui_code_strings() -> tuple[set[str], list[re.Pattern[str]]]:
	"""String literals of the Primitive App Editor UI code (tests excluded) and its templated literals as patterns."""
	literals: set[str] = set()
	templates: list[str] = []
	for path in UI_CODE.rglob("*.ts"):
		if "test" in path.relative_to(UI_CODE).parts:
			continue
		source = COMMENT_RE.sub("", path.read_text(encoding="utf-8"))  # apostrophes in comments would pair up quotes
		for match in STRING_RE.finditer(source):
			value = next(g for g in match.groups() if g is not None)
			if match.group(3) is not None and PLACEHOLDER_RE.search(value):
				templates.append(value)
			else:
				literals.add(value)
	patterns = []
	for template in templates:
		parts = PLACEHOLDER_RE.split(template)
		if len(parts) < 2 or not any(parts):
			continue
		patterns.append(re.compile("^" + "(.+)".join(re.escape(p) for p in parts) + "$"))
	return literals, patterns


def rendered_by_ui_code(value: str, literals: set[str], patterns: list[re.Pattern[str]]) -> bool:
	"""A literal of the UI code, or a templated literal whose every placeholder is itself a UI code literal
	(e.g. `${sectionMarker}.toggle` with `build.export.rows`, `editor.${input.tabKind}` with `grid`)."""
	if value in literals:
		return True
	for pattern in patterns:
		match = pattern.match(value)
		if match and all(g in literals and (MARKER_RE.match(g) or TOKEN_RE.match(g)) for g in match.groups()):
			return True
	return False


class DesignedCheckpointMaps(unittest.TestCase):
	@classmethod
	def setUpClass(cls):
		cls.known = set(bundle_statuses(REAL_ROADMAP.read_text(encoding="utf-8")))
		cls.entries = {e.path: e for e in gui_map.load_directory(MAPS, cls.known)}
		cls.designed = designed_checkpoints()

	def load(self, checkpoint_id: str) -> gui_map.GuiMap:
		entry = self.entries.get(str(MAPS / f"{checkpoint_id}.yaml"))
		self.assertIsNotNone(entry, f"GUI Map for designed Checkpoint {checkpoint_id} is missing")
		self.assertIsNotNone(entry.gui_map, entry.problems)
		return entry.gui_map

	def test_all_designed_checkpoints_are_listed(self):
		self.assertEqual(len(self.designed), 17)
		self.assertEqual(len({d["id"] for d in self.designed}), 17)

	def test_every_designed_checkpoint_has_a_valid_map_following_its_design(self):
		for design in self.designed:
			with self.subTest(checkpoint=design["id"]):
				gm = self.load(design["id"])
				expected = [b.removeprefix("planned:") for b in design["bundles"]]
				for bundle in expected:
					self.assertIn(bundle, self.known, f"{bundle} is not registered in roadmap.yaml")
				self.assertEqual(sorted(gm.bundles), sorted(expected))
				self.assertEqual(sorted(r["bundle"] for r in gm.require), sorted(expected))
				for req in gm.require:
					self.assertEqual(req["status"], ["implemented"])
				self.assertTrue(gm.regression)
				self.assertEqual(gm.writes, design.get("writes"))
				self.assertEqual(fixture_name(gm.preconditions.get("workspace")), design["fixture"].split()[0])

	def test_designed_capture_of_new_items_is_used(self):
		"""Designed steps that create items identify them through `capture new_item` (§8 Item Identity)."""
		for design in self.designed:
			if not any("capture new_item" in step for step in design.get("steps", [])):
				continue
			with self.subTest(checkpoint=design["id"]):
				gm = self.load(design["id"])
				modes = [s["capture"]["mode"] for s in gm.steps if isinstance(s.get("capture"), dict)]
				self.assertIn("new_item", modes)

	def test_project_switch_declares_its_window_reload_step(self):
		"""cp.workbench.project-switch s11 (Open Folder -> Enter) reloads the window (§10 Window Reload Step); no other step does."""
		gm = self.load("cp.workbench.project-switch")
		self.assertEqual([s["id"] for s in gm.steps if s.get("reloads") is True], ["s11"])
		s11 = next(s for s in gm.steps if s["id"] == "s11")
		self.assertEqual((s11["action"], s11["value"], s11.get("expect")), ("press", "Enter", None))


class MarkerValuesAsImplemented(unittest.TestCase):
	"""Every Primitive App Editor locator of every shipped GUI Map is rendered by the UI code (Editor UI.md §19)."""

	def test_marker_and_status_values_exist_in_ui_code(self):
		literals, patterns = ui_code_strings()
		self.assertIn("inspector.empty", literals)  # sanity: the scan reads the UI code
		known = set(bundle_statuses(REAL_ROADMAP.read_text(encoding="utf-8")))
		for entry in gui_map.load_directory(MAPS, known):
			self.assertIsNotNone(entry.gui_map, entry.problems)
			for alias, locator in entry.gui_map.markers.items():
				value = locator["value"]
				if locator["kind"] == "marker" or (locator["kind"] == "status" and value.startswith("status.primitiveAppEditor.")):
					with self.subTest(map=entry.gui_map.checkpoint_id, alias=alias, value=value):
						self.assertTrue(rendered_by_ui_code(value, literals, patterns), f"{value} is not rendered by the UI code")

	def test_scan_rejects_unknown_and_accepts_templated_values(self):
		literals, patterns = ui_code_strings()
		self.assertTrue(rendered_by_ui_code("build.export.rows.toggle", literals, patterns))
		self.assertTrue(rendered_by_ui_code("status.primitiveAppEditor.runtime", literals, patterns))
		self.assertFalse(rendered_by_ui_code("build.export.bogus.toggle", literals, patterns))
		self.assertFalse(rendered_by_ui_code("inspector.not-a-marker", literals, patterns))


if __name__ == "__main__":
	unittest.main()
