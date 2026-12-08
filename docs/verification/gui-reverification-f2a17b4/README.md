# GUI再検証 Step 4 報告 (f2a17b46d2b、全110 Bundle implemented後)

GUI Verification Cycle Step 4 (gui_verification) の再実行結果。README.md GUI Verification Cycle / GUI Debug Tool.md §10〜§13 / §17 に従い、
既存のGUI Debug ToolとFixture Generatorで、実際のPrimitive App Editor Workbenchに対してRegression Runを2回実行した。

本報告は検証結果の記録のみを行う。Step 5 (Owner判断)、修正実装、Step 6 (Application制作再検証) へは移行しない。

## 1. 対象

| 項目 | 値 |
| --- | --- |
| 対象commit | `f2a17b46d2bb1cfdcc94d12639762b421b47f380` (main、PR #256 マージ) |
| Bundle | 110件、全件 `implemented` (roadmap.yaml `section[].bundle[]`、実行前に解析して確認) |
| GUI Map | 31件 (`tools/primitive-app-editor/gui-debugger/maps/`)、全件 `regression: true`、全件 runnable |
| 既存diagnostics | 17件 (resolved 10 / wontfix 7、open 0、planned 0) |

確認した資料 (この順): `README.md`、`docs/primitive-app-editor/roadmap.yaml`、`docs/primitive-app-editor/GUI Debug Tool.md`、
`tools/primitive-app-editor/gui-debugger/README.md`、GUI Map 31件。

GUI Map 31件の内訳: 前回再検証 (5e0a1efdb3a) の既存21件 + 今回追加10件
(function.declaration-registration / registry.table-namespace / registry.relation-identity / data.uuid-column-input /
registry.column-unique-array / data.value-display / workbench.tab-title-rename / inspector.registry-name-validation /
inspector.save-pointer / workbench.app-explorer-programs)。

Function Catalog全32種類は既存の統合テスト (`function.catalog-integration` 等) の責務とし、本検証ではCheckpointを追加していない。

## 2. 実行環境・起動条件

- OS: Windows 10 Home (19045)、host time zone `Tokyo Standard Time`
- Node.js v24.18.0 (Fixture Generator) / Python 3.12.0、PySide6 6.8.1、Playwright 1.49.1 (GUI Debug Tool、TOOL_VERSION 1.0.0) / Electron 43.7.3
- Build: `npm run transpile-client` (exit 0、`environment/transpile.log`)、dev起動 `scripts\code.bat` (workbench-dev.html)。packaged buildは対象外
- Workbench起動引数 (GUI Debug Tool.md §17 Workbench起動前提):
  `--remote-debugging-port=<port> --locale=en --disable-workspace-trust --skip-welcome --user-data-dir <root>/<fixture>+<profile>.user-data --extensions-dir <root>/extensions-<a|b> <初回Fixture>`
- 各profileの `User/settings.json` に `files.simpleDialog.enable: true` / `window.dialogStyle: "custom"` を追記
  (Fixture Generatorが書いた `primitiveAppEditor.timestamp.timeZone: "Asia/Tokyo"` は保持。`automation/profile_settings.py`)
- Fixture Plan: `python -m gui_debugger --fixture-plan` → 32 fixture / 2 profile (`environment/plan.json`)
- Fixture root: Runごとに `generate.ts --plan` で新規生成 (`E:\tmp\pae-gui-reverify-f2a17b4-run1` / `-run2`、`environment/fixtures-generate-run*.log`)
- Tool操作: GUI Debug Tool window (`gui_debugger.app.MainWindow`) を起動し、toolbarのボタンと同じ `Worker.send` で Connect → Regression Run
  (または Checkpoint選択 → Run) を送る (`automation/drive_tool.py`)。Tool本体のコードは変更していない
- 他のWorkbenchは起動していない。Tool接続先は各Phaseの `127.0.0.1:<port>` のみ

### Profileの異なるCheckpointの実行 (Phase A / Phase B)

Fixture Planのprofileは2件で、`--user-data-dir` はWorkbench起動時にしか指定できない (§17 user-data-dir)。

| profile | Checkpoint |
| --- | --- |
| `empty-project+invalid-template.user-data` (invalid-template) | cp.build.deploy-template-registrar (`writes: profile`) |
| `seeded-project+timezone-tokyo.user-data` (timezone-tokyo) | cp.data.value-display |

このため各Runを2 Phaseで実行した。

- Phase A: invalid-template profileのWorkbenchで **Regression Run (全31 Checkpoint)**。cp.data.value-display は
  user-data-dir不一致の `precondition_failed` となる (Toolはprofile照合をFolder切替前に行うため、そのFixtureは開かれず未使用のまま)。
- Phase B: Phase AのWorkbenchを終了し、timezone-tokyo profileで新しいWorkbenchを起動して、cp.data.value-display を
  **単体Checkpoint Run** (Tool window: Checkpoint選択 → Run)。同じRunのFixture root内の未使用ディレクトリを使う。

cp.data.value-display の最終結果はPhase Bの結果とし、Phase Aの `precondition_failed` は成功にも最終結果にも数えない。

## 3. Run ID

| Run | Phase | Run ID | CDP port | 結果 |
| --- | --- | --- | --- | --- |
| #1 | A (Regression Run) | `run-20261208T122214318174Z` | 9230 | 26 passed / 4 failed / 1 precondition_failed (value-display) |
| #1 | B (value-display) | `run-20261208T123155324222Z` | 9231 | failed (s03) |
| #2 | A (Regression Run) | `run-20261208T123317899444Z` | 9232 | 26 passed / 4 failed / 1 precondition_failed (value-display) |
| #2 | B (value-display) | `run-20261208T124123934476Z` | 9233 | failed (s03) |

Run #2は新しいFixture root・新しいWorkbench (新しいprofile) で実行した独立Run。結果はRun #1とCheckpoint / step単位で一致した。

## 4. 結果件数

### Checkpoint (各Run、最終結果。Run #1・#2で同一)

| 結果 | 件数 |
| --- | --- |
| passed | 26 |
| failed | 5 (save-pointer / relation-identity / table-namespace / views / value-display) |
| not_applicable | 0 |
| precondition_failed | 0 (最終結果として。Phase Aのvalue-display 1件はPhase Bで実行) |
| connection_error | 0 |
| stopped (failure未発生) | 0 |
| 合計 | 31 |

### Step (各Run、最終結果。Run #1・#2で同一)

| 結果 | 件数 |
| --- | --- |
| passed | 412 |
| failed | 5 (operation_error 1 / marker_not_found 2 / expectation_failed 2) |
| 未実行 (pending: 失敗stepで当該Checkpointが停止) | 38 |
| 合計 | 455 |

- Retry: なし (両Runとも `failed_attempts` を持つstepは0件。Tool上でRetryを操作していない)
- Phase Bでstep失敗後はRetryせずStopした (§11「failure後のStop → 観測済みfailureを記録する」)。Tool上の表示は `Stopped -> failed`
- `workspace_precondition`: Phase A 31件 (problemはvalue-displayのuser-data-dir不一致1件のみ)、Phase B 1件 (problem null)
- Workspace切替 (`workspace_open` → `workspace_opened`): Phase A 29件 (31 − 起動時Fixture 1 − precondition_failed 1)
- `reloads: true` step (project-switch s11): `step_reload_start` / `step_reloaded` 各1件

### Checkpoint別 (passed / failed / 未実行 step)

| Checkpoint | steps | Run #1 | Run #2 | 失敗step |
| --- | --- | --- | --- | --- |
| cp.build.deploy-template-registrar | 23 | passed 23/0/0 | passed 23/0/0 | |
| cp.build.export-checklists | 15 | passed 15/0/0 | passed 15/0/0 | |
| cp.build.export-configuration | 5 | passed 5/0/0 | passed 5/0/0 | |
| cp.build.export-scaffold | 8 | passed 8/0/0 | passed 8/0/0 | |
| cp.completion.authoring-flow | 23 | passed 23/0/0 | passed 23/0/0 | |
| cp.data.grid-selection | 7 | passed 7/0/0 | passed 7/0/0 | |
| cp.data.grid-structural-edit | 11 | passed 11/0/0 | passed 11/0/0 | |
| **cp.data.uuid-column-input** | 13 | passed 13/0/0 | passed 13/0/0 | |
| **cp.data.value-display** | 32 | failed 2/1/29 | failed 2/1/29 | s03 |
| cp.debug-viewer.canvas-preview | 16 | passed 16/0/0 | passed 16/0/0 | |
| cp.editor.surfaces | 6 | passed 6/0/0 | passed 6/0/0 | |
| cp.editor.surfaces-content | 9 | passed 9/0/0 | passed 9/0/0 | |
| cp.function-graph.edge-edit | 5 | passed 5/0/0 | passed 5/0/0 | |
| **cp.function.declaration-registration** | 9 | passed 9/0/0 | passed 9/0/0 | |
| cp.inspector.binding-section | 19 | passed 19/0/0 | passed 19/0/0 | |
| cp.inspector.function-binding-component | 20 | passed 20/0/0 | passed 20/0/0 | |
| cp.inspector.property-edit | 22 | passed 22/0/0 | passed 22/0/0 | |
| **cp.inspector.registry-name-validation** | 19 | passed 19/0/0 | passed 19/0/0 | |
| **cp.inspector.save-pointer** | 8 | failed 7/1/0 | failed 7/1/0 | s07 |
| **cp.registry.column-unique-array** | 52 | passed 52/0/0 | passed 52/0/0 | |
| cp.registry.definition-edit | 30 | passed 30/0/0 | passed 30/0/0 | |
| cp.registry.duplicate-name-selection | 5 | passed 5/0/0 | passed 5/0/0 | |
| **cp.registry.relation-identity** | 21 | failed 20/1/0 | failed 20/1/0 | s21 |
| **cp.registry.table-namespace** | 14 | failed 12/1/1 | failed 12/1/1 | s12 |
| cp.renderer.asset-navigation | 4 | passed 4/0/0 | passed 4/0/0 | |
| **cp.workbench.app-explorer-programs** | 3 | passed 3/0/0 | passed 3/0/0 | |
| cp.workbench.project-open | 2 | passed 2/0/0 | passed 2/0/0 | |
| cp.workbench.project-switch | 17 | passed 17/0/0 | passed 17/0/0 | |
| cp.workbench.status-bar | 9 | passed 9/0/0 | passed 9/0/0 | |
| **cp.workbench.tab-title-rename** | 18 | passed 18/0/0 | passed 18/0/0 | |
| cp.workbench.views | 10 | failed 1/1/8 | failed 1/1/8 | s01 |

太字は今回追加のCheckpoint。step数はresult.yamlのstep数 (GUI Mapのstep数と一致)。

## 5. 重点確認事項

| 確認事項 | Checkpoint | 結果 |
| --- | --- | --- |
| Function Declaration登録 | cp.function.declaration-registration | passed (9/9) |
| items / logs namespace切替 | cp.registry.table-namespace | failed s12。s01〜s11 (items→logs→items のSave、Registry Editor / Physical Table定義の追従) はpassed、s13 (Registry Editor TabのSchema: items) は未実行 |
| Relationのname / label、Row Identity JOIN | cp.registry.relation-identity | failed s21。s01〜s20 (New Relation、name / label、Row Identity JOIN、既存Relationとの区別) はpassed |
| Relation定義状態によるUUID入力UI切替 | cp.data.uuid-column-input | passed (13/13) |
| unique制約・配列型・Enum group_tags | cp.registry.column-unique-array | passed (52/52) |
| JSON表示・タイムゾーン変換 | cp.data.value-display | failed s03。s02 (Grid: JSON text、timestamp の Asia/Tokyo表示) はpassed、s04〜s11 (timestamp / date入力とSave) は未実行 |
| Rename後のTab名称更新 | cp.workbench.tab-title-rename | passed (18/18) |
| Inspector Inline Validation | cp.inspector.registry-name-validation | passed (19/19)。uuid-column-input / column-unique-array のInline Messageもpassed |
| Save操作 | cp.inspector.save-pointer | failed s07 (focus中Controlへの入力後、1回のpointer clickでSave) |
| App ExplorerのProgram表示 | cp.workbench.app-explorer-programs | passed (3/3) |

## 6. 失敗箇所と原因分析

5件とも両Runで同じstepが同じ結果種別・実測値で失敗した (再現率 2/2)。

| # | Checkpoint / step | 結果種別 | 原因分類 |
| --- | --- | --- | --- |
| F1 | cp.inspector.save-pointer s07 | operation_error | 製品実装 |
| F2 | cp.registry.table-namespace s12 | marker_not_found | GUI Debug Tool / GUI Map (複合) |
| F3 | cp.registry.relation-identity s21 | marker_not_found | GUI Map |
| F4 | cp.workbench.views s01 | expectation_failed | GUI Map |
| F5 | cp.data.value-display s03 | expectation_failed | GUI Map |

Fixture Generator・実行環境に起因する失敗は検出していない (precondition_failed / connection_errorなし。Fixture manifest照合・Workspace切替・Project Readyは全件成立)。

### F1. cp.inspector.save-pointer s07 — 製品実装

- 再現条件: Fixture seeded-project。Data view → Raw Data 'Player' → 行Alice選択 → Level (int) Controlへfocus → End / Backspace → `42` を入力 (focusを保持、blurなし) → Inspector header の Save を1回 pointer click。
- 実測: Saveボタンが `disabled` のまま。Playwright click が `element is not enabled` で5秒timeout (`runs/<A>/screenshots/cp.inspector.save-pointer/s07.png`: Level欄は42、GridのAliceは1のまま)。
- 分析: int Controlは DOM `change` でEdit Valueを確定し、SaveはEdit Valueがあるまで disabled。focus中は `change` 未発火のため、入力直後のpointer clickでSaveできない。
  GUI Mapのコメントのとおり、これはStep 6 F-15 (Save操作) の再現記録で、修正Bundleは未定義 (GUI Mapは修正Bundleなしを前提とする)。
- suspected_bundles (GUI Map報告定義): editor.inspector-surface

### F2. cp.registry.table-namespace s12 — GUI Debug Tool / GUI Map (複合)

- 再現条件: Fixture empty-project。New Table → schema logs → Save → Data view Raw Data選択 (Data Grid tab) → Inspector Open (Physical Table tab) → schema items → Save →
  s11 `command: View: Close Editor` → s12 `command: View: Close Editor`、Registry Editor Tabの表示を期待。
- 実測: s12の時点でEditor Areaにtabが1件もなく、`editor.registry_editor` が0件 (`s12.png`)。
- 調査 (`investigation/command-palette-probe.md`、Run外のscratch環境):
  - s08後は3 tab (Registry Editor / Data Grid / Physical Table) が開いていた (`ps08.png`)。s11後に全tabが閉じた (`ps11.png`)。
  - Command Paletteで `View: Close Editor` を入力すると、先頭 (focus) 候補は **`View: Close All Editor Groups`** で、`View: Close Editor` は4番目。待機しても同じ (入力競合ではない)。
  - Code OSSは未使用Commandをlabel順に並べる (`commandsQuickAccess.ts` `localeCompare`)。`View: Close All Editor Groups` は `View: Close Editor` の語に一致し、label順で先に並ぶ。
  - Toolの `command` action (`driver.py`) は F1 → `keyboard.type(value)` → Enter で、先頭候補を実行し、labelが `value` と一致するかを確認しない。
  - Run #1 / #2のprofileのCommand履歴 (`commandPalette.mru.cache`) には `workbench.action.closeAllGroups` があり、`closeActiveEditor` はない (`investigation/command-palette-mru.json`)。Run中の `View: Close Editor` はすべてClose All Editor Groupsとして実行された。
- 分類: GUI Debug Tool (`command` actionが実行Commandと指定値の一致を保証しない) と GUI Map (指定値がPalette先頭候補にならない) の複合。製品実装 (Logical Namespace切替) の不具合ではない (s01〜s11 passed)。主因の帰属はOwner判断とする。
- 関連 (失敗ではない): cp.build.export-checklists s13 も同じ `View: Close Editor` で、同じ機構によりClose All Editor Groupsが実行されている。Build / Export tabのみが開いた状態のため結果に差が出ず、両Runでpassed。

### F3. cp.registry.relation-identity s21 — GUI Map

- 再現条件: Fixture uuid-relation-project。New Relation 'member_user' / label 'Member User' と Row Identity JOIN を作成後 (s01〜s20 passed)、s21 `View: Show Data` で Data view の `sidebar.node` に両Relation (identity = Relation UUID) を期待。
- 実測: Data viewは Physical Table (Account / Member / Verification) と Raw Data のみで、Relation nodeは0件 (`s21.png`)。
- 分析: App Editer.md §39 Side Bar は `Data ├─ Physical Table └─ Raw Data` で、RelationはRegistry viewの `Relation` Groupに表示する。実装 (`workbenchViews.ts` `createSideBarTree`) も同じで、Data viewへRelationを表示したことはない (`workbench.views` 実装以来)。§17 designedの cp.registry.relation-identity 手順にもData viewの確認は含まれない。s21の期待はCoreの仕様にない表示を要求している。

### F4. cp.workbench.views s01 — GUI Map

- 再現条件: Fixture empty-project。s01 App Explorer表示で `sidebar.group` (view.explorer内) の件数 `eq 1` を期待。
- 実測: 3件 (`empty-project`、`functions`、`scripts`) (`s01.png`)。
- 分析: workbench.app-explorer-programs (Step 6 F-14の修正、implemented) で、App ExplorerはWorking Directory nodeの下に `functions` / `scripts` Groupを空でも表示する (evidence: "functions / scripts groups under the Working Directory node, both shown when empty")。新設の cp.workbench.app-explorer-programs s02 は同じ構造を `count eq 3` として期待しpassed。cp.workbench.views s01 は変更前の期待 (1件) のままで、GUI Map間で期待が矛盾している。
- 影響: s02〜s09 (Registry / Data / Assets / Functions / Renderer / Debug / Build view、Bottom Panel) が未実行。これらは今回のRunで未検証。

### F5. cp.data.value-display s03 — GUI Map

- 再現条件: profile timezone-tokyo、Fixture seeded-project。行Alice選択 → Inspector `Joined At` (timestamp) Controlの `input_value` が `2026-11-01T09:00:00` であることを期待。
- 実測: `2026-11-01T09:00` (`s03.png`)。`type=datetime-local`、zone表示、Gridの `2026-11-01 09:00:00 (Asia/Tokyo UTC+09:00)` 表示 (s02) は期待どおり。
- 分析: Chromiumは `datetime-local` の `value` を正規化形式で返し、秒が0なら秒を省略する。`step=1` でも同じ (scratchで確認: detached要素に `2026-11-01T09:00:00` を設定すると `value` は `2026-11-01T09:00`。Workbench上の当該Controlは `step=1`、value `2026-11-01T09:00`)。fixtureの `2026-11-01T00:00:00Z` を Asia/Tokyo 09:00 に変換する動作は正しい。期待値の文字列がHTMLの値正規化と一致しない。
- 影響: s04〜s11 (timestamp / date の segment入力、Save、Grid表示) が未実行。タイムゾーン変換を伴う入力・保存は今回のRunで未検証。

## 7. 新規diagnostics

GUI Debug Toolが `diagnostics.gui_debug.records` に5件を追加した (state `open`、Toolが生成)。Run #2では同じfingerprintのopen recordが
`last_seen` / `occurrences` / `artifacts` のみ更新された (§12 Write Rule)。

| record id | kind | occurrences | artifacts.run (最終) |
| --- | --- | --- | --- |
| `gd-20261208T122627Z-cp.inspector.save-pointer-s07` | operation_error | 2 | run-20261208T123317899444Z |
| `gd-20261208T122740Z-cp.registry.relation-identity-s21` | marker_not_found | 2 | run-20261208T123317899444Z |
| `gd-20261208T122802Z-cp.registry.table-namespace-s12` | marker_not_found | 2 | run-20261208T123317899444Z |
| `gd-20261208T122949Z-cp.workbench.views-s01` | expectation_failed | 2 | run-20261208T123317899444Z |
| `gd-20261208T123201Z-cp.data.value-display-s03` | expectation_failed | 2 | run-20261208T124123934476Z |

roadmap.yaml の確認 (実行前コピーと解析比較):

- records 17件 → 22件。既存17件は変更なし (state / resolution含む)
- `roadmap` / `section` (全110 Bundleの status / evidence / remaining / depends_on) / `future` / `diagnostics.gui_debug.writer` / `contract` は変更なし
- 新規recordの `measured.target.repository_commit` は全件 `f2a17b46d2b…`
- diagnosticsのstate変更、resolution設定、Bundleの追加・reopen・status変更は行っていない

## 8. 未実行・未検証

- 未実行step (各Run 38件): value-display s04〜s11の29件 (sub-step含む)、views s02〜s09の8件、table-namespace s13の1件。成功として扱わない。
- タイムゾーン設定の効果: host OSのtime zoneが Asia/Tokyo のため、profile設定 `primitiveAppEditor.timestamp.timeZone: Asia/Tokyo` とOS既定の区別はこの環境では観測できない (invalid-template profileのsave-pointer `s07.png` でも Asia/Tokyo 表示)。
- 実行条件の範囲: Windows / dev起動 (workbench-dev.html) / locale en / profile invalid-template・timezone-tokyo のみ。packaged build、macOS / Linux、他locale、profile clean は実行していない。
- GUI検証対象外 (§17): tooling.* / repository.* / foundation.*、内部契約、build生成内容、completion.end-to-end のDeploy E2E、Function Catalog全32種類の個別動作 (統合テストの責務)。
- 観測範囲はGUI Mapのstep / expectのみ。UX・実利用の品質はStep 6の範囲。

## 9. 検証中の変更

製品コード、設計資料、GUI Map、GUI Debug Tool、Fixture Generatorは変更していない。roadmap.yamlの変更はGUI Debug Toolが書いた
`diagnostics.gui_debug.records` の追記のみ。原因調査 (F2 / F5) はRun外のscratch環境 (別Workbench・別profile・scratch roadmapコピー・scratch Fixture) で行い、
GUI Mapの調査用コピーはscratchにのみ置いた (`investigation/table-namespace-probe/probe-map.yaml` に記録として保存)。

## 10. Evidence

| path | 内容 |
| --- | --- |
| `runs/<run id>/result.yaml` / `run.jsonl` / `screenshots/` | Run Artifact 4件 (原本は `.build/primitive-app-editor/gui-debug/runs/` にも保持) |
| `tool/run1-a` 〜 `tool/run2-b` | Tool windowのLog / Status / Step List / Detail / events / stdout / window screenshot (`tool-window.png`) |
| `environment/` | target-commit.txt、plan.json、transpile.log、fixtures-generate-run*.log、workbench-run*.log |
| `automation/` | Tool window操作 (`drive_tool.py`)、profile settings追記 (`profile_settings.py`) |
| `investigation/` | F2の調査 (probe map / result / screenshots、Command Palette probe、Command履歴) |

失敗stepのScreenshot: `runs/run-20261208T122214318174Z/screenshots/<checkpoint>/<step>.png` (Run #1)、`runs/run-20261208T123317899444Z/...` (Run #2)、
value-displayは `runs/run-20261208T123155324222Z/` / `runs/run-20261208T124123934476Z/`。

## 11. 終了

全31 Checkpointの実行結果を報告した時点で停止する。Step 5 (Owner判断)、修正実装、Step 6 (Application制作再検証) へは移行しない。
Ownerおよび独立監査の結果を待つ。
