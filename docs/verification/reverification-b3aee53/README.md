# GUI Verification Cycle 再実施 (Step 4 / Step 6) — main b3aee53

開発ロードマップ完了 (127 / 127 Bundle implemented) 後の GUI Verification Cycle 再実施。Step 4 (GUI Regression Run) を 2 回の独立 Run で実施し、完了条件を満たさなかったため Step 6 (Application 制作再検証) は実施していない。

- 検証対象 commit: **`b3aee5363629b06180afb5bf5cc30fda301c41f0`** (origin/main と一致。[step4/environment/target-commit.txt](step4/environment/target-commit.txt))
- 検証中に製品コード・Code OSS 本体・設計資料・GUI Map・GUI Debug Tool・Fixture Generator・roadmap の進捗は変更していない。Retry なし。roadmap.yaml の変更は GUI Debug Tool による `diagnostics.gui_debug` の正規記録のみ

## 0. 結論

| 工程 | 結果 |
| --- | --- |
| Step 4 GUI Regression Run | **完了条件未達**。2 Run とも 37 Checkpoint 中 passed 4 / failed 3 / precondition_failed 30 で、Checkpoint・step 単位で一致 |
| Step 6 Application 制作再検証 | **未実施** (Step 4 未完了のため。[step6/README.md](step6/README.md)) |

失敗 3 件の原因区分 ([step4/analysis/failure-analysis.md](step4/analysis/failure-analysis.md)):

| ID | Checkpoint / step | 区分 | 概要 |
| --- | --- | --- | --- |
| F-1 | cp.build.deploy-template-registrar s18 | **製品実装** | Template 選択後も Inspector が `Referenced by Selection: No`。Build Configuration の非同期永続化完了前に Inspector が描画され、完了後に再描画されない (8f41341862d で導入) |
| F-2 | cp.build.export-checklists s14 | **GUI Map** | 空にした Output Path が仕様どおり永続化され、再 Open 後 invalid。GUI Map の `valid` 期待が永続化導入前の挙動を前提にしている |
| F-3 | cp.build.export-selection-persistence s08 | **GUI Map** | Explorer New File 直後 (24ms) に Command Palette を開き、遅れて開いたエディタにフォーカスを奪われる競合。入力文字がエディタに入り未保存で残る |
| F-4 | F-3 以降の 30 Checkpoint (precondition_failed) | **GUI Debug Tool / 実行環境** | F-3 の未保存エディタで Open Folder が完了せず、後続全 Checkpoint が未実行になる連鎖 |

## 1. 事前確認

