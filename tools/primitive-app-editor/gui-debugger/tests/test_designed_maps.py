"""GUI Maps of the designed Checkpoints (GUI Debug Tool.md §17 Checkpoint Coverage, bundle tooling.gui-maps-designed).

The maps are loaded (§9 Validation) but never executed here: GUI execution is README GUI Verification Cycle step 4.
These tests check that every designed Checkpoint has a loadable GUI Map that follows its §17 design (bundles /
condition.require on registered bundles, writes, Fixture name) and that every Primitive App Editor locator value
(`kind: marker` / `status.primitiveAppEditor.*`) is a value the implemented UI code renders (Editor UI.md §19).
"""

from __future__ import annotations

import json
import re
import unittest

import yaml

from gui_debugger import gui_map
from gui_debugger.roadmap_io import bundle_statuses
from gui_debugger.workspace import fixture_name
from tests.helpers import HERE, REAL_ROADMAP, REPO

MAPS = HERE / "maps"
# Command Palette labels (en) of the GUI Map command values, each confirmed to be exactly one palette entry on the
# Workbench (GUI Debug Tool.md §9 Action command の候補選択, §17 GUI Re-verification (f2a17b46d2b)).
COMMAND_PALETTE_LABELS = {
	"File: Open Folder...", "Notifications: Clear All Notifications", "View: Close Editor", "View: Show App Debug", "View: Show App Explorer", "View: Show Assets",
	"View: Show Build", "View: Show Data", "View: Show Functions", "View: Show Registry", "View: Show Renderer",
}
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


STEP7_CHECKPOINTS = (
	"cp.function.declaration-registration",
	"cp.registry.table-namespace",
	"cp.registry.relation-identity",
	"cp.data.uuid-column-input",
	"cp.registry.column-unique-array",
	"cp.data.value-display",
	"cp.workbench.tab-title-rename",
	"cp.inspector.registry-name-validation",
	"cp.inspector.save-pointer",
	"cp.workbench.app-explorer-programs",
)


STEP6_REVERIFICATION_CHECKPOINTS = (
	"cp.build.export-selection-persistence",
	"cp.inspector.function-binding-constructor",
	"cp.registry.relation-join-validation",
	"cp.build.application-dependencies",
	"cp.registry.enum-value-display",
)


SAMPLE_APPLICATION_PREREQUISITE_CHECKPOINTS = (
	"cp.registry.json-import",
)


GITHUB_ACTIONS_TEMPLATE_CHECKPOINTS = (
	"cp.build.github-actions-template-registrar",
	"cp.build.github-actions-scaffold",
)


STEP6_PRODUCTION_CHECKPOINTS = (
	"cp.data.runtime-readonly-column-authoring",
	"cp.registry.column-display",
)


STEP6_PRODUCTION_04EA8EE_CHECKPOINTS = (
	"cp.debug-viewer.null-target-overwrite",
	"cp.debug-viewer.diagnostic-target-name",
	"cp.inspector.binding-create-context",
	"cp.inspector.bool-unset",
	"cp.function.declaration-new-file",
)


STEP6_PRODUCTION_4637C82_CHECKPOINTS = (
	"cp.inspector.registry-save-rejection-target",
)


ISSUE_413_CHECKPOINTS = (
	"cp.registry.enum-value-rejection",
)


def pending_block(heading: str, key: str) -> list[dict]:
	"""A designed_pending YAML block of GUI Debug Tool.md §17 (Checkpoints whose GUI Maps are not created yet)."""
	text = GUI_DEBUG_TOOL_MD.read_text(encoding="utf-8")
	section = text.split(f"### {heading}\n", 1)[1]
	block = re.search(rf"```yaml\n({key}:.*?)```", section, re.S)
	assert block, f"{key} YAML block not found in GUI Debug Tool.md §17"
	return yaml.safe_load(block.group(1))[key] or []


def designed_pending_checkpoints() -> list[dict]:
	"""The `designed_pending:` block (step 7 Checkpoints, tooling.gui-maps-production-fixes)."""
	return pending_block("設計済み・GUI Map未作成 (designed_pending)", "designed_pending")


def designed_pending_step6_reverification_checkpoints() -> list[dict]:
	"""The `designed_pending_step6_reverification:` block (Step 6 re-verification Checkpoints, tooling.gui-maps-step6-reverification-fixes)."""
	return pending_block("設計済み・GUI Map未作成 (designed_pending, Step 6 再検証)", "designed_pending_step6_reverification")


def designed_pending_sample_application_prerequisites_checkpoints() -> list[dict]:
	"""The `designed_pending_sample_application_prerequisites:` block (PR #264 G-1 Checkpoints, tooling.gui-maps-registry-json-import)."""
	return pending_block("設計済み・GUI Map未作成 (designed_pending, Sample Application Core前提)", "designed_pending_sample_application_prerequisites")


def designed_pending_github_actions_template_checkpoints() -> list[dict]:
	"""The `designed_pending_github_actions_template:` block (Issue #293 Checkpoints, tooling.gui-maps-github-actions-template)."""
	return pending_block("設計済み・GUI Map未作成 (designed_pending, GitHub Actions Template)", "designed_pending_github_actions_template")


def designed_pending_step6_production_checkpoints() -> list[dict]:
	"""The `designed_pending_step6_production:` block (Issue #390 Checkpoints, tooling.gui-maps-step6-production-fixes)."""
	return pending_block("設計済み・GUI Map未作成 (designed_pending, Step 6 再制作検証)", "designed_pending_step6_production")


def designed_pending_step6_production_04ea8ee_checkpoints() -> list[dict]:
	"""The `designed_pending_step6_production_04ea8ee:` block (Issue #399 Checkpoints, tooling.gui-maps-step6-production-04ea8ee)."""
	return pending_block("設計済み・GUI Map未作成 (designed_pending, Step 6 再検証 04ea8ee)", "designed_pending_step6_production_04ea8ee")


def designed_pending_step6_production_4637c82_checkpoints() -> list[dict]:
	"""The `designed_pending_step6_production_4637c82:` block (Issue #410 Checkpoints, tooling.gui-maps-step6-production-4637c82)."""
	return pending_block("設計済み・GUI Map未作成 (designed_pending, Step 6 再検証 4637c82)", "designed_pending_step6_production_4637c82")


