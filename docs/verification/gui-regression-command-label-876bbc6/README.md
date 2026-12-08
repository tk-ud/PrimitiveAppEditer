# GUI回帰検証: command の label 拘束 (876bbc67787、PR #259 監査指摘の修正)

PR #259 の AUDIT NG (head `f5b9875bad8`) の固定scope修正に対する GUI回帰検証。
`tooling.gui-debugger-command-exact` の `PlaywrightDriver._run_command` が、label 照合後に候補の位置 (`locator(row).nth(index)`) を
click 対象にしていた点を、正規化した完全一致 label に拘束した locator へ修正した (commit `876bbc67787`)。

- 対象 commit: `876bbc67787748acb62c0986fe22f5595360760c` (branch `claude/editor-inspector-input-commit`)
- 製品コード・GUI Map・設計資料・Fixture Generator は変更していない。検証中に Tool / GUI Map を変更していない。Retry なし
- 本 head は value-display s06 の修正 (`tooling.gui-maps-value-display-segment`、PR #262) を含まないため、
  cp.data.value-display は s06 で失敗する (`docs/verification/gui-reverification-fix-f3d624b` と同じ既知の結果)

## 1. 修正内容

- click 対象 = `.quick-input-list .monaco-list-row` のうち、IconLabel name (`.quick-input-list-row > .monaco-icon-label .monaco-icon-name-container`)
  の text 全体が value と一致する行 (whitespace 正規化、正規表現 `^\s*w1\s+w2…\s*$`)。位置 index を使わない
- Playwright は試行ごとに locator を再解決するため、照合後に候補一覧が再描画・並べ替えされても同じ label の行を click する
- click 時に同じ label の行が2件以上 → strict mode error、0件 → timeout。いずれも palette を閉じ、何も実行せず operation_error
- 修正前は、poll が入力完了前に描画された候補一覧 (stale list) で照合した位置を使う場合もあった (stand-in で確認)

## 2. テスト

| test | 修正前 (f5b9875bad8) | 修正後 |
| --- | --- | --- |
| `test_list_reordered_after_the_match_still_runs_the_entry_with_the_label` (照合後・click 前に並べ替え) | failed (stale index `nth(5)` の click が timeout) | passed |
| `test_duplicate_label_appearing_after_the_match_is_operation_error_and_nothing_runs` (照合後・click 前に同名候補追加) | failed (palette が開いたまま) | passed |
| 既存 stand-in / runner 6件 | passed | passed |

- `python -m unittest tests.test_command_action tests.test_runner tests.test_step_reload`: 40 tests OK (3回連続で test_command_action 8件 OK)
- `python -m unittest discover -s tests`: 失敗45件 = Windows 既知の環境依存 (os.killpg / cp932 / temp path) のみ。修正による増加なし

## 3. GUI回帰 Run (独立 3 Run、各 Run で新しい Fixture root・新しい Workbench)

| Run | Phase A (Regression Run) | Phase B (value-display) | command step |
| --- | --- | --- | --- |
| #1 | `run-20261208T172623634903Z`: 28 passed / 3 precondition_failed | `run-20261208T173542866654Z`: failed (s06) | 62 passed / 4 未実行 |
| #2 | `run-20261208T173649024624Z`: 30 passed / 1 precondition_failed (value-display) | `run-20261208T174500509799Z`: failed (s06) | 65 / 65 passed |
| #3 | `run-20261208T174702929130Z`: 30 passed / 1 precondition_failed (value-display) | `run-20261208T175602796753Z`: failed (s06) | 65 / 65 passed |

- Run #2・#3 の最終結果: Checkpoint 30 passed / 1 failed (cp.data.value-display s06、既知)。Step 442 passed / 1 failed / 12 未実行。
  `docs/verification/gui-reverification-fix-f3d624b` (f3d624b9613) と Checkpoint / step 単位で一致
- command step: 30 GUI Map の 65 step (View: Show *、File: Open Folder...、View: Close Editor) がすべて passed。
  cp.registry.table-namespace s11 / s12、cp.build.export-checklists s13 (View: Close Editor) を含む
- 未実行・precondition_failed は成功として扱っていない

### Run #1 の precondition_failed 2件 (cp.build.export-checklists / cp.build.export-configuration)

- export-checklists: Workspace 切替 (Run 開始後最初の Checkpoint 間切替) が 3.6s で opened と判定された後 (他の切替は約6s)、window reload が
  約34s かかり (Extension host 終了 17:26:39、新 window の log 再開 17:27:08)、`Project: Ready` 待ち (30s、17:27:04 まで) を超えた
- export-configuration: 直後の Open Folder が reload 中の window に対して行われ、切替が成立しなかった。以降の Checkpoint は正常
- Workspace 切替 (Open Folder) は `_run_command` を使わない別経路 (driver.py の Open Folder 処理、本修正で未変更)。
  2件の Checkpoint の command step は未実行で、本修正の command 選択は関与していない
- 切替判定のタイミング (Per-Checkpoint Workspace) の事象として記録する。固定scope外のため本PRでは修正しない。
  2件を未実行のまま成功に数えず、代わりに独立 Run #3 を追加し、3 Run すべてを報告する

## 4. diagnostics

- GUI Debug Tool が `gd-20261208T141505Z-cp.data.value-display-s06` (state open、本 head は修正前の GUI Map) の last_seen / occurrences (5) /
  artifacts.run を更新した (commit `d9a873b4eff`)。新規 record なし。state は Tool が変更しない

## 5. 構成

| path | 内容 |
| --- | --- |
| `runs/` | Run Artifact 6件 (result.yaml / run.jsonl / screenshots) |
| `tool/` | 各 Phase の Tool window log・events・status・screenshot、stdout |
| `environment/` | target-commit、plan.json、transpile.log、fixtures-generate-run*.log、workbench-run*.log、cycle*.txt、summary.txt |
| `automation/` | `drive_tool.py`、`profile_settings.py`、`run_cycle.sh` (TAG=gui-reverify-cmdlabel)、`summ.py` |
