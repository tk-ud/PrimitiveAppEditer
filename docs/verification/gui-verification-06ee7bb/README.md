# GUI Verification Cycle Step 4 — main 06ee7bb

対象 commit: `06ee7bb5a24301bdaf42c9b3a03296ae9330e34e`

## 1. 結論

全 GUI Map 41 件を独立した 2 回の Regression Run で検証し、2 回とも全 Checkpoint・全 step が passed だった。独立監査は未了であり、Step 6 は開始していない。

| Run | Checkpoint passed | Checkpoint その他 | step passed | step failed / 未実行 |
| --- | --- | --- | --- | --- |
| #1 | 41 / 41 | 0 | 636 / 636 | 0 / 0 |
| #2 | 41 / 41 | 0 | 636 / 636 | 0 / 0 |

- その他 = failed / precondition_failed / connection_error / not_applicable / stopped。集計は各 Checkpoint が宣言する profile の Workbench で得た結果による (§3)
- Run #1 と Run #2 の結果は Checkpoint・step 単位で一致した
- Retry・やり直した Run はない。未保存 Editor の分離 (`workspace_isolation`) も発生していない
- 製品コード・GUI Map・GUI Debug Tool・Fixture Generator・設計資料・roadmap.yaml は変更していない

## 2. 事前確認

| 条件 | 結果 |
| --- | --- |
| main の CI | 対象 commit で Code OSS / Monaco Editor checks / Component Fixtures / CodeQL がすべて success |
| Open PR なし | 0 件 |
| blocking Issue なし | open は #310 / #311 の 2 件。どちらも本文で「blockingとして扱わない」と明記 |
| roadmap.next | `deferred` ([roadmap-next.json](environment/roadmap-next.json)) |
| 延期対象 | `library.aws-lambda-dynamodb-real-environment` (partial) のみ。残り 179 Bundle は implemented |

両 Run の終了後も origin/main は対象 commit のままで、Open PR も 0 件だった。

## 3. 実行方法と Run 結果

GUI Map は profile を 1 つまで宣言し、Workbench の profile は起動時に固定される。そのため、前回 (main 0e5d915) と同じく 1 Run を 4 phase に分け、phase ごとに新しい Workbench を起動した。Fixture root は Run ごとに新規生成した。

| Phase | profile | 対象 | Run #1 | Run #2 | 結果 (両 Run 同じ) |
| --- | --- | --- | --- | --- | --- |
| A | invalid-template | Regression Run（全41件） | `run-20261224T233733695556Z` | `run-20261224T235012559191Z` | 38 passed / 3 precondition_failed |
| B | timezone-tokyo | cp.data.value-display | `run-20261224T234804558331Z` | `run-20261225T000039188307Z` | 1 passed |
| C | clean | cp.build.github-actions-scaffold | `run-20261224T234838383941Z` | `run-20261225T000113035926Z` | 1 passed |
| D | invalid-github-actions-template | cp.build.github-actions-template-registrar | `run-20261224T234912266519Z` | `run-20261225T000147006044Z` | 1 passed |

Phase A の precondition_failed 3 件は、Phase B〜D の対象 3 件である。profile が一致しない Workbench では実行しないという契約 (GUI Debug Tool.md §17) どおりの結果で、step は 1 つも実行されていない (pending 72)。この 3 件は Phase A の結果を成功に数えず、宣言した profile で実行した Phase B〜D の結果を最終結果とした (step 564 + 33 + 17 + 22 = 636)。

- 起動引数: `--remote-debugging-port --locale=en --disable-workspace-trust --skip-welcome --user-data-dir <profile> --extensions-dir <新規>`。profile の settings.json に `files.simpleDialog.enable: true` と `window.dialogStyle: "custom"` を設定 (§17)
- 操作は Tool window の Connect / Regression Run / Checkpoint 選択 → Run と同じ入口 (`Worker.send`) をスクリプトから呼んだ
- Run は順番に実行した。OS のクリップボードを使う Checkpoint があり、並列では互いに影響し得るため

### PR #396 で追加・変更した Checkpoint

