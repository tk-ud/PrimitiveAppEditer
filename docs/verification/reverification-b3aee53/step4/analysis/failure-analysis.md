# Step 4 失敗の原因分析 (main b3aee53)

Regression Run #1 / #2 で同一に再現した失敗 3件と、それに続く precondition_failed の連鎖の分析。原因の区分は「製品実装 / GUI Map / Fixture / GUI Debug Tool・実行環境」。
検証中に製品コード・GUI Map・Tool・Fixture Generator は変更していない。下記の修正方針は案であり、採否は Owner 判断 (Step 5 owner_triage / design_change) による。

| ID | Checkpoint / step | 区分 (判定) | diagnostics record |
| --- | --- | --- | --- |
| F-1 | cp.build.deploy-template-registrar s18 | **製品実装** (Inspector の再描画漏れ。build.export-configuration-selection-lifecycle で導入) | `gd-20261210T043251Z-cp.build.deploy-template-registrar-s18` |
| F-2 | cp.build.export-checklists s14 | **GUI Map** (Build Configuration 永続化後の仕様と不整合な期待値) | `gd-20261210T043314Z-cp.build.export-checklists-s14` |
| F-3 | cp.build.export-selection-persistence s08 | **GUI Map** (新規ファイルのエディタ Open 完了を待たずに Command Palette を開くタイミング競合) | `gd-20261210T043402Z-cp.build.export-selection-persistence-s08` |
| F-4 | F-3 以降の 30 Checkpoint が precondition_failed | **GUI Debug Tool / 実行環境** (失敗 Checkpoint が残した未保存エディタで Open Folder が完了しない。Checkpoint 間の分離が成立しない) | なし (precondition_failed は diagnostics を書かない、§17) |

---

## F-1 cp.build.deploy-template-registrar s18 — Inspector が `Referenced by Selection: No` のまま

| 項目 | 内容 |
| --- | --- |
| 対応する仕様 | Deploy Configuration.md L203「参照中Selection (Inspectorの`Referenced by Selection`) は ServiceのSelectionを唯一の取得元として判定する」、§4 Inspector Reveal。GUI Debug Tool.md §17 cp.build.deploy-template-registrar「Duplicate -> Build / Exportでuser Template選択 -> Inspector 'Referenced by Selection: Yes'」 |
| 操作手順 | s15 Duplicate → s16 Enter (copy 作成) → s17 Build / Export Configuration を開く → s18 Template select で `GUI Template (copy) · User` を選択 |
| 期待結果 | validation valid、Inspector header `GUI Template (copy)`、Inspector に `Yes (Build / Export Configuration)` |
| 実際の結果 | validation valid・header は期待どおり。Inspector の行は `Referenced by Selection No` ([s18.png](../runs/run-20261210T043210801851Z/screenshots/cp.build.deploy-template-registrar/s18.png)) |
| 再現条件 | Run #1 / #2 とも同じ step・同じ actual で再現 (100%)。直前の passed は 024b3a1 (`docs/verification/gui-regression-final-024b3a1`、両 Run passed) |
| 原因分析 (コード読解) | 1. Surface の Template select の change handler は `apply(model.selectTemplate(...))` の直後に同期で `appEditor.views.selectDeployTemplate(...)` を呼ぶ (`browser/primitiveAppEditorSurfaces.ts:354`)。<br>2. `selectTemplate` → `BuildConfigurationStore.change()` は Sequencer 上で `await this.file.write(content)` した**後に** `_value` を更新して `onDidChange` を発火する (`common/buildConfigurationPersistence.ts:636-676`)。<br>3. Inspector は `views.deployTemplateSelection.onDidChange` で同期に再描画し、その時点の `isBuildDeploySelectionReferenced()` (= 更新前の `_value`) で `No` を描画する (`browser/primitiveAppEditorViews.ts:254, 289`)。<br>4. Inspector View は `onDidChangeBuildConfiguration` を購読していない (`primitiveAppEditorViews.ts:251-256`) ため、書込完了後に再描画されず `No` が残る。<br>5. 導入元: 8f41341862d (`build.export-configuration-selection-lifecycle`、Build Configuration の file 永続化)。以前は `DeploySelectionHolder.set()` による同期更新だった |
| 区分 | Core (製品実装) の不具合。Application 固有ではない |
| 修正方針案 | Inspector View が Build Configuration の変更通知 (`onDidChangeBuildConfiguration`) でも再描画する、または Template 選択時の reveal を Selection 確定 (change の resolve) 後に行う。単体テストで「選択 → 書込完了 → Inspector Yes」の順序を検証する |

## F-2 cp.build.export-checklists s14 — 再 Open 後の validation が invalid

