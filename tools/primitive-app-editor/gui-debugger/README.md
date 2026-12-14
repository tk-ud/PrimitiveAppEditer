# GUI Debug Tool (tooling.gui-debugger)

Roadmap Driven GUI verification for the running Primitive App Editor. Specification: `docs/primitive-app-editor/GUI Debug Tool.md`.

Development tooling only: it never imports `src/vs` or `tools/primitive-app-editor/roadmap-mcp`, never calls AI / the roadmap Agent Tool,
never changes Bundle `status` / `evidence` / `remaining`, and writes only `diagnostics.gui_debug.records` of `roadmap.yaml`.

## Layout

| Path | Role |
| --- | --- |
| `gui_debugger/gui_map.py` | GUI Map YAML loader / validator (§9) |
| `gui_debugger/applicability.py` | Checkpoint `runnable` / `not_applicable` from Bundle status (§7) |
| `gui_debugger/expectations.py` | Expectation comparison and `{{ inputs.* }}` / `{{ captures.* }}` substitution (§9) |
| `gui_debugger/driver.py` | CDP attach (Python Playwright `connect_over_cdp`) and UI Marker resolver (§6 / §8) |
| `gui_debugger/workspace.py` | Per-Checkpoint Workspace: Fixture manifest / folder / Project Ready / profile checks (§17) |
| `gui_debugger/runner.py` | Run / Step / Pause / Stop / Retry engine and result kinds (§10 / §11) |
| `gui_debugger/diagnostics.py`, `roadmap_io.py` | Report + measured merge, write protocol (§12) |
| `gui_debugger/artifacts.py` | Run Artifacts under `.build/primitive-app-editor/gui-debug/runs/<run id>/` (§13) |
| `gui_debugger/app.py`, `cli.py` | PySide6 window; CLI only carries launch settings (§5) |
| `maps/` | GUI Map YAML, one Checkpoint per file named `<checkpoint id>.yaml` |

## Setup and launch

```text
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

Start the Primitive App Editor with a localhost CDP port and a fixed locale, then start the Tool from the integrated terminal:

```text
scripts/code.sh --remote-debugging-port=9222 --locale=en <disposable Working Directory fixture>
python -m gui_debugger --port 9222        # run from tools/primitive-app-editor/gui-debugger
```

`--host` accepts localhost addresses only. Checkpoint selection and Run / Step / Pause / Stop / Retry / Regression Run are operated in the Tool window.
Checkpoints that save Authoring Data must only be pointed at a disposable Working Directory (`preconditions.workspace`).

## Per-Checkpoint Workspace (§17)

Every Checkpoint runs on its own Fixture directory: `<fixtures>/<checkpoint id>/<fixture>` (`<fixtures>/<checkpoint id>/<fixture>+<profile>`
when `preconditions.profile` is set). A directory is never shared between Checkpoints nor reused from an earlier Run (the Tool refuses a
directory it already ran a Checkpoint on in this session), so each Checkpoint opens a different folder, the Workbench window reloads and no
write (unsaved rows, Build Output) or window session state (Selection, Deploy Selection, Build / Runtime status) of an earlier Checkpoint
carries over. Only the profile user-data-dir `<fixtures>/<fixture>+<profile>.user-data` is shared (it is fixed at Workbench start).

Before the first step of every Checkpoint whose `preconditions.workspace` is `fixture:<name>[ <free text>]`, the Tool

1. reads the Checkpoint's `fixture.manifest.json` and requires `generator: tooling.gui-fixtures`, `fixture: <name>`,
   `checkpoint: <checkpoint id>` (and `profile.name: <profile>`); every `{{ fixtures.<other> }}` directory the steps use
   (`<fixtures>/<checkpoint id>/<other>`) is checked the same way,
2. for `preconditions.profile`, requires the connected Workbench user-data-dir to be `<fixtures>/<fixture>+<profile>.user-data`,
3. opens the directory through the Workbench GUI when another folder is open (Command Palette `File: Open Folder...` -> path -> Enter),
   re-establishes the CDP connection after the window reload and requires the Workbench to have exactly that folder open,
4. waits for the Status Bar entry `status.primitiveAppEditor.project` to read `Project: Ready` (en; pin `preconditions.locale: en`).

Any failed condition is `precondition_failed` (no step runs, no diagnostics; the reason is in the Tool Detail and `run.jsonl`
`workspace_precondition`). A lost CDP connection during the reconnect is `connection_error`. The opened folder and user-data-dir are read from
the window configuration the sandbox preload exposes (`globalThis.vscode.context.configuration()`), read only.

Unsaved editors left by the previous Checkpoint (only with `--fixtures`, right before the next Checkpoint's Open Folder): when the
Code OSS Editor tabs show dirty editors, the Tool first records `run.jsonl` `workspace_isolation` (`result: detected`, the
Working Directory relative `dirty_editors`) and `screenshots/<previous checkpoint>/isolation-dirty.png`, after the previous
Checkpoint's result, diagnostics and `result.yaml` entry are final. Only when the connected folder is the Fixture Working Directory
this Tool session ran the previous Checkpoint on (`<fixtures>/<previous checkpoint>/...`, manifest `generator: tooling.gui-fixtures`,
`checkpoint: <previous checkpoint>`) and every dirty resource is a file inside it, each editor is closed without saving: its tab is
resolved by its resource label (never by position), made the active editor and `View: Revert and Close Editor` is run through the
confirmed Command Palette. The Tool then observes that no dirty editor remains (`result: isolated`). Untitled / outside-fixture
editors, an unresolvable tab or remaining dirty editors are kept and the next Checkpoint is `precondition_failed`
(`workspace isolation failed: ...`, `result: failed` with the cause); the Regression Run continues. No save command is run and no
Code OSS setting is required.

A write Checkpoint declares `checkpoint.writes: working-directory | profile` (the §17 Checkpoint Coverage `writes` value) and is loadable only
with a `fixture:<name>` workspace (`writes: profile` also needs `preconditions.profile: clean | invalid-template`). It runs only with `--fixtures`.
Without `--fixtures`, a Checkpoint without `writes` keeps the single-fixture operation (the operator opened the fixture before the run).

`{{ fixtures.<name> }}` in a step / expectation value resolves to the running Checkpoint's own `<fixtures>/<checkpoint id>/<name>`
(`cp.workbench.project-switch` types `{{ fixtures.seeded-project-b }}/` into the Open Folder dialog). Without `--fixtures` it cannot be
resolved and the Checkpoint is `precondition_failed`.

Write the Fixture Plan of the GUI Maps (no Tool window, no CDP), build it into a new root with the Fixture Generator (the Tool never creates
or copies a Working Directory), then start the Workbench with the Code OSS simple Open Folder dialog (the native OS dialog cannot be
operated over CDP) and without the workspace trust prompt. Generate a new root for every Regression Run:

```text
python -m gui_debugger --fixture-plan <plan.json>
node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts --plan <plan.json> <fixtures>
# <fixtures>/<fixture>+<profile>.user-data/User/settings.json: { "files.simpleDialog.enable": true, "window.dialogStyle": "custom" }
scripts/code.sh --remote-debugging-port=9222 --locale=en --disable-workspace-trust --skip-welcome \
    [--user-data-dir <fixtures>/<fixture>+<profile>.user-data] <fixtures>/<first checkpoint id>/<fixture>