| Checkpoint | 変更 | Run #1 | Run #2 |
| --- | --- | --- | --- |
| cp.data.runtime-readonly-column-authoring | 新規 | passed 21/21 | passed 21/21 |
| cp.registry.column-display | 新規 | passed 4/4 | passed 4/4 |
| cp.inspector.property-edit | `Serial` の期待を変更 | passed 22/22 | passed 22/22 |
| cp.data.grid-structural-edit | 冒頭コメントのみ | passed 11/11 | passed 11/11 |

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
| cp.editor.surfaces-content | A | passed 9/9 | passed 9/9 |
| cp.editor.surfaces | A | passed 6/6 | passed 6/6 |
| cp.function-graph.edge-edit | A | passed 5/5 | passed 5/5 |
| cp.function.declaration-registration | A | passed 9/9 | passed 9/9 |
| cp.inspector.binding-section | A | passed 19/19 | passed 19/19 |
| cp.inspector.function-binding-component | A | passed 20/20 | passed 20/20 |
| cp.inspector.function-binding-constructor | A | passed 14/14 | passed 14/14 |
| cp.inspector.property-edit | A | passed 22/22 | passed 22/22 |
| cp.inspector.registry-name-validation | A | passed 19/19 | passed 19/19 |
| cp.inspector.save-pointer | A | passed 8/8 | passed 8/8 |
| cp.registry.column-display | A | passed 4/4 | passed 4/4 |
| cp.registry.column-unique-array | A | passed 52/52 | passed 52/52 |
| cp.registry.definition-edit | A | passed 30/30 | passed 30/30 |
| cp.registry.duplicate-name-selection | A | passed 5/5 | passed 5/5 |
| cp.registry.enum-value-display | A | passed 4/4 | passed 4/4 |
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

失敗箇所はない。GUI Debug Tool は diagnostics を書き込まず (`diagnostics: nothing to write`)、`roadmap.yaml` の差分もない。`diagnostics.gui_debug` の 26 record は resolved 19 / wontfix 7 のままで、open / planned はない。

## 5. 制約・未確認事項

- 確認したのは Windows 10・locale en・開発 build のみ。packaged build / macOS / Linux / 他 locale は未実行
- host OS の time zone も Asia/Tokyo のため、cp.data.value-display では表示タイムゾーン設定と OS 既定値の違いを区別できない
- 組み込み extension は再コンパイルせず既存の出力を使った。前回の対象 commit `0e5d915` から `extensions/` に変更はない
- Code OSS の共有ストレージ (`~/.vscode-oss-shared`) は user-data-dir の外にあり、Run 間で共有される。今回その中身は調べていない
- 成功した step の screenshot は Tool の仕様上保存されない。passed の根拠は `run.jsonl` と `result.yaml`
- 公開用に、ログ内の Windows ユーザー名だけを `<user>` に置換した。それ以外は出力のまま

## 6. 監査で確認してほしい点

1. 4 phase の集計方法 (Phase A の precondition_failed 3 件を Phase B〜D の結果で確定したこと) が §17 の契約に合うか
2. PR #396 の新規 2 件・変更 1 件の結果が、設計した期待 (GUI Debug Tool.md §17) の確認として十分か
3. §5 の制約のもとで Step 4 の結果を確定し、Step 6 へ進めるか

## 7. evidence

| path | 内容 |
| --- | --- |
| `runs/` | Run Artifact 8 件 (`run.jsonl` / `result.yaml`) |
| `tool/run<n>-<phase>/` | Tool window の log・status・screenshot・stdout |
| `environment/` | 事前確認、対象 commit、Fixture Plan、build・Fixture 生成・Workbench のログ、集計 |
| `automation/` | 実行・集計スクリプト (前回と同じ。変更は対象名と、集計の起点を `cycle1.txt` から読む点のみ) |

再現: 対象 commit で `npm run transpile-client` を実行し、`automation/` を `.build/primitive-app-editor/gui-verify-06ee7bb/automation/` に置く。`python -m gui_debugger --fixture-plan` で同じ `gui-verify-06ee7bb/` に `plan.json` を作り、`run_cycle.sh 1 9350`、`run_cycle.sh 2 9360` の順に実行する。`E:\tmp\pae-gui-verify-06ee7bb-run<n>` が既にあると実行を拒否する。