| 項目 | 状態 | Evidence |
| --- | --- | --- |
| 対象 main | `b3aee536362` (#280 マージ後) | [precheck.txt](step4/environment/precheck.txt) |
| main の CI | Code OSS / Monaco Editor checks / Component Fixtures / CodeQL すべて success | 同上 |
| Open PR / Open Issue (tk-ud/PrimitiveAppEditer) | 0 / 0 | 同上 |
| roadmap | 127 Bundle、全て implemented | 同上 |
| 未解決 GUI diagnostics | 0 (23 record: resolved 16 / wontfix 7) | 同上 |
| GUI Map | **37 件** (すべて `regression: true`)。依頼記載の「33 Checkpoints」と相違 | `tools/primitive-app-editor/gui-debugger/maps/` |

GUI Map 数の相違: 前回 Regression (024b3a1) の 31 件に、#276 (5 件: application-dependencies / export-selection-persistence / function-binding-constructor / enum-value-display / relation-join-validation) と #280 (cp.registry.json-import) の 6 件が加わり 37 件。本検証は Map 実体の 37 件全てを対象にした。

参照した資料: README.md (GUI Verification Cycle)、roadmap.yaml (`sample_application_verification`)、GUI Debug Tool.md (§9 / §17)、App Editer.md (§6 Registry JSON Import / §31 Build Configuration Persistence・Application Definition Registry Projection・Application Code Integration・Application Dependency Declaration)、Editor UI.md (§9 Registry JSON Import)、Deploy Configuration.md (§3.3 / §4 Inspector Reveal)、docs/operation-manual/ (01 / 02 / 12)、業務管理アプリ.md、業務管理アプリ-在庫管理.md、business-app-contract/、前回の Step 4 (`gui-regression-final-024b3a1`) と Step 6 (`step6-production-51165eb`、`step6-reverification-51165eb`) の報告。

## 2. 実行環境・条件

前回 Step 4 (`docs/verification/gui-regression-final-024b3a1/README.md` §1) と同じ手順。

- Windows 10 Home (19045)、host time zone Tokyo Standard Time、Python 3.12.0 / PySide6 6.8.1、Node.js v24.18.0、Code OSS dev (`scripts\code.bat`)
- 対象 commit で `npm run transpile-client` (exit 0、[transpile.log](step4/environment/transpile.log))
- Fixture Plan: `python -m gui_debugger --fixture-plan` → 39 fixture / 2 profile ([plan.json](step4/environment/plan.json))。Run ごとに `generate.ts --plan` で **新規 Fixture root** を生成 (`E:\tmp\pae-reverify-b3aee53-run1` / `-run2`)
- Run ごと・Phase ごとに **新規 Workbench** (新規 user-data-dir) を起動し終了。起動引数 `--remote-debugging-port --locale=en --disable-workspace-trust --skip-welcome --user-data-dir <profile> --extensions-dir <新規>`。profile settings に `files.simpleDialog.enable: true` / `window.dialogStyle: "custom"` を追記 (§17)
- Tool 操作: GUI Debug Tool window の Connect → Regression Run (Phase A) / Checkpoint 選択 → Run (Phase B) ([automation/drive_tool.py](step4/automation/drive_tool.py)、手順 [run_cycle.sh](step4/automation/run_cycle.sh))
- Phase A: invalid-template profile の Workbench で全 37 件の Regression Run (cp.data.value-display は profile 不一致で precondition_failed になる設計)。Phase B: timezone-tokyo profile の新 Workbench で cp.data.value-display を単体 Run。value-display の最終結果は Phase B

## 3. Run 結果

| Run | Phase | Run ID | CDP port | 結果 |
| --- | --- | --- | --- | --- |
| #1 | A (Regression Run) | `run-20261210T043210801851Z` | 9290 | passed 3 / failed 3 / precondition_failed 31 |
| #1 | B (value-display) | `run-20261210T045126317845Z` | 9291 | passed (33 step) |
| #2 | A (Regression Run) | `run-20261210T045244248268Z` | 9292 | passed 3 / failed 3 / precondition_failed 31 |
| #2 | B (value-display) | `run-20261210T051153647823Z` | 9293 | passed (33 step) |

各 Run の最終結果 (Phase A + Phase B の value-display。**Run #1 と Run #2 で Checkpoint・step 単位で同一**):

| | passed | failed | 未実行 | not_applicable | precondition_failed | connection_error | 合計 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Checkpoint | 4 | 3 | 0 | 0 | 30 | 0 | 37 |
| Step | 112 | 3 | 456 | - | - | - | 571 |

- Step 未実行 456 = failed Checkpoint の後続 step 31 (registrar 5 / selection-persistence 26。export-checklists は最終 step s14 で失敗) + precondition_failed 30 Checkpoint の全 step 425。未実行・precondition_failed は成功に数えていない
- Phase A の value-display precondition_failed (33 step pending) は最終結果に数えず、Phase B の passed を採用

Checkpoint 別:

| Checkpoint | Run #1 | Run #2 |
| --- | --- | --- |
| cp.build.application-dependencies | passed | passed |
| cp.build.deploy-template-registrar | **failed** (s18) | **failed** (s18) |
| cp.build.export-checklists | **failed** (s14) | **failed** (s14) |
| cp.build.export-configuration | passed | passed |
| cp.build.export-scaffold | passed | passed |
| cp.build.export-selection-persistence | **failed** (s08) | **failed** (s08) |
| cp.data.value-display (Phase B) | passed | passed |
| 残り 30 件 (cp.completion.authoring-flow 〜 cp.workbench.views) | precondition_failed (F-4) | precondition_failed (F-4) |

## 4. 失敗の原因分析

[step4/analysis/failure-analysis.md](step4/analysis/failure-analysis.md) に、各失敗の対応仕様・操作手順・期待結果・実際の結果・再現条件・原因分析 (コード位置)・区分・修正方針案を記載した。要点:

- **F-1 (製品実装)**: `browser/primitiveAppEditorSurfaces.ts:354` が `model.selectTemplate()` (非同期: `common/buildConfigurationPersistence.ts:636-676` で file 書込後に `_value` 更新) の完了を待たずに `views.selectDeployTemplate()` を呼び、Inspector (`browser/primitiveAppEditorViews.ts:251-256, 289`) は更新前の値で `No` を描画、`onDidChangeBuildConfiguration` を購読しないため再描画されない。仕様 Deploy Configuration.md L203 に反する。導入元 `build.export-configuration-selection-lifecycle` (8f41341862d)
- **F-2 (GUI Map)**: App Editer.md §31 Build Configuration Persistence により空 Output Path は保持される。GUI Map の期待値が未更新
- **F-3 (GUI Map)**: s07 が新規ファイルのエディタ Open 完了を待たない
- **F-4 (Tool / 実行環境)**: 失敗 Checkpoint の dirty エディタが残ると以降の Per-Checkpoint Workspace Open が全て失敗する

Evidence: [Run #1 s18](step4/runs/run-20261210T043210801851Z/screenshots/cp.build.deploy-template-registrar/s18.png)、[Run #1 s14](step4/runs/run-20261210T043210801851Z/screenshots/cp.build.export-checklists/s14.png)、[Run #1 s08](step4/runs/run-20261210T043210801851Z/screenshots/cp.build.export-selection-persistence/s08.png)、Run #2 の同名 screenshot、各 `run.jsonl`。

## 5. 補足 Run (成功判定に含めない)

F-4 で未実行になった 30 Checkpoint の状態を把握するため、Regression Run とは別に **Checkpoint 単体 Run** を全 37 件について実行した ([automation/run_isolated.sh](step4/automation/run_isolated.sh)、新規 Fixture root `E:\tmp\pae-reverify-b3aee53-iso3`、新規 Workbench、Retry なし)。F-4 の連鎖を避けるため cp.build.export-selection-persistence を Phase A の最後に実行した。**この補足 Run は依頼の「2 回の Regression Run」の結果を置き換えない。**

| | passed | failed | 未実行 step |
| --- | --- | --- | --- |
| Checkpoint (iso3) | 34 | 3 (F-1 / F-2 / F-3 と同じ step・同じ actual) | - |
| Step (iso3) | 537 | 3 | 31 (failed Checkpoint の後続) |

- 連鎖で未実行だった 30 Checkpoint は単体実行では全て passed (cp.registry.json-import、cp.inspector.function-binding-constructor、cp.registry.relation-join-validation 等の新規 Map を含む)。一覧: [supplementary/environment/supplementary-summary.txt](step4/supplementary/environment/supplementary-summary.txt)
- 補足 Run の経緯 (記録として残す): `iso` は Checkpoint 列挙のパス解決の誤り (操作スクリプト側) で Phase A が空振りし Phase B の value-display のみ実行 (passed)。`iso2` は単体 Run の失敗時に操作スクリプトの標準出力が cp932 で例外となり Stop が送られず停止したため中止した (Tool / Workbench プロセスを終了。`run-20261210T051514319746Z` は result.yaml なし)。`iso3` は `PYTHONIOENCODING=utf-8` で再実行した。いずれも GUI Debug Tool 本体ではなく検証用の操作スクリプトの問題
- 補足 Run の 3 件の失敗も GUI Debug Tool が既存 record に記録した (occurrences 3)

## 6. diagnostics

GUI Debug Tool が `roadmap.yaml diagnostics.gui_debug` に新規 record 3 件を記録した (state `open`)。本 PR の roadmap.yaml の変更はこの 3 record の追加のみ ([roadmap-diagnostics-final.diff](step4/environment/roadmap-diagnostics-final.diff))。Bundle の status / evidence / remaining / depends_on は変更していない。

| record | occurrences | 内訳 |
| --- | --- | --- |
| `gd-20261210T043251Z-cp.build.deploy-template-registrar-s18` | 3 | Run #1 / Run #2 / 補足 iso3 |
| `gd-20261210T043314Z-cp.build.export-checklists-s14` | 3 | 同上 |
| `gd-20261210T043402Z-cp.build.export-selection-persistence-s08` | 3 | 同上 |

precondition_failed (F-4) は Tool の仕様 (§17) により diagnostics を書かないため record は無い。**新規の未解決 diagnostics が 3 件存在する** (Step 4 完了条件未達の一因)。

## 7. 未実施・未確認事項

- **Step 6 全体** (Application 制作、Registry Import、Application コード、認証、Runtime Preview、Build、Deploy、業務操作、永続性)。前回 Step 6 発見事項の制作工程での解消確認も未確認 ([step6/README.md](step6/README.md))
- Regression Run における 30 Checkpoint の合否 (F-4 で未実行。補足 Run の単体実行結果は参考値)
- cp.build.export-selection-persistence の s09 以降 (Reconcile、Project 切替後の保持等、前回 N-01 の修正検証) — 3 回とも s08 (F-3) で停止し未観測
- cp.build.deploy-template-registrar の s19〜s23 (Delete 確認、Invalid Template の表示) — s18 (F-1) で停止し未観測
- host OS の time zone が Asia/Tokyo のため、表示タイムゾーン設定と OS 既定の区別は観測できない (前回と同じ)
- packaged build / macOS / Linux / 他 locale は未実行

## 8. Owner 判断が必要な論点

1. **F-1 (製品実装)**: 修正 Bundle の追加 (design_change)。build.export-configuration-selection-lifecycle の reopen か新規修正 Bundle か
2. **F-2 (GUI Map)**: cp.build.export-checklists s14 の期待値を永続化後の仕様に合わせる方法 (期待値を invalid に変えるか、Output Path を戻す step を加えるか)
3. **F-3 (GUI Map)**: cp.build.export-selection-persistence s07 にエディタ Open 完了の待機を加える GUI Map 修正 (Tool の command action 改善を併せるか)
4. **F-4 (Tool / §17)**: 失敗 Checkpoint が残す dirty エディタの扱い (Tool による破棄、または §17 起動条件の追加)。1 件の失敗が Regression Run 全体を無効化しない分離の要否
5. GUI Map 数 (37) と依頼の「33 Checkpoints」の相違の確認
6. Step 6 開始前の契約資料更新 (business-app-contract の Contract Test FAIL、業務管理アプリ.md §16 / §18 の `not started` 記述、操作マニュアルの JSON Import 手順欠落。[step6/README.md](step6/README.md) P-1〜P-3)

## 9. 構成

| path | 内容 |
| --- | --- |
| `step4/runs/` | Regression Run #1 / #2 の Run Artifact 4 件 (result.yaml / run.jsonl / 失敗 step の screenshot) |
| `step4/tool/` | 各 Phase の Tool window log・events・status・steps・window screenshot・stdout |
| `step4/environment/` | precheck、target-commit、plan.json、transpile.log、fixtures-generate-run*.log、workbench-run*.log、cycle*.txt、roadmap diagnostics diff (Run #1 後 / Run #2 後 / 最終) |
| `step4/analysis/failure-analysis.md` | 失敗の原因分析 |
| `step4/supplementary/` | 補足 Run (iso / iso2 / iso3) の Run Artifact、Tool 出力、ログ、集計 |
| `step4/automation/` | Tool window 操作 (`drive_tool.py`)、profile settings (`profile_settings.py`)、Regression Run 1 回分 (`run_cycle.sh`)、補足 Run (`run_isolated.sh`)、集計 (`summ2.py`) |
| `step6/` | Step 6 未実施の記録、事前確認の発見事項、business-app-contract の Contract Test ログ |

## 10. 再現手順

```powershell
git switch --detach b3aee5363629b06180afb5bf5cc30fda301c41f0
npm run transpile-client
```

```bash
# GUI Debug Tool の venv (.venv312, tools/primitive-app-editor/gui-debugger/requirements.txt) を用意し、
# drive_tool.py / profile_settings.py を置いたディレクトリを SCRATCH に指定する
cd tools/primitive-app-editor/gui-debugger && ../../../.venv312/Scripts/python.exe -m gui_debugger --fixture-plan ../../../.build/primitive-app-editor/reverify-b3aee53/plan.json && cd -
SCRATCH=<automation dir> TAG=reverify-b3aee53 bash docs/verification/reverification-b3aee53/step4/automation/run_cycle.sh 1 9290 9291
SCRATCH=<automation dir> TAG=reverify-b3aee53 bash docs/verification/reverification-b3aee53/step4/automation/run_cycle.sh 2 9292 9293
python docs/verification/reverification-b3aee53/step4/automation/summ2.py run1A <run id> run1B <run id>
```

`E:\tmp\pae-reverify-b3aee53-run<n>` は存在してはならない (Fixture Generator が既存 root を拒否する)。