| 項目 | 内容 |
| --- | --- |
| 対応する仕様 | App Editer.md §31 Build Configuration Persistence (「SurfaceはServiceの保持を表示・変更する」「描画のたびに選択を初期化しない」「書込は利用者が Surface で選択を変更した時」、L3240-3330)。GUI Debug Tool.md §17 cp.build.export-checklists の designed step は「Output Path空 -> validation invalid … / Host変更 -> Surface再Openで保持」であり、再 Open 後の validation valid は designed step に無い |
| 操作手順 | s09-s11 Output Path を空にして Tab (→ invalid を確認、passed) → s12 host 変更 → s13 `View: Close Editor` → s14 Build / Export Configuration を再 Open |
| 期待結果 (GUI Map) | host / Template 保持 (passed) かつ validation `valid` |
| 実際の結果 | host / Template は保持 (passed)。Output Path は空のまま、validation `invalid`、Status Bar `Build: Invalid` ([s14.png](../runs/run-20261210T043210801851Z/screenshots/cp.build.export-checklists/s14.png)) |
| 再現条件 | Run #1 / #2 とも同じ (100%) |
| 原因分析 | s10-s11 で利用者が Output Path を空にした変更は、永続化導入後の仕様どおり Service の Build Configuration に保持される。再 Open は保持を表示するため Output Path は空のまま = invalid は仕様どおり。永続化導入前は Surface が再 Open ごとに選択を再生成し Output Path が既定値に戻ったため、GUI Map の `validation valid` が成立していた。GUI Map (最終変更 38ee23c8021) は永続化 (8f41341862d) 後に更新されていない |
| 区分 | GUI Map (期待値が現行の仕様と不整合)。製品の不具合ではないと判断 |
| 修正方針案 | s14 の validation 期待値を現行仕様 (空 Output Path の保持 → invalid) に合わせる、または s12 より前に Output Path を既定値へ戻す step を置き、「Host変更 -> 再Openで保持」の検証を Output Path の状態から独立させる。どちらにするかは GUI Map 設計 (Owner 判断) |

## F-3 cp.build.export-selection-persistence s08 — Command Palette が開かない

| 項目 | 内容 |
| --- | --- |
| 対応する仕様 | GUI Debug Tool.md §9 Action command (F1 → 入力 → 完全一致1件を実行)。Checkpoint は Step 6 N-01 修正 (build.export-configuration-selection-lifecycle) の Reconcile 検証 |
| 操作手順 | s04 Explorer 表示 → s05 New File → s06 `scripts/extra.ts` を入力 → s07 Enter (inline input absent で passed) → s08 command `View: Show Build` |
| 期待結果 | Command Palette が開き `View: Show Build` が実行され Build view が表示される |
| 実際の結果 | `command 'View: Show Build': the Command Palette did not open within 5000ms`。画面では新規ファイル `extra.ts` がエディタで開き、本文に入力文字 (`uild`) が入って未保存 (●) になっている ([s08.png](../runs/run-20261210T043210801851Z/screenshots/cp.build.export-selection-persistence/s08.png)) |
| 再現条件 | Run #1 / #2 とも同じ (100%)。run.jsonl で s07 passed → s08 開始の間隔は約 24ms |
| 原因分析 | Explorer の New File は Enter 後にファイルを作成し、非同期にそのファイルをエディタで開いてフォーカスを移す。s07 の期待値は inline input の消失だけで、エディタの Open / フォーカス移動の完了を待たない。直後の s08 で Tool が F1 を押して Command Palette を開くが、続いて開いたエディタがフォーカスを取ってパレットが閉じ、Tool が入力した文字列がエディタ本文へ入った (エディタの補完で一部が残った) と判断する。製品機能 (Reconcile) の判定に到達していない |
| 区分 | GUI Map (操作同期の不足)。製品の不具合ではないと判断。Reconcile の製品挙動は本 Run では未観測 |
| 修正方針案 | s07 の期待値にエディタ Tab (`extra.ts`) の表示・active を加えて Open 完了を待つ、またはファイル作成後にエディタへフォーカスが移ったことを確認してから command を実行する。Tool の command action 側で「パレット不開」時に入力文字を送らない (先にパレットの表示を待つ) 改善も候補 (Tool 変更は Owner 判断) |

## F-4 F-3 以降の precondition_failed の連鎖 (30 Checkpoint)

| 項目 | 内容 |
| --- | --- |
| 対応する仕様 | GUI Debug Tool.md §17 Per-Checkpoint Workspace (Checkpoint ごとに別フォルダを Open し、前の Checkpoint の状態を持ち越さない) |
| 観測 | F-3 の後、cp.completion.authoring-flow 以降 (アルファベット順で後続の全30件。cp.data.value-display は Phase A の profile 不一致でもともと precondition_failed) が `Open Folder did not switch the Workbench to ...` で precondition_failed。Run #1 / #2 で同一 |
| 原因分析 | F-3 で未保存 (dirty) のエディタ `scripts/extra.ts` が残り、Tool の `File: Open Folder...` によるフォルダ切替が未保存変更の確認 (Code OSS の dirty 保存確認) で完了しない。Tool は Checkpoint 終了時・次の Open 前に dirty エディタを破棄しないため、1 件の失敗が以降の全 Checkpoint を未実行にする |
| 区分 | GUI Debug Tool / 実行環境 (Checkpoint 間分離の不足)。起点は F-3 (GUI Map) |
| 影響 | Regression Run の結果から後続 30 Checkpoint の合否が判断できない。未実行は成功として扱っていない |
| 修正方針案 | Tool が Checkpoint 終了時 (または次の workspace Open 前) に未保存エディタを保存せずに閉じる (例: `View: Revert and Close Editor` / `Close All Editors` without save)、または §17 の起動条件に `files.hotExit: onExitAndWindowClose` 等の dirty 状態を持ち越さない設定を加える。Tool / §17 の変更は Owner 判断 |
| 補足 | 後続 Checkpoint の状態を把握するため、成功判定に含めない補足 Run (Checkpoint 単体実行) を行った ([../README.md](../README.md) §5) |