python -m gui_debugger --port 9222 --fixtures <fixtures>
```

The Open Folder keystrokes and the reload / reconnect are covered against a stand-in page only (`tests/test_workspace_driver.py`); the real
Workbench behavior is observed by the GUI Map Checkpoints (README.md GUI Verification Cycle).

### Window Reload Step / Step Error (GUI Debug Tool.md §10)

A step whose action reloads the Workbench window mid-Checkpoint (Open Folder in a window that already has a folder, e.g.
`cp.workbench.project-switch` s11) declares `reloads: true` (boolean). The Runner records the current document
(`performance.timeOrigin`, read only), performs the action, waits for the navigation away from that document within
`--workspace-timeout-ms` and re-establishes the CDP connection / Workbench page selection with the same reconnect as the
Per-Checkpoint Workspace switch; only then are the step's expectations evaluated. No navigation is the step's `operation_error`
(expectations are never evaluated on the pre-reload page); a failed reconnect is `connection_error`.

Any other Driver Error while resolving / operating / evaluating a step (detached, not interactable, execution context destroyed
by an undeclared navigation) is that step's `operation_error` with screenshot and diagnostics. It never leaves the Checkpoint, so
a Regression Run finishes every Checkpoint and writes `result.yaml`. Covered by `tests/test_step_reload.py` (scripted driver) and
`tests/test_step_reload_driver.py` (stand-in page, NOT the real Workbench).

## Tests (GUI-independent parts need only PyYAML)

```text
python -m unittest discover -s tests -t .
```

`test_playwright_driver.py` (needs Playwright + a Chromium binary), `test_app_smoke.py` (needs PySide6) and the roadmap Agent Tool interop
test (needs `node` and a compiled `tools/primitive-app-editor/roadmap-mcp/out`) skip themselves when their prerequisite is absent.

## Locator conventions (implemented subset of §8)

- `part` / `view` / `status`: DOM `id`. `marker`: `data-pae-marker`. `role`: `"<role>:<accessible name>"`, requires `preconditions.locale`. `css`: requires `justification`.
- `item.identity` is an exact match of the **target element's own** `data-pae-item`; `item.text` is an exact match of whitespace-normalized text.
  A text-only match with two or more candidates is `marker_ambiguous`; no candidate is ever chosen by position.

## Decisions (GUI Debug Tool.md §16)

- Python 3, PyYAML (parsing), Python Playwright sync API (adopted: `connect_over_cdp` works against a Chromium CDP endpoint, see test), PySide6 (adopted for the Tool window).
- `tools/` is outside the repository hygiene filters (`build/filters.ts` `all`), so `.py` / `.yaml` here are not subject to the indentation / copyright filters.
- CI runs the GUI-independent tests (`.github/workflows/gui-debugger.yml`).