def designed_pending_issue_413_checkpoints() -> list[dict]:
	"""The `designed_pending_issue_413:` block (Issue #413 Checkpoints, tooling.gui-maps-registry-editor-enum-value-rejection)."""
	return pending_block("設計済み・GUI Map未作成 (designed_pending, Issue #413)", "designed_pending_issue_413")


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
		self.assertEqual(len(self.designed), 44)
		self.assertEqual(len({d["id"] for d in self.designed}), 44)

	def test_step7_checkpoints_moved_from_designed_pending(self):
		"""tooling.gui-maps-production-fixes: the step 7 Checkpoints are designed (with GUI Maps) and none stays pending."""
		self.assertEqual(designed_pending_checkpoints(), [])
		ids = {d["id"] for d in self.designed}
		for checkpoint_id in STEP7_CHECKPOINTS:
			with self.subTest(checkpoint=checkpoint_id):
				self.assertIn(checkpoint_id, ids)
				self.load(checkpoint_id)

	def test_step6_reverification_checkpoints_moved_from_designed_pending(self):
		"""tooling.gui-maps-step6-reverification-fixes: the Step 6 re-verification Checkpoints are designed (with GUI Maps)
		and none stays pending."""
		self.assertEqual(designed_pending_step6_reverification_checkpoints(), [])
		ids = {d["id"] for d in self.designed}
		for checkpoint_id in STEP6_REVERIFICATION_CHECKPOINTS:
			with self.subTest(checkpoint=checkpoint_id):
				self.assertIn(checkpoint_id, ids)
				self.load(checkpoint_id)

	def test_sample_application_prerequisite_checkpoints_moved_from_designed_pending(self):
		"""tooling.gui-maps-registry-json-import: the PR #264 G-1 Checkpoint is designed (with a GUI Map) and none stays pending."""
		self.assertEqual(designed_pending_sample_application_prerequisites_checkpoints(), [])
		ids = {d["id"] for d in self.designed}
		for checkpoint_id in SAMPLE_APPLICATION_PREREQUISITE_CHECKPOINTS:
			with self.subTest(checkpoint=checkpoint_id):
				self.assertIn(checkpoint_id, ids)
				self.load(checkpoint_id)

	def test_github_actions_template_checkpoints_moved_from_designed_pending(self):
		"""tooling.gui-maps-github-actions-template: the Issue #293 Checkpoints are designed (with GUI Maps) and none stays pending."""
		self.assertEqual(designed_pending_github_actions_template_checkpoints(), [])
		ids = {d["id"] for d in self.designed}
		for checkpoint_id in GITHUB_ACTIONS_TEMPLATE_CHECKPOINTS:
			with self.subTest(checkpoint=checkpoint_id):
				self.assertIn(checkpoint_id, ids)
				self.load(checkpoint_id)

	def test_step6_production_checkpoints_moved_from_designed_pending(self):
		"""tooling.gui-maps-step6-production-fixes: the Issue #390 Checkpoints are designed (with GUI Maps) and none stays pending."""
		self.assertEqual(designed_pending_step6_production_checkpoints(), [])
		ids = {d["id"] for d in self.designed}
		for checkpoint_id in STEP6_PRODUCTION_CHECKPOINTS:
			with self.subTest(checkpoint=checkpoint_id):
				self.assertIn(checkpoint_id, ids)
				self.load(checkpoint_id)

	def test_step6_production_04ea8ee_checkpoints_moved_from_designed_pending(self):
		"""tooling.gui-maps-step6-production-04ea8ee: the Issue #399 Checkpoints are designed (with GUI Maps) and none stays pending."""
		self.assertEqual(designed_pending_step6_production_04ea8ee_checkpoints(), [])
		ids = {d["id"] for d in self.designed}
		for checkpoint_id in STEP6_PRODUCTION_04EA8EE_CHECKPOINTS:
			with self.subTest(checkpoint=checkpoint_id):
				self.assertIn(checkpoint_id, ids)
				self.load(checkpoint_id)

	def test_step6_production_4637c82_checkpoints_moved_from_designed_pending(self):
		"""tooling.gui-maps-step6-production-4637c82: the Issue #410 Checkpoint is designed (with a GUI Map) and none stays pending."""
		self.assertEqual(designed_pending_step6_production_4637c82_checkpoints(), [])
		ids = {d["id"] for d in self.designed}
		for checkpoint_id in STEP6_PRODUCTION_4637C82_CHECKPOINTS:
			with self.subTest(checkpoint=checkpoint_id):
				self.assertIn(checkpoint_id, ids)
				self.load(checkpoint_id)

	def test_registry_save_rejection_names_its_target_and_changes_nothing(self):
		"""Editor UI.md §6 Registry Save Rejection Target: the message names Table · Row · Column, the value stays a rejected
		draft; Raw Data and Registry are unchanged and the reselected column has neither the draft nor the message."""
		gm = self.load("cp.inspector.registry-save-rejection-target")
		steps = {s["id"]: s for s in gm.steps}
		not_null = {"identity": "{{ inputs.prop_not_null }}"}
		self.assertEqual([s["id"] for s in gm.steps if s.get("target") == "inspector.save"], ["s05"])
		self.assertEqual(gm.inputs["rejection_target"], f"{gm.inputs['employee_label']} · {gm.inputs['raw_row']} · {gm.inputs['kana_label']}")
		for name in ("rejection_target", "rejection_cause", "draft_notice"):
			self.assertIn({"assert": "text_contains", "target": "property.message", "item": not_null, "value": f"{{{{ inputs.{name} }}}}"}, steps["s05"]["expect"])
		self.assertIn({"assert": "attribute", "target": "property", "item": not_null, "name": "data-pae-draft", "op": "equals", "value": "rejected"}, steps["s05"]["expect"])
		self.assertIn({"assert": "text_equals", "target": "grid.row", "item": {"identity": "{{ inputs.employee_row }}"}, "value": "{{ inputs.raw_row }}"}, steps["s07"]["expect"])
		self.assertIn({"assert": "absent", "target": "property.message"}, steps["s10"]["expect"])
		self.assertIn({"assert": "attribute", "target": "property", "item": not_null, "name": "data-pae-draft", "op": "absent"}, steps["s10"]["expect"])
		for step_id, checked in (("s03", 0), ("s05", 1), ("s10", 0)):
			self.assertIn({"assert": "count", "target": "property.control.checked", "item": not_null, "op": "eq", "value": checked}, steps[step_id]["expect"])
		for step_id in ("s05", "s10"):
			self.assertIn({"assert": "text_equals", "target": "registry.column.kind", "item": {"identity": "{{ inputs.col_kana }}"}, "value": "{{ inputs.kana_kind }}"}, steps[step_id]["expect"])

	def test_issue_413_checkpoints_moved_from_designed_pending(self):
		"""tooling.gui-maps-registry-editor-enum-value-rejection: the Issue #413 Checkpoint is designed (with a GUI Map) and none stays pending."""
		self.assertEqual(designed_pending_issue_413_checkpoints(), [])
		ids = {d["id"] for d in self.designed}
		for checkpoint_id in ISSUE_413_CHECKPOINTS:
			with self.subTest(checkpoint=checkpoint_id):
				self.assertIn(checkpoint_id, ids)
				self.load(checkpoint_id)

	def test_enum_value_rejection_is_named_next_to_the_list_and_cleared_by_a_saved_edit(self):
		"""Editor UI.md §6 Registry Save Rejection Target / §9 Enum: the message names Table · Row · Column, the values stay as
		stored, and the next saved value edit clears the message."""
		gm = self.load("cp.registry.enum-value-rejection")
		steps = {s["id"]: s for s in gm.steps}
		message = "registry.enum-values.message"
		warrior = {"assert": "text_equals", "target": "registry.enum-value.label", "item": {"identity": "{{ inputs.value_warrior }}"}, "value": "{{ inputs.label_warrior }}"}
		self.assertEqual(steps["s03"]["target"], "remove.warrior")
		self.assertEqual(gm.markers["remove.warrior"]["value"], f"button:Remove {gm.inputs['label_warrior']}")
		self.assertEqual(steps["s04"]["target"], "registry.add-enum-value")
		self.assertEqual(gm.inputs["rejection_target"], "Player · Alice · Job")
		for name in ("not_saved", "rejection_target", "rejection_cause"):
			self.assertIn({"assert": "text_contains", "target": message, "value": f"{{{{ inputs.{name} }}}}"}, steps["s03"]["expect"])
		for step_id, count, shown, state in (("s02", 2, "hidden", "valid"), ("s03", 2, "visible", "invalid"), ("s04", 3, "hidden", "valid")):
			with self.subTest(step=step_id):
				expect = steps[step_id]["expect"]
				self.assertIn({"assert": "count", "target": "registry.enum-value", "op": "eq", "value": count}, expect)
				self.assertIn({"assert": shown, "target": message}, expect)
				self.assertIn({"assert": "attribute", "target": message, "name": "data-pae-state", "op": "equals", "value": state}, expect)
				self.assertIn(warrior, expect)

	def test_null_target_overwrite_commits_the_values_and_keeps_raw_data(self):
		"""App Editer.md §21 Null Base State: one Preview Step commits the three overwritten values; the Raw Data row stays empty."""
		gm = self.load("cp.debug-viewer.null-target-overwrite")
		steps = {s["id"]: s for s in gm.steps}
		self.assertEqual([s["id"] for s in gm.steps if s.get("target") == "preview.step"], ["s05"])
		self.assertIn({"assert": "text_contains", "target": "frame", "value": "Frame 1 · time 1"}, steps["s05"]["expect"])
		self.assertIn({"assert": "text_equals", "target": "frame.error", "value": ""}, steps["s05"]["expect"])
		for name, text in (("entry_kana", 'Kana = "Seed Employee"'), ("entry_score", "Score = 2.5"), ("entry_active", "Active = true")):
			self.assertEqual(gm.inputs[name], f"Employee · Alice · {text}")
			self.assertIn({"assert": "count", "target": "entry.runtime-state", "item": {"text": f"{{{{ inputs.{name} }}}}"}, "op": "eq", "value": 1}, steps["s05"]["expect"])
		self.assertIn({"assert": "text_equals", "target": "grid.row", "item": {"identity": "{{ inputs.employee_row }}"}, "value": "{{ inputs.raw_row }}"}, steps["s07"]["expect"])
		self.assertEqual(gm.inputs["raw_row"], "Alice")

	def test_rejected_frame_names_its_target_in_the_debug_viewer_and_diagnostics(self):
		"""Editor UI.md §14 Diagnostic Target Display: display names and UUIDs (column included) in both places, state unchanged."""
		gm = self.load("cp.debug-viewer.diagnostic-target-name")
		steps = {s["id"]: s for s in gm.steps}
		self.assertEqual(gm.inputs["target_uuids"], "/".join(gm.inputs[k] for k in ("employee_table", "employee_row", "col_score")))
		self.assertEqual(gm.inputs["target_names"], "Employee · Alice · Score")
		for step_id, target in (("s05", "frame.error"), ("s05b", "panel.diagnostics")):
			for value in ("target_uuids", "target_names"):
				self.assertIn({"assert": "text_contains", "target": target, "value": f"{{{{ inputs.{value} }}}}"}, steps[step_id]["expect"])
		self.assertIn({"assert": "text_contains", "target": "frame", "value": "Frame 0 · time 0"}, steps["s05"]["expect"])
		self.assertIn({"assert": "count", "target": "entry.runtime-state", "op": "eq", "value": 1}, steps["s05b"]["expect"])
		self.assertIn({"assert": "text_equals", "target": "manipulate", "item": {"identity": "{{ inputs.col_score }}"}, "source": "input_value", "value": ""}, steps["s05b"]["expect"])

	def test_binding_create_context_is_unspecified_until_selected_and_stored(self):
		"""Editor UI.md §11 Execution Context: unselected with the notice and Save enabled, then backend only, also when re-read."""
		gm = self.load("cp.inspector.binding-create-context")
		steps = {s["id"]: s for s in gm.steps}
		backend = {"identity": "{{ inputs.context_backend }}"}
		self.assertIn({"assert": "count", "target": "binding.context.checked", "op": "eq", "value": 0}, steps["s05"]["expect"])
		self.assertIn({"assert": "text_equals", "target": "binding.contexts.notice", "value": "{{ inputs.unspecified_notice }}"}, steps["s05"]["expect"])
		self.assertIn({"assert": "enabled", "target": "binding.save"}, steps["s05"]["expect"])
		self.assertIn({"assert": "absent", "target": "binding.contexts.notice"}, steps["s08"]["expect"])
		self.assertEqual((steps["s08"]["action"], steps["s08"]["target"], steps["s08"]["item"]), ("click", "binding.context", backend))
		self.assertEqual(steps["s11"]["item"], {"identity": "{{ captures.function_binding }}"})
		for step_id, group, option in (("s08", "binding.contexts", "binding.context"), ("s11", "fb.contexts", "fb.context")):
			self.assertIn({"assert": "attribute", "target": group, "name": "data-pae-state", "op": "equals", "value": "specified"}, steps[step_id]["expect"])
			self.assertIn({"assert": "count", "target": f"{option}.checked", "op": "eq", "value": 1}, steps[step_id]["expect"])
			self.assertIn({"assert": "count", "target": f"{option}.checked", "item": backend, "op": "eq", "value": 1}, steps[step_id]["expect"])
		self.assertIn(gm.inputs["unspecified_notice"], (UI_CODE / "browser/primitiveAppEditorInspectorBinding.ts").read_text(encoding="utf-8"))

	def test_bool_unset_blocks_save_and_one_operation_sets_false(self):
		"""Editor UI.md §6 Unset Bool: unset is never false; the Icon Button is operated once; the stored false is not unset."""
		gm = self.load("cp.inspector.bool-unset")
		steps = {s["id"]: s for s in gm.steps}
		done = {"identity": "{{ inputs.col_done }}"}
		for step_id, state in (("s03", "unset"), ("s05", "unset"), ("s06", "false"), ("s09", "false")):
			self.assertIn({"assert": "attribute", "target": "property.control", "item": done, "name": "data-pae-state", "op": "equals", "value": state}, steps[step_id]["expect"])
		self.assertIn({"assert": "text_equals", "target": "property.message", "item": done, "value": "{{ inputs.required_message }}"}, steps["s05"]["expect"])
		self.assertIn({"assert": "disabled", "target": "inspector.save"}, steps["s05"]["expect"])
		self.assertIn({"assert": "enabled", "target": "inspector.save"}, steps["s06"]["expect"])
		self.assertEqual([s["id"] for s in gm.steps if s.get("target") == "bool.set-false"], ["s06"])
		for alias in ("bool.unset", "bool.set-false"):
			self.assertIn({"assert": "absent", "target": alias, "item": done}, steps["s06"]["expect"])
			self.assertIn({"assert": "absent", "target": alias}, steps["s09"]["expect"])
		self.assertEqual(gm.inputs["row_saved"], f"{gm.inputs['new_title']} false")

	def test_new_declaration_file_is_information_until_its_content_is_invalid(self):
		"""App Editer.md §30: the empty file is one Info entry without a warning, the valid one is registered, invalid JSON warns."""
		gm = self.load("cp.function.declaration-new-file")
		steps = {s["id"]: s for s in gm.steps}
		no_warning = {"assert": "count", "target": "build-log.warning", "op": "eq", "value": 0}
		for step_id in ("s02", "s07", "s10"):
			self.assertIn(no_warning, steps[step_id]["expect"])
		self.assertIn({"assert": "count", "target": "build-log.entry", "item": {"text": "{{ inputs.empty_notice }}"}, "op": "eq", "value": 1}, steps["s07"]["expect"])
		self.assertIn({"assert": "count", "target": "build-log.warning", "op": "ge", "value": 1}, steps["s14"]["expect"])
		self.assertIn({"assert": "text_contains", "target": "build-log", "value": "{{ inputs.rejected_warning }}"}, steps["s14"]["expect"])
		for text in ("empty_notice", "rejected_warning"):
			self.assertIn(gm.inputs["new_file"], gm.inputs[text])
		declaration = gm.inputs["declaration"]
		self.assertNotIn("\n", declaration)
		document = json.loads(declaration)
		self.assertEqual((document["name"], document["executor"]), (gm.inputs["function_name"], "Linear"))
		# s13 removes the last character, which must leave invalid JSON.
		self.assertEqual([steps[i]["value"] for i in ("s12", "s13")], ["End", "Backspace"])
		with self.assertRaises(json.JSONDecodeError):
			json.loads(declaration[:-1])

	def test_runtime_readonly_columns_are_authored_validated_and_saved(self):
		"""Editor UI.md §6 Read-only at Runtime Column: the writable=false Controls are enabled and explained, their missing
		required values block Save, and their values are INSERTed and UPDATEd."""
		gm = self.load("cp.data.runtime-readonly-column-authoring")
		steps = {s["id"]: s for s in gm.steps}
		for column, explanation in (("col_status", "status_explanation"), ("col_opened_on", "opened_on_explanation")):
			item = {"identity": f"{{{{ inputs.{column} }}}}"}
			self.assertIn("read-only at runtime", gm.inputs[explanation])
			self.assertIn({"assert": "enabled", "target": "property.control", "item": item}, steps["s03"]["expect"])
			for target in ("property.control", "property.help"):
				self.assertIn({"assert": "attribute", "target": target, "item": item, "name": "title", "op": "equals", "value": f"{{{{ inputs.{explanation} }}}}"}, steps["s03"]["expect"])
			self.assertIn({"assert": "text_equals", "target": "property.message", "item": item, "value": "{{ inputs.required_message }}"}, steps["s05"]["expect"])
		self.assertIn({"assert": "disabled", "target": "inspector.save"}, steps["s05"]["expect"])
		self.assertEqual([s["id"] for s in gm.steps if s["action"] == "click" and s["target"] == "inspector.save"], ["s09", "s13"])
		self.assertEqual(steps["s09"]["capture"], {"name": "new_row", "mode": "new_item", "target": "grid.row"})
		row = {"identity": "{{ captures.new_row }}"}
		for step_id, value in (("s10", "row_open"), ("s13", "row_closed")):
			self.assertIn({"assert": "text_contains", "target": "grid.row", "item": row, "value": f"{{{{ inputs.{value} }}}}"}, steps[step_id]["expect"])
		# The pressed keys are the date the Grid shows (mm / dd / yyyy segments, year last).
		year, month, day = gm.inputs["opened_on"].split("-")
		ids = [s["id"] for s in gm.steps]
		keys = "".join(s["value"] for s in gm.steps[ids.index("s07") + 1:ids.index("s08")])
		self.assertEqual(keys, month + day + year)
		for status in ("open", "closed"):
			self.assertEqual(gm.inputs[f"row_{status}"], f"{gm.inputs['new_title']} {gm.inputs[f'status_{status}']} {gm.inputs['opened_on']}")

	def test_column_display_observes_name_and_kind_as_separate_elements(self):
		"""Editor UI.md §9 Column (editor.registry-editor-column-display): name and kind / attributes are resolved as their own
		elements by the column UUID, never as the concatenated word; writable=false shows read only."""
		gm = self.load("cp.registry.column-display")
		self.assertIsNone(gm.writes)
		self.assertEqual(gm.markers["registry.column.label"]["value"], "editor.registry.column.label")
		self.assertEqual(gm.markers["registry.column.kind"]["value"], "editor.registry.column.kind")
		steps = {s["id"]: s for s in gm.steps}
		for step_id, column in (("s03", "level"), ("s04", "serial")):
			for part in ("label", "kind"):
				self.assertIn({"assert": "text_equals", "target": f"registry.column.{part}", "item": {"identity": f"{{{{ inputs.col_{column} }}}}"}, "value": f"{{{{ inputs.{column}_{part} }}}}"}, steps[step_id]["expect"])
		self.assertEqual(gm.inputs["concatenated"], gm.inputs["level_label"] + gm.inputs["level_kind"])
		self.assertIn({"assert": "count", "target": "registry.column", "item": {"text": "{{ inputs.concatenated }}"}, "op": "eq", "value": 0}, steps["s03"]["expect"])
		self.assertEqual(gm.inputs["serial_kind"], "text · read only")

	def test_property_edit_expects_the_enabled_runtime_readonly_control(self):
		"""Editor UI.md §6 Read-only at Runtime Column: the writable=false column 'Serial' is enabled with its explanation."""
		gm = self.load("cp.inspector.property-edit")
		s21 = next(s for s in gm.steps if s["id"] == "s21")
		serial = {"identity": "{{ inputs.col_serial }}"}
		self.assertEqual(s21["expect"], [
			{"assert": "enabled", "target": "property.control", "item": serial},
			{"assert": "attribute", "target": "property.control", "item": serial, "name": "aria-readonly", "op": "absent"},
			{"assert": "enabled", "target": "property.help", "item": serial},
			{"assert": "attribute", "target": "property.help", "item": serial, "name": "title", "op": "equals", "value": "Serial: text (read-only at runtime)"},
			{"assert": "attribute", "target": "property.help", "item": serial, "name": "aria-label", "op": "equals", "value": "Serial: text (read-only at runtime). Show details"},
		])

	def test_github_actions_template_registrar_rejects_missing_permissions_and_hides_the_invalid_template(self):
		"""GitHub Actions Template.md §3.2 / §4 / §5: removing only `permissions` disables Save with its Key Path; the Invalid
		Template of the profile has Delete only and is no Scaffold candidate."""
		gm = self.load("cp.build.github-actions-template-registrar")
		self.assertEqual(gm.preconditions["profile"], "invalid-github-actions-template")
		steps = {s["id"]: s for s in gm.steps}
		without, fixed = gm.inputs["workflow_without_permissions"], gm.inputs["workflow_with_permissions"]
		self.assertEqual(fixed.replace("permissions:\n  contents: read\n", ""), without)
		self.assertNotEqual(fixed, without)
		for step_id, value, state, save in (("s10", "workflow_without_permissions", "invalid", "disabled"), ("s14", "workflow_with_permissions", "valid", "enabled")):
			step = steps[step_id]
			self.assertEqual((step["action"], step["target"], step["value"]), ("insert", "tpl.workflow-input", f"{{{{ inputs.{value} }}}}"))
			self.assertIn({"assert": "attribute", "target": "tpl.validation", "name": "data-pae-state", "op": "equals", "value": state}, step["expect"])
			self.assertIn({"assert": save, "target": "tpl.save"}, step["expect"])
		self.assertEqual(gm.inputs["permissions_path"], "github_actions_template.workflow.permissions")
		self.assertIn({"assert": "text_contains", "target": "tpl.validation", "value": "{{ inputs.permissions_path }}"}, steps["s10"]["expect"])
		# The fixture id of the Invalid Template (gui-fixtures/fixtures.ts) is the one the map observes.
		fixtures = (REPO / "tools/primitive-app-editor/gui-fixtures/fixtures.ts").read_text(encoding="utf-8")
		invalid_id = re.search(r"INVALID_GITHUB_ACTIONS_TEMPLATE_ID = '([^']+)'", fixtures).group(1)
		self.assertEqual((gm.inputs["invalid_key"], gm.inputs["invalid_node"]), (f"user:{invalid_id}", f"{invalid_id} Invalid"))
		for target in ("tpl.save", "tpl.duplicate", "tpl.fields"):
			self.assertIn({"assert": "absent", "target": target}, steps["s21"]["expect"])
		for key, count in (("builtin_key", 1), ("new_key", 1), ("invalid_key", 0)):
			self.assertIn({"assert": "count", "target": "scaffold.candidate", "item": {"identity": f"{{{{ inputs.{key} }}}}"}, "op": "eq", "value": count}, steps["s22"]["expect"])

	def test_github_actions_scaffold_refuses_a_collision_without_a_sequenced_name(self):
		"""GitHub Actions Template.md §6.2: after the Scaffold the same name is a collision (file name / target unchanged), and
		'../x.yml' is rejected; the action is disabled in both."""
		gm = self.load("cp.build.github-actions-scaffold")
		self.assertEqual(gm.preconditions["profile"], "clean")
		steps = {s["id"]: s for s in gm.steps}
		target = {"assert": "text_equals", "target": "scaffold-target", "value": "{{ inputs.workflow_target }}"}
		file_name = {"assert": "text_equals", "target": "file-name", "source": "input_value", "value": "{{ inputs.workflow_file }}"}
		for step_id in ("s04", "s06"):
			self.assertIn(target, steps[step_id]["expect"])
			self.assertIn(file_name, steps[step_id]["expect"])
		self.assertEqual(gm.inputs["workflow_target"], ".github/workflows/directory-tree-projection.yml")
		self.assertIn({"assert": "count", "target": "build-log.error", "op": "eq", "value": 0}, steps["s05"]["expect"])
		self.assertEqual(gm.inputs["escaping_file"], "../x.yml")
		for step_id, reason in (("s06", "collision"), ("s11", "escaping_reason")):
			self.assertIn({"assert": "attribute", "target": "validation", "name": "data-pae-state", "op": "equals", "value": "invalid"}, steps[step_id]["expect"])
			self.assertIn({"assert": "text_contains", "target": "diagnostic", "value": f"{{{{ inputs.{reason} }}}}"}, steps[step_id]["expect"])
			self.assertIn({"assert": "disabled", "target": "action"}, steps[step_id]["expect"])
		# Only one Scaffold runs.
		self.assertEqual([s["id"] for s in gm.steps if s.get("target") == "action"], ["s05"])

	def test_registry_json_import_follows_the_context_menu_dialog_notification_flow(self):
		"""Editor UI.md §9 Registry JSON Import: invalid file rejected without a partial registration, valid file imported with
		the counts confirmed, the same file rejected again; Context Menu / Dialog / Notification are Code OSS UI (no Marker)."""
		gm = self.load("cp.registry.json-import")
		self.assertEqual(gm.writes, "working-directory")
		self.assertEqual(gm.markers["menu.import"], {"kind": "role", "value": "menuitem:Import into Registry"})
		for alias in ("dialog.message", "dialog.detail", "toast.message", "toast.error", "toast.info"):
			self.assertEqual(gm.markers[alias]["kind"], "css", alias)
			self.assertTrue(gm.markers[alias].get("justification"), alias)
		steps = {s["id"]: s for s in gm.steps}
		# Every Import: clear notifications -> context_click a file -> menu item -> Dialog -> Enter.
		for clear, menu, click, confirm, file_alias in (("s04", "s05", "s06", "s07", "explorer.invalid-file"),
				("s10", "s11", "s12", "s13", "explorer.import-file"), ("s20", "s21", "s22", "s23", "explorer.import-file")):
			self.assertEqual((steps[clear]["action"], steps[clear]["value"]), ("command", "Notifications: Clear All Notifications"))
			self.assertEqual((steps[menu]["action"], steps[menu]["target"]), ("context_click", file_alias))
			self.assertEqual((steps[click]["action"], steps[click]["target"]), ("click", "menu.import"))
			self.assertEqual((steps[confirm]["action"], steps[confirm]["value"]), ("press", "Enter"))
			self.assertIn({"assert": "absent", "target": "dialog.message"}, steps[confirm]["expect"])
		self.assertEqual(gm.inputs["invalid_position"], "table_registry[0].columns[1]: ")
		self.assertIn({"assert": "count", "target": "toast.error", "op": "eq", "value": 1}, steps["s07"]["expect"])
		self.assertIn({"assert": "text_contains", "target": "dialog.detail", "value": "{{ inputs.valid_counts }}"}, steps["s12"]["expect"])
		self.assertEqual(gm.inputs["valid_counts"], "Tables: 2, Enums: 1, Relations: 1.")
		self.assertIn({"assert": "count", "target": "toast.info", "op": "eq", "value": 1}, steps["s13"]["expect"])
		self.assertIn({"assert": "count", "target": "toast.error", "op": "eq", "value": 1}, steps["s23"]["expect"])
		# Nothing of the invalid file is registered, not even its valid enum (s08).
		for label in ("{{ inputs.invalid_table_label }}", "{{ inputs.invalid_enum_label }}"):
			self.assertIn({"assert": "count", "target": "node.registry", "item": {"text": label}, "op": "eq", "value": 0}, steps["s08"]["expect"])
		# Table 'task' is Selected after the Import; its columns are in the file order (first / middle / last, no DOM index).
		self.assertIn({"assert": "attribute", "target": "node.registry", "item": {"identity": "{{ inputs.table_task }}"}, "name": "aria-selected", "op": "equals", "value": "true"}, steps["s14"]["expect"])
		self.assertEqual([(e["assert"], e["target"]) for e in steps["s16"]["expect"]], [("disabled", "move.title.up"), ("enabled", "move.title.down")])
		self.assertEqual([(e["assert"], e["target"]) for e in steps["s17"]["expect"]], [("enabled", "move.priority.up"), ("enabled", "move.priority.down")])
		self.assertEqual([(e["assert"], e["target"]) for e in steps["s18"]["expect"]], [("enabled", "move.owner.up"), ("disabled", "move.owner.down")])
		# The registered definitions stay once each after the repeated Import (s24).
		for name in ("table_task", "table_owner", "enum_priority", "relation_task_owner"):
			self.assertIn({"assert": "count", "target": "node.registry", "item": {"identity": f"{{{{ inputs.{name} }}}}"}, "op": "eq", "value": 1}, steps["s24"]["expect"])

	def test_enum_value_display_observes_label_and_value_as_separate_elements(self):
		"""Editor UI.md §9 Enum (editor.registry-editor-enum-value-display): label and value are resolved as their own
		elements by the enum value Item Identity, never as the concatenated word."""
		gm = self.load("cp.registry.enum-value-display")
		self.assertIsNone(gm.writes)
		self.assertEqual(gm.markers["registry.enum-value.label"]["value"], "editor.registry.enum-value.label")
		self.assertEqual(gm.markers["registry.enum-value.value"]["value"], "editor.registry.enum-value.value")
		s03 = next(s for s in gm.steps if s["id"] == "s03")
		warrior = {"identity": "{{ inputs.value_warrior }}"}
		self.assertIn({"assert": "text_equals", "target": "registry.enum-value.label", "item": warrior, "value": "{{ inputs.label_warrior }}"}, s03["expect"])
		self.assertIn({"assert": "text_equals", "target": "registry.enum-value.value", "item": warrior, "value": "{{ inputs.value_warrior }}"}, s03["expect"])
		self.assertEqual(gm.inputs["concatenated"], "Warriorwarrior")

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

	def _registry_new_is_reached_by_hovering_its_group(self, checkpoint_id: str, new_alias: str, hover_id: str, click_id: str):
		gm = self.load(checkpoint_id)
		ids = [s["id"] for s in gm.steps]
		hover = gm.steps[ids.index(hover_id)]
		self.assertEqual(ids.index(hover_id) + 1, ids.index(click_id))
		self.assertEqual(ids[ids.index(hover_id) - 1], "s01")
		self.assertEqual((hover["action"], hover["target"], hover["item"]), ("hover", "group.registry", {"text": "Table"}))
		self.assertEqual(gm.markers["group.registry"], {"kind": "marker", "value": "sidebar.group", "within": "view.registry"})
		self.assertEqual(gm.markers[new_alias], {"kind": "role", "value": "button:New Table", "within": "view.registry"})
		self.assertEqual(gm.steps[ids.index(click_id)]["target"], new_alias)
		# The role locator of New <Group> resolves visible elements only: it is never evaluated before the hover step.
		for step in gm.steps[: ids.index(hover_id)]:
			self.assertNotIn(new_alias, [e["target"] for e in step.get("expect") or []], step["id"])
		self.assertIn({"assert": "count", "target": "registry.new", "op": "eq", "value": 4}, gm.steps[0]["expect"])

	def test_registry_new_table_is_operated_after_hovering_the_table_group(self):
		"""tooling.gui-maps-conformance: New <Group> is shown on Group row hover / focus-within (Editor UI.md §9)."""
		self._registry_new_is_reached_by_hovering_its_group("cp.registry.definition-edit", "new.table", "s01b", "s02")
		gm = self.load("cp.registry.definition-edit")
		self.assertIn({"assert": "visible", "target": "new.table"}, gm.steps[1]["expect"])
		self._registry_new_is_reached_by_hovering_its_group("cp.completion.authoring-flow", "registry.new-table", "s01b", "s02")

	def test_code_editor_tab_is_identified_as_the_preview_tab_without_pinning(self):
		"""tooling.gui-maps-reverification-conformance: Code OSS pin does not recompute the tab aria-label, so
		cp.editor.surfaces-content identifies the Code Editor tab by its preview accessible name and s09 does not pin."""
		gm = self.load("cp.editor.surfaces-content")
		s09 = next(s for s in gm.steps if s["id"] == "s09")
		self.assertEqual(s09["action"], "wait")
		self.assertNotIn("target", s09)
		self.assertEqual(gm.markers["tab.code-editor"], {"kind": "role", "value": "tab:player.ts, preview", "within": "editor"})
		self.assertNotIn("tab.code-editor-preview", gm.markers)
		self.assertEqual(
			[(e["assert"], e["target"], e["op"], e["value"]) for e in s09["expect"]],
			[("count", "tab.code-editor", "eq", 1), ("count", "tab.debug-viewer", "eq", 1), ("count", "tab.function-graph", "eq", 1)],
		)
		# No step operates on an editor tab (the pin by tab double click is removed).
		self.assertEqual([s["id"] for s in gm.steps if str(s.get("target", "")).startswith("tab.")], [])

	def test_export_checklists_includes_the_binding_target_row_before_validating(self):
		"""tooling.gui-maps-reverification-conformance: player 'Row 2' (Function Binding B2 target) is included again
		(s06b) before s07 validates with the built-in Template (App Editer.md §31 Runtime Address Validate)."""
		gm = self.load("cp.build.export-checklists")
		ids = [s["id"] for s in gm.steps]
		self.assertEqual(ids[ids.index("s05") : ids.index("s07") + 1], ["s05", "s06", "s06b", "s07"])
		s05, s06b, s07 = (gm.steps[ids.index(i)] for i in ("s05", "s06b", "s07"))
		row2 = {"identity": "{{ inputs.player_row_2 }}"}
		for step in (s05, s06b):
			self.assertEqual((step["action"], step["target"], step["item"]), ("click", "rows.toggle", row2))
		self.assertEqual(
			s06b["expect"],
			[{"assert": "attribute", "target": "rows.state", "item": row2, "name": "data-pae-state", "op": "equals", "value": "Included"}],
		)
		self.assertIn({"assert": "attribute", "target": "rows.state", "item": row2, "name": "data-pae-state", "op": "equals", "value": "Excluded"}, s05["expect"])
		self.assertEqual((s07["action"], s07["target"]), ("select", "template"))
		self.assertIn({"assert": "attribute", "target": "validation", "name": "data-pae-state", "op": "equals", "value": "valid"}, s07["expect"])

	def test_project_switch_inserts_the_path_and_waits_for_the_folder_listing(self):
		"""tooling.gui-maps-reverification-conformance: s10 inserts the path as one input event and s10b observes the
		seeded-project-b listing (its folder 'assets') before s11 presses Enter; no fixed wait."""
		gm = self.load("cp.workbench.project-switch")
		ids = [s["id"] for s in gm.steps]
		self.assertEqual(ids[ids.index("s10") : ids.index("s11") + 1], ["s10", "s10b", "s11"])
		s10, s10b = gm.steps[ids.index("s10")], gm.steps[ids.index("s10b")]
		path = "{{ fixtures.seeded-project-b }}/"
		self.assertEqual((s10["action"], s10["target"], s10["value"]), ("insert", "quick-input", path))
		self.assertEqual(s10["expect"], [{"assert": "text_equals", "target": "quick-input", "source": "input_value", "value": path}])
		self.assertEqual(s10b["action"], "wait")
		self.assertNotIn("target", s10b)
		self.assertNotIn("timeout_ms", s10b)
		self.assertEqual(s10b["expect"], [{"assert": "count", "target": "open-folder.entry-assets", "op": "eq", "value": 1}])
		self.assertEqual(gm.markers["open-folder.entry-assets"], {"kind": "role", "value": "option:assets", "within": "quick-input.widget"})
		widget = gm.markers["quick-input.widget"]
		self.assertEqual((widget["kind"], widget["value"]), ("css", ".quick-input-widget"))
		self.assertTrue(widget.get("justification"))
		self.assertNotIn("type", [s["action"] for s in gm.steps])
		header = (HERE / "maps/cp.workbench.project-switch.yaml").read_text(encoding="utf-8").split("gui_map:", 1)[0]
		self.assertNotIn("same keystrokes", header)


	def test_command_values_are_exact_command_palette_labels(self):
		"""§9 Action command runs the one Command Palette entry whose label equals value (tooling.gui-maps-step4-conformance):
		every command value of every shipped GUI Map is one of the labels confirmed against the en Command Palette."""
		values = set()
		for entry in gui_map.load_directory(MAPS, set(bundle_statuses(REAL_ROADMAP.read_text(encoding="utf-8")))):
			self.assertIsNotNone(entry.gui_map, entry.problems)
			values |= {s["value"] for s in entry.gui_map.steps if s["action"] == "command"}
		self.assertEqual(values, COMMAND_PALETTE_LABELS)
		for checkpoint_id, step_ids in (("cp.registry.table-namespace", ["s11", "s12"]), ("cp.build.export-checklists", ["s13"])):
			gm = self.load(checkpoint_id)
			self.assertEqual([s["value"] for s in gm.steps if s["id"] in step_ids], ["View: Close Editor"] * len(step_ids))

	def test_relation_identity_s21_matches_relations_in_the_registry_view(self):
		"""App Editer.md §39 Side Bar: Relations are listed in the Registry view (the Data view shows Physical Table / Raw Data)."""
		gm = self.load("cp.registry.relation-identity")
		s21 = next(s for s in gm.steps if s["id"] == "s21")
		self.assertEqual((s21["action"], s21["value"]), ("command", "View: Show Registry"))
		self.assertEqual(s21["expect"], [
			{"assert": "visible", "target": "view.registry"},
			{"assert": "text_contains", "target": "node.registry", "item": {"identity": "{{ captures.new_relation }}"}, "value": "{{ inputs.relation_label }}"},
			{"assert": "text_contains", "target": "node.registry", "item": {"identity": "{{ inputs.account_ref }}"}, "value": "{{ inputs.account_ref_label }}"},
		])
		self.assertEqual(gm.markers["node.registry"], {"kind": "marker", "value": "sidebar.node", "within": "view.registry"})
		self.assertNotIn("node.data", gm.markers)

	def test_views_s01_expects_the_working_directory_and_its_program_groups(self):
		"""workbench.app-explorer-programs: functions / scripts Groups are shown under the Working Directory even when empty."""
		gm = self.load("cp.workbench.views")
		s01 = next(s for s in gm.steps if s["id"] == "s01")
		self.assertEqual(gm.inputs["working_directory"], fixture_name(gm.preconditions.get("workspace")))
		self.assertEqual(s01["expect"][2:], [
			{"assert": "count", "target": "group.explorer", "item": {"text": "{{ inputs.working_directory }}"}, "op": "eq", "value": 1},
			{"assert": "count", "target": "group.explorer", "item": {"text": "functions"}, "op": "eq", "value": 1},
			{"assert": "count", "target": "group.explorer", "item": {"text": "scripts"}, "op": "eq", "value": 1},
			{"assert": "count", "target": "group.explorer", "op": "eq", "value": 3},
		])

	def test_value_display_compares_the_normalized_datetime_local_value(self):
		"""HTML datetime-local value normalization: zero seconds are omitted (2026-11-01T09:00); comparisons stay exact."""
		gm = self.load("cp.data.value-display")
		values = {s["id"]: [e["value"] for e in s.get("expect") or [] if e.get("source") == "input_value" and e["item"]["identity"] == "{{ inputs.col_joined_at }}"]
				  for s in gm.steps}
		self.assertEqual({k: v for k, v in values.items() if v}, {"s03": ["2026-11-01T09:00"], "s06": ["2026-12-01T10:00"], "s07": ["2026-12-01T10:00"]})
		for step in gm.steps:
			for e in step.get("expect") or []:
				if e.get("source") == "input_value":
					self.assertEqual(e["assert"], "text_equals", step["id"])
		header = (MAPS / "cp.data.value-display.yaml").read_text(encoding="utf-8").split("gui_map:", 1)[0]
		self.assertNotIn("'YYYY-MM-DDTHH:mm:ss'", header)

	def test_value_display_moves_past_the_year_segment_explicitly(self):
		"""The datetime-local year segment does not advance after 4 digits (tooling.gui-maps-value-display-segment): s05 presses
		ArrowRight after the year to reach the hour segment; the date Control (year last) needs no move."""
		gm = self.load("cp.data.value-display")
		ids = [s["id"] for s in gm.steps]
		def presses(first, last):
			return [s["value"] for s in gm.steps[ids.index(first) + 1:ids.index(last)] if s["action"] == "press"]
		self.assertEqual((gm.steps[ids.index("s04")]["action"], presses("s04", "s06")), (
			"focus", ["1", "2", "0", "1", "2", "0", "2", "6", "ArrowRight", "1", "0", "0", "0", "0", "0", "A"]))
		self.assertEqual((gm.steps[ids.index("s08")]["action"], presses("s08", "s10")), ("focus", ["1", "2", "3", "1", "1", "9", "9", "9"]))
		self.assertEqual([gm.steps[ids.index(i)]["value"] for i in ("s06", "s10")], ["Tab", "Tab"])

	def test_save_pointer_states_the_edit_value_commit_contract(self):
		"""Editor UI.md §6 Edit Value Commit (editor.inspector-input-commit): header comment only; steps are unchanged."""
		gm = self.load("cp.inspector.save-pointer")
		header = (MAPS / "cp.inspector.save-pointer.yaml").read_text(encoding="utf-8").split("gui_map:", 1)[0]
		self.assertIn("Edit Value Commit", header)
		self.assertNotIn("presupposes no fix Bundle", header)
		self.assertEqual([s["id"] for s in gm.steps if s["action"] == "click"][-1], "s07")

	def test_export_checklists_s14_expects_the_kept_empty_output_path(self):
		"""tooling.gui-maps-reverification-b3aee53 F-2 (App Editer.md §31 Build Configuration Persistence): the Output Path
		emptied in s10-s11 is kept by the Service, so the re-opened Surface (s14) shows it empty and stays invalid."""
		gm = self.load("cp.build.export-checklists")
		ids = [s["id"] for s in gm.steps]
		self.assertEqual(ids[ids.index("s11"):], ["s11", "s12", "s13", "s14"])
		s14 = gm.steps[ids.index("s14")]
		self.assertEqual((s14["action"], s14["target"], s14["item"]), ("click", "node.build", {"text": "Build / Export Configuration"}))
		self.assertEqual(s14["expect"], [
			{"assert": "visible", "target": "surface"},
			{"assert": "text_equals", "target": "host", "source": "input_value", "value": "{{ inputs.changed_host }}"},
			{"assert": "text_equals", "target": "template", "source": "input_value", "value": "{{ inputs.builtin_template_id }}"},
			{"assert": "text_equals", "target": "output-path", "source": "input_value", "value": ""},
			{"assert": "attribute", "target": "validation", "name": "data-pae-state", "op": "equals", "value": "invalid"},
			{"assert": "disabled", "target": "action"},
		])
		# s14 states the same invalid consequence as s11 (empty Output Path).
		s11 = gm.steps[ids.index("s11")]
		for e in s14["expect"][3:]:
			self.assertIn(e, s11["expect"])
		self.assertIn("Output Path", s14["report"]["summary"])
		header = (MAPS / "cp.build.export-checklists.yaml").read_text(encoding="utf-8").split("gui_map:", 1)[0]
		self.assertNotIn("back to its default (build/output)", header)
		self.assertIn("Build Configuration Persistence", header)

	def test_export_selection_persistence_waits_for_the_new_editor_before_the_command(self):
		"""tooling.gui-maps-reverification-b3aee53 F-3 (§9 command の Command Palette 確認): Code OSS opens scripts/extra.ts
		asynchronously in a pinned Editor and focuses it; s07b observes that before the s08 command, without a fixed wait."""
		gm = self.load("cp.build.export-selection-persistence")
		ids = [s["id"] for s in gm.steps]
		self.assertEqual(ids[ids.index("s07"):ids.index("s08") + 1], ["s07", "s07b", "s08"])
		self.assertEqual(len(ids), len(set(ids)))
		s07, s07b, s08 = (gm.steps[ids.index(i)] for i in ("s07", "s07b", "s08"))
		self.assertEqual((s07["action"], s07["value"], s07["expect"]), ("press", "Enter", [{"assert": "absent", "target": "explorer.input"}]))
		self.assertEqual((s08["action"], s08["value"], s08["expect"]), ("command", "View: Show Build", [{"assert": "visible", "target": "view.build"}]))
		self.assertEqual(s07b["action"], "wait")
		self.assertNotIn("target", s07b)
		self.assertNotIn("value", s07b)
		self.assertEqual(s07b["expect"], [
			{"assert": "visible", "target": "tab.extra"},
			{"assert": "attribute", "target": "tab.extra", "name": "aria-selected", "op": "equals", "value": "true"},
			{"assert": "focused", "target": "code-editor.extra"},
		])
		self.assertEqual(gm.markers["tab.extra"], {"kind": "role", "value": "tab:extra.ts", "within": "editor"})
		editor = gm.markers["code-editor.extra"]
		self.assertEqual((editor["kind"], editor["value"], editor["within"]), ("css", '.monaco-editor[data-uri$="/scripts/extra.ts"]', "editor"))
		self.assertTrue(editor["justification"].strip())
		header = (MAPS / "cp.build.export-selection-persistence.yaml").read_text(encoding="utf-8").split("gui_map:", 1)[0]
		self.assertIn("s07b", header)

	def test_deploy_template_registrar_requires_the_inspector_configuration_sync(self):
		"""tooling.gui-maps-reverification-b3aee53 F-1 (Deploy Configuration.md §4 Inspector Selection Sync): the §17 design and
		the GUI Map add build.deploy-inspector-configuration-sync; the design / map bundle equality is checked above."""
		design = next(d for d in self.designed if d["id"] == "cp.build.deploy-template-registrar")
		self.assertIn("build.deploy-inspector-configuration-sync", design["bundles"])
		gm = self.load("cp.build.deploy-template-registrar")
		self.assertIn("build.deploy-inspector-configuration-sync", gm.bundles)
		self.assertIn("build.deploy-inspector-configuration-sync", [r["bundle"] for r in gm.require])
		self.assertEqual(sorted(gm.bundles), sorted(design["bundles"]))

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
