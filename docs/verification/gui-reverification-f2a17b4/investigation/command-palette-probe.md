# Command Palette probe: `View: Close Editor` (cp.registry.table-namespace s11 / s12)

Investigation only. It ran outside the two Regression Runs, on a separate Workbench (CDP port 9234), a scratch profile
and a scratch Fixture (generated with `generate.ts --plan` from a scratch Fixture Plan). Repository roadmap.yaml, GUI Maps
and Run Artifacts were not used or changed by the probe.

## 1. GUI Map copy with screenshot steps (`table-namespace-probe/`)

`probe-map.yaml` is a scratch copy of `cp.registry.table-namespace` up to s11, with a `screenshot` step after s02 / s05 /
s06 / s07 / s08 / s10 / s11 (no other change). It was run with the GUI Debug Tool window (Regression Run, `--roadmap`
scratch copy, `--artifacts` scratch, `--fixtures` scratch). Result: passed (s12 / s13 are not in the copy).

- `ps08.png`: three tabs are open (`table_1 Registry Editor`, `table_1 Data Editor` (Data Grid), `table_1 Data Editor`
  (Physical Table)), as the GUI Map comment presupposes.
- `ps11.png` (after s11, the first `View: Close Editor`): no editor is open. The fading Command Palette shows the query
  `View: Close Editor` with **`View: Close All Editor Groups`** as the first (focused) entry and `View: Close Editor` 4th.

## 2. Command Palette ranking (read only, Escape after reading; no command executed)

F1, then `keyboard.type("View: Close Editor")` (as the Tool's `command` action does), then the Quick Input DOM was read:

```text
type-immediate: input '>View: Close Editor', focused 'View: Close All Editor Groups, Control+K Control+Shift+W, recently used'
type-wait 1.5s: input '>View: Close Editor', focused 'View: Close All Editor Groups, Control+K Control+Shift+W, recently used'
rows: 'View: Close All Editor Groups ... recently used', 'View: Close All Editors ... other commands',
      'View: Close All Editors in Group', 'View: Close Editor, Control+F4'
```

The result is the same with and without waiting, so it is not an input race.

## 3. Why `Close All Editor Groups` is first

- `src/vs/platform/quickinput/browser/commandsQuickAccess.ts`: commands that were never used are sorted by label
  (`commandPickA.label.localeCompare(commandPickB.label)`), recently used commands first. `View: Close All Editor Groups`
  matches the words of `View: Close Editor` and sorts before it by label.
- The Tool's `command` action (`gui_debugger/driver.py`) is `F1` -> `keyboard.type(value)` -> `Enter`: it runs the
  focused (first) entry and does not check that its label equals `value`.
- Once executed, `workbench.action.closeAllGroups` is in the profile's command history (`commandPalette.mru.cache`) and
  stays first. `command-palette-mru.json` shows it in the Run #1 / Run #2 profiles; `workbench.action.closeActiveEditor`
  (`View: Close Editor`) is not there, i.e. every `View: Close Editor` step of the Runs executed Close All Editor Groups.
  (The probe profile was stopped forcibly, so its history was not flushed to disk.)
- `cp.build.export-checklists` s13 (`View: Close Editor`, the Build / Export tab being the only editor) passed in both
  Runs, but by the same mechanism it executed Close All Editor Groups; its expectations do not tell the two apart.
