# GUI Verification Cycle Step 4 — main 0e5d915

対象 commit: `0e5d9156a97df2abc7023d2b979959663610434f`

## 1. 結論

全 GUI Map 39 件を独立した 2 回の Regression Run で検証し、2 回とも全 Checkpoint・全 step が passed だった。独立監査は未了であり、Step 6 は開始していない。

| Run | Checkpoint passed | Checkpoint その他 | step passed | step failed / 未実行 |
| --- | --- | --- | --- | --- |
| #1 | 39 / 39 | 0 | 611 / 611 | 0 / 0 |
| #2 | 39 / 39 | 0 | 611 / 611 | 0 / 0 |

- その他 = failed / precondition_failed / connection_error / not_applicable / stopped。集計は各 Checkpoint が宣言する profile の Workbench で得た結果による (§3)
- Run #1 と Run #2 の結果は Checkpoint・step 単位で一致した
- Retry・やり直した Run はない。未保存 Editor の分離 (`workspace_isolation`) も発生していない
- 製品コード・GUI Map・GUI Debug Tool・Fixture Generator・設計資料・roadmap.yaml は変更していない

## 2. 事前確認

| 条件 | 結果 |
| --- | --- |
| main の CI | 対象 commit で Code OSS / Monaco Editor checks / Component Fixtures / CodeQL がすべて success |
| Open PR なし | **開始時は不成立**。Dependabot の 2 件 (#385 / #386、CI workflow のみ変更) が open だった。Owner に確認し、open のまま開始する承認を得た |
| blocking Issue なし | open は #310 / #311 の 2 件。どちらも本文で「blockingとして扱わない」と明記 |
| roadmap.next | `deferred` ([roadmap-next.json](environment/roadmap-next.json)) |
| 延期対象 | `library.aws-lambda-dynamodb-real-environment` (partial) のみ。残り 174 Bundle は implemented |

**検証中の main の変化**: Run #1 の開始直後に #386 と #385 が merge され、main は `bfc328181fc` になった。対象 commit との差分は `.github/workflows/codeql.yml` と `.github/workflows/library-release.yml` だけである。検証は最後まで `0e5d915` の working tree で行い、`bfc328181fc` では GUI 検証をしていない。

## 3. 実行方法と Run 結果

GUI Map は profile を 1 つ宣言し、Workbench の profile は起動時に固定される。そのため 1 Run を 4 phase に分け、phase ごとに新しい Workbench を起動した。Fixture root は Run ごとに新規生成した。

| Phase | profile | 対象 | Run #1 | Run #2 | 結果 (両 Run 同じ) |
| --- | --- | --- | --- | --- | --- |
| A | invalid-template | Regression Run（全39件） | `run-20261224T063440723745Z` | `run-20261224T064700705514Z` | 36 passed / 3 precondition_failed |
| B | timezone-tokyo | cp.data.value-display | `run-20261224T064443358365Z` | `run-20261224T065653106804Z` | 1 passed |
| C | clean | cp.build.github-actions-scaffold | `run-20261224T064517284085Z` | `run-20261224T065726828998Z` | 1 passed |
| D | invalid-github-actions-template | cp.build.github-actions-template-registrar | `run-20261224T064551090875Z` | `run-20261224T065800800400Z` | 1 passed |

Phase A の precondition_failed 3 件は、Phase B〜D の対象 3 件である。profile が一致しない Workbench では実行しないという契約 (GUI Debug Tool.md §17) どおりの結果で、step は 1 つも実行されていない。この 3 件は Phase A の結果を成功に数えず、宣言した profile で実行した Phase B〜D の結果を最終結果とした。

- 起動引数: `--remote-debugging-port --locale=en --disable-workspace-trust --skip-welcome --user-data-dir <profile> --extensions-dir <新規>`。profile の settings.json に `files.simpleDialog.enable: true` と `window.dialogStyle: "custom"` を設定 (§17)
- 操作は Tool window の Connect / Regression Run / Checkpoint 選択 → Run と同じ入口 (`Worker.send`) をスクリプトから呼んだ
- Run は順番に実行した。OS のクリップボードを使う Checkpoint があり、並列では互いに影響し得るため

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

失敗箇所はない。GUI Debug Tool は diagnostics を書き込まず、`roadmap.yaml` の差分もない。

前回 (main b3aee53) の失敗 3 件は、同じ step が両 Run で passed になった。

| record (state: planned) | 今回の結果 |
| --- | --- |
| `gd-20261210T043251Z-cp.build.deploy-template-registrar-s18` | Run #1 / #2 とも passed |
| `gd-20261210T043314Z-cp.build.export-checklists-s14` | Run #1 / #2 とも passed |
| `gd-20261210T043402Z-cp.build.export-selection-persistence-s08` | Run #1 / #2 とも passed |

state は `planned` のまま変更していない。`resolved` への変更には Owner 承認の design_change PR が必要である (§12 State)。

## 5. 制約・未確認事項

- 確認したのは Windows 10・locale en・開発 build のみ。packaged build / macOS / Linux / 他 locale は未実行
- host OS の time zone も Asia/Tokyo のため、cp.data.value-display では表示タイムゾーン設定と OS 既定値の違いを区別できない
- Code OSS の共有ストレージ (`~/.vscode-oss-shared`) は user-data-dir の外にあり、Run 間で共有される。終了後の中身は最近開いたフォルダの履歴、chat の集計値、storage 管理用の key だけで、Primitive App Editor の状態は含まれなかった
- 成功した step の screenshot は Tool の仕様上保存されない。passed の根拠は `run.jsonl` と `result.yaml`
- 公開用に、ログ内の Windows ユーザー名だけを `<user>` に置換した。それ以外は出力のまま

## 6. 監査で確認してほしい点

1. 4 phase の集計方法 (Phase A の precondition_failed 3 件を Phase B〜D の結果で確定したこと) が §17 の契約に合うか
2. 対象を `0e5d915` に固定した結果を、workflow だけが異なる現在の main の Step 4 結果として扱えるか
3. 開始時に Open PR 2 件が残っていた例外の扱い
4. planned の 3 record を resolved にする design_change の要否

## 7. evidence

| path | 内容 |
| --- | --- |
| `runs/` | Run Artifact 8 件 (`run.jsonl` / `result.yaml`) |
| `tool/run<n>-<phase>/` | Tool window の log・status・screenshot・stdout |
| `environment/` | 事前確認、対象 commit、Fixture Plan、build・Fixture 生成・Workbench のログ、集計 |
| `automation/` | 実行・集計スクリプト |

再現: 対象 commit で `npm run transpile-client` を実行し、`automation/` を `.build/primitive-app-editor/gui-verify-0e5d915/automation/` に置く。`python -m gui_debugger --fixture-plan` で同じ `gui-verify-0e5d915/` に `plan.json` を作り、`run_cycle.sh 1 9330`、`run_cycle.sh 2 9340` の順に実行する。`E:\tmp\pae-gui-verify-0e5d915-run<n>` が既にあると実行を拒否する。
