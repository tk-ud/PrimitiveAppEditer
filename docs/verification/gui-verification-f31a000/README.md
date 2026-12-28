# GUI Verification Cycle Step 4 — main f31a000

対象 commit: `f31a00089a32becc41f7b13483265a24d87d5d1d` (実施日 2026-12-28)

## 1. 結論

全 GUI Map 48 件を独立した 2 回の Regression Run で検証し、2 回とも全 Checkpoint・全 step が passed だった。独立監査は未了であり、Step 6 は開始していない。

| Run | Checkpoint passed | Checkpoint その他 | step passed | step failed / 未実行 |
| --- | --- | --- | --- | --- |
| #1 | 48 / 48 | 0 | 699 / 699 | 0 / 0 |
| #2 | 48 / 48 | 0 | 699 / 699 | 0 / 0 |

- その他 = failed / precondition_failed / connection_error / not_applicable / stopped。各 Checkpoint が宣言する profile の Workbench で得た結果を集計した (§3)
- Run #1 と Run #2 の結果は Checkpoint・step 単位で一致した
- Retry、Run のやり直し、結果の置き換え、未保存 Editor の分離 (`workspace_isolation`) はない
- 製品コード・GUI Map・GUI Debug Tool・Fixture Generator・設計資料・roadmap.yaml は変更していない

## 2. 開始条件

| 条件 | 結果 |
| --- | --- |
| main の CI | 対象 commit の workflow run・check run がすべて success ([precheck.txt](environment/precheck.txt)) |
| Blocking PR・Issue なし | Open PR は 0 件。open Issue は将来拡張候補の 310 / 311 のみ |
| 実行可能 Bundle の実装完了 | `roadmap.next` = `deferred` ([roadmap-next.json](environment/roadmap-next.json))。192 Bundle のうち 191 が implemented、残りは Owner 承認で延期中の `library.aws-lambda-dynamodb-real-environment` (partial) のみ |
| 未解決の GUI 診断なし | `diagnostics.gui_debug` 26 record は resolved 19 / wontfix 7 |

両 Run の終了後も origin/main は対象 commit のままだった。

## 3. 実行方法と Run 結果

Workbench の profile は起動時に固定されるため、前回 (main 0a592b4) と同じく 1 Run を 4 phase に分け、phase ごとに新しい Workbench を起動した。Fixture root は Run ごとに新規生成した。

| Phase | profile | 対象 | Run #1 | Run #2 | 結果 (両 Run 同じ) |
| --- | --- | --- | --- | --- | --- |
| A | invalid-template | Regression Run (全 48 件) | `run-20261228T092416461676Z` | `run-20261228T093844754294Z` | 45 passed / 3 precondition_failed |
| B | timezone-tokyo | cp.data.value-display | `run-20261228T093630369538Z` | `run-20261228T095051376397Z` | 1 passed |
| C | clean | cp.build.github-actions-scaffold | `run-20261228T093704311167Z` | `run-20261228T095125353540Z` | 1 passed |
| D | invalid-github-actions-template | cp.build.github-actions-template-registrar | `run-20261228T093738284720Z` | `run-20261228T095159316607Z` | 1 passed |

Phase A の precondition_failed 3 件は Phase B〜D の対象である。profile が一致しない Workbench では実行しない契約 (GUI Debug Tool.md §17) どおりの結果で、成功に数えていない。この 3 件は、宣言した profile で実行した Phase B〜D の結果を最終結果とした。

起動引数と settings は §17 の Workbench 起動前提に従った ([run_cycle.sh](automation/run_cycle.sh))。操作は Tool window の Connect / Regression Run / Run と同じ入口 (`Worker.send`) をスクリプトから呼んだ。2 回の Run は、OS のクリップボードを共有するため順番に実行した。

### 前回から追加された Checkpoint

既存 46 件の GUI Map は前回の対象 commit `0a592b4` から変更されていない。

| Checkpoint | 確認した内容 | Run #1 | Run #2 |
| --- | --- | --- | --- |
| cp.inspector.registry-save-rejection-target (U1) | 列の `Not null` の保存拒否が `Employee · Alice · Kana` を名指しし、入力は未保存の下書きとして残り、Raw Data は変わらない | passed 10/10 | passed 10/10 |
| cp.registry.enum-value-rejection | 使用中の Enum 値の削除拒否が値一覧の近くに `Player · Alice · Job` と理由を示し、値は残り、次の保存で表示が消える | passed 4/4 | passed 4/4 |

U2 (Execution Context の配置) は、位置・寸法が GUI Map の期待の種別にないため GUI Map の対象外である (§17)。今回確認したのは選択操作の回帰 (cp.inspector.binding-create-context / cp.inspector.function-binding-constructor) だけで、配置の見た目は Step 6 で確認する。

### Checkpoint 別 (passed step / 全 step)

| Checkpoint | Phase | Run #1 | Run #2 |
| --- | --- | --- | --- |
| cp.build.application-dependencies | A | passed 28/28 | passed 28/28 |
| cp.build.deploy-template-registrar | A | passed 23/23 | passed 23/23 |
| cp.build.export-checklists | A | passed 15/15 | passed 15/15 |
| cp.build.export-configuration | A | passed 5/5 | passed 5/5 |
| cp.build.export-scaffold | A | passed 8/8 | passed 8/8 |
| cp.build.export-selection-persistence | A | passed 35/35 | passed 35/35 |
| cp.build.github-actions-scaffold | C | passed 17/17 | passed 17/17 |
| cp.build.github-actions-template-registrar | D | passed 22/22 | passed 22/22 |
| cp.completion.authoring-flow | A | passed 23/23 | passed 23/23 |
| cp.data.grid-selection | A | passed 7/7 | passed 7/7 |
| cp.data.grid-structural-edit | A | passed 11/11 | passed 11/11 |
| cp.data.runtime-readonly-column-authoring | A | passed 21/21 | passed 21/21 |
| cp.data.uuid-column-input | A | passed 13/13 | passed 13/13 |
| cp.data.value-display | B | passed 33/33 | passed 33/33 |
| cp.debug-viewer.canvas-preview | A | passed 16/16 | passed 16/16 |
| cp.debug-viewer.diagnostic-target-name | A | passed 8/8 | passed 8/8 |
| cp.debug-viewer.null-target-overwrite | A | passed 7/7 | passed 7/7 |
| cp.editor.surfaces-content | A | passed 9/9 | passed 9/9 |
| cp.editor.surfaces | A | passed 6/6 | passed 6/6 |
| cp.function-graph.edge-edit | A | passed 5/5 | passed 5/5 |
| cp.function.declaration-new-file | A | passed 14/14 | passed 14/14 |
| cp.function.declaration-registration | A | passed 9/9 | passed 9/9 |
| cp.inspector.binding-create-context | A | passed 11/11 | passed 11/11 |
| cp.inspector.binding-section | A | passed 19/19 | passed 19/19 |
| cp.inspector.bool-unset | A | passed 9/9 | passed 9/9 |
| cp.inspector.function-binding-component | A | passed 20/20 | passed 20/20 |
| cp.inspector.function-binding-constructor | A | passed 14/14 | passed 14/14 |
| cp.inspector.property-edit | A | passed 22/22 | passed 22/22 |
| cp.inspector.registry-name-validation | A | passed 19/19 | passed 19/19 |
| cp.inspector.registry-save-rejection-target | A | passed 10/10 | passed 10/10 |
| cp.inspector.save-pointer | A | passed 8/8 | passed 8/8 |
| cp.registry.column-display | A | passed 4/4 | passed 4/4 |
| cp.registry.column-unique-array | A | passed 52/52 | passed 52/52 |
| cp.registry.definition-edit | A | passed 30/30 | passed 30/30 |
| cp.registry.duplicate-name-selection | A | passed 5/5 | passed 5/5 |
| cp.registry.enum-value-display | A | passed 4/4 | passed 4/4 |
| cp.registry.enum-value-rejection | A | passed 4/4 | passed 4/4 |
| cp.registry.json-import | A | passed 24/24 | passed 24/24 |
| cp.registry.relation-identity | A | passed 21/21 | passed 21/21 |
| cp.registry.relation-join-validation | A | passed 11/11 | passed 11/11 |
| cp.registry.table-namespace | A | passed 14/14 | passed 14/14 |
| cp.renderer.asset-navigation | A | passed 4/4 | passed 4/4 |
| cp.workbench.app-explorer-programs | A | passed 3/3 | passed 3/3 |
| cp.workbench.project-open | A | passed 2/2 | passed 2/2 |
| cp.workbench.project-switch | A | passed 17/17 | passed 17/17 |
| cp.workbench.status-bar | A | passed 9/9 | passed 9/9 |
| cp.workbench.tab-title-rename | A | passed 18/18 | passed 18/18 |
| cp.workbench.views | A | passed 10/10 | passed 10/10 |

step ごとの結果は `runs/<run id>/result.yaml` と [summary.json](environment/summary.json) にある。

## 4. 失敗箇所と diagnostics

GUI 検証の失敗箇所はない。GUI Debug Tool による `roadmap.yaml` への書き込みもない。

GUI 検証外の観測が 2 件あり、Issue 419 に記録した。どちらも製品と今回の Run には影響しない。

- GUI Debug Tool.md §17 に記載の `python -m gui_debugger.cli --fixture-plan <file>` は、何も出力せず exit 0 で終わる。今回は README に記載の `python -m gui_debugger --fixture-plan <file>` を使った
- gui-debugger の単体テストは、`PYTHONUTF8=1` では 209 件実行・失敗なし・36 件 skip ([log](environment/gui-debugger-unittest.log))。既定の codepage (cp932) では `tests/test_controller.py` の 16 件が `UnicodeDecodeError` になる ([log](environment/gui-debugger-unittest-controller-default.log))。前回と同じ、テストコード側の問題である

## 5. 制約・未確認事項

- 確認したのは Windows 10・locale en・開発 build のみ。packaged build / macOS / Linux / 他 locale は未実行
- host OS の time zone も Asia/Tokyo のため、cp.data.value-display では表示タイムゾーン設定と OS 既定値の違いを区別できない
- 組み込み extension は再コンパイルしていない。`extensions/` は `0a592b4` から変更がない
- Code OSS の共有ストレージ (`~/.vscode-oss-shared`) は user-data-dir の外にあり、Run 間で共有される
- 成功した step の screenshot は Tool の仕様上保存されない。passed の根拠は `run.jsonl` と `result.yaml`
- ログ内の Windows ユーザー名だけを `<user>` に置換した

## 6. evidence

| path | 内容 |
| --- | --- |
| `runs/` | Run Artifact 8 件 (`run.jsonl` / `result.yaml`) |
| `tool/run<n>-<phase>/` | Tool window の log・status・screenshot・stdout |
| `environment/` | 開始条件、対象 commit、Fixture Plan、build・Fixture 生成・Workbench・単体テストのログ、集計 |
| `automation/` | 実行・集計スクリプト (前回と同じ。変更は対象名のみ) |
