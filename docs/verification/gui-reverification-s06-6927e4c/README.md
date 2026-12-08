# GUI再検証: value-display s06 修正Bundle実装後 (6927e4c27f9) の Regression Run 2回

GUI Verification Cycle step 4 (修正後の再検証)。PR #259 の再検証 (`docs/verification/gui-reverification-fix-f3d624b`) で新たに
失敗した `cp.data.value-display` s06 に対して、PR #261 (設計変更) で登録し本PRで実装した修正Bundle
`tooling.gui-maps-value-display-segment` の解消を、既存の GUI Debug Tool と Fixture Generator で実 Workbench に対して確認した。

- 対象 commit: `6927e4c27f9` (branch `claude/gui-maps-value-display-segment`。`tooling.gui-maps-value-display-segment` implemented)
- 修正方針: PR #259 の Owner コメント (GUI Map 側の不具合は AI 判断で修正方針を確定してよい) に従う
- GUI Map 31件 (すべて regression: true)、Fixture Plan 32 fixture / 2 profile (前回と同一の plan)
- 検証中に製品コード・設計資料・GUI Map・GUI Debug Tool・Fixture Generator は変更していない。Retry なし

## 1. 実行環境・起動条件

前回 (`docs/verification/gui-reverification-fix-f3d624b/README.md` §1) と同じ。

- Windows 10 Home (19045)、host time zone Tokyo Standard Time / Python 3.12.0、Playwright 1.49.1 / Code OSS dev (Chromium 150.0.7871.250)
- `npm run transpile-client` (exit 0、`environment/transpile.log`)、dev 起動 `scripts\code.bat`
- 起動引数: `--remote-debugging-port=<port> --locale=en --disable-workspace-trust --skip-welcome --user-data-dir <root>/<fixture>+<profile>.user-data --extensions-dir <root>/extensions-<a|b> <初回Fixture>`
- profile settings に `files.simpleDialog.enable: true` / `window.dialogStyle: "custom"` を追記 (`automation/profile_settings.py`)
- Fixture root: Run ごとに `generate.ts --plan` で新規生成 (`E:\tmp\pae-gui-reverify-s06-run1` / `-run2`)
- Tool 操作: GUI Debug Tool window の `Worker.send` で Connect → Regression Run / Checkpoint 選択 → Run (`automation/drive_tool.py`)。
  1 Run の手順全体は `automation/run_cycle.sh` (Fixture 生成 → Phase A → Phase B、Workbench は Phase ごとに新規起動・終了)
- Phase A: invalid-template profile の Workbench で全31件の Regression Run (cp.data.value-display は user-data-dir 不一致で
  precondition_failed、Fixture 未使用)。Phase B: timezone-tokyo profile の新 Workbench で cp.data.value-display を単体 Run。
  value-display の最終結果は Phase B

## 2. Run ID

| Run | Phase | Run ID | CDP port | 結果 |
| --- | --- | --- | --- | --- |
| #1 | A (Regression Run) | `run-20261208T163909684931Z` | 9270 | 30 passed / 1 precondition_failed (value-display) |
| #1 | B (value-display) | `run-20261208T164723030283Z` | 9271 | passed (33 step) |
| #2 | A (Regression Run) | `run-20261208T164826890055Z` | 9272 | 30 passed / 1 precondition_failed (value-display) |
| #2 | B (value-display) | `run-20261208T165635852966Z` | 9273 | passed (33 step) |

Run #2 は新しい Fixture root・新しい Workbench (新しい profile) の独立 Run。結果は Run #1 と Checkpoint / step 単位で一致した。

## 3. 結果件数 (各 Run の最終結果、Run #1・#2 で同一)

| | passed | failed | 未実行 | not_applicable | precondition_failed | connection_error | 合計 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Checkpoint | 31 | 0 | 0 | 0 | 0 | 0 | 31 |
| Step | 456 | 0 | 0 | - | - | - | 456 |

- Step 456 = Phase A の value-display 以外 423 + Phase B の value-display 33 (前回 455 から s05h1 の1 step 増)
- Phase A の value-display precondition_failed は最終結果にも成功にも数えていない (Phase B で全 step 実行)

## 4. 再検証結果

| record | step | Run #1 | Run #2 | 判定 |
| --- | --- | --- | --- | --- |
| `gd-20261208T141505Z-cp.data.value-display-s06` | s06 (input_value `2026-12-01T10:00`、valid、Save enabled) | passed | passed | 解消 |
| `gd-20261208T123201Z-cp.data.value-display-s03` (F5) | s03 (`2026-11-01T09:00`) / s06・s07 (`2026-12-01T10:00`) | passed | passed | 解消 (正規化形式の期待値を s03 / s06 / s07 で確認) |

- s07 (Save 後の Grid `2026-12-01 10:00:00 (Asia/Tokyo UTC+09:00)`、Inspector `2026-12-01T10:00`、draft なし、Save disabled)、
  s10 / s11 (date `1999-12-31` の入力・保存後表示) も両 Run で passed。前回未実行だった s07〜s11 はすべて実行された
- 前回解消した F1〜F4 (save-pointer s07、table-namespace s12、relation-identity s21、views s01) と export-checklists s13 も両 Run で passed

## 5. 修正内容と切り分け

- `maps/cp.data.value-display.yaml`: year (`2 0 2 6`、s05h) の後に s05h1 press `ArrowRight` を追加し、hour segment へ明示的に移動する。
  期待値・比較精度は変更せず、step の削除・assert の緩和はない。冒頭コメントに year segment の例外を記述
- `investigation/datetime-local-segment-probe.*` (Run 外の scratch Workbench、listener なしの素の `<input type="datetime-local" step=1>`):
  - 修正前の key 列 → `202610-12-01T00:00` (前回 s06 の actual と同じ)
  - year の後に `ArrowRight` → `2026-12-01T10:00`
  - date `1 2 3 1 1 9 9 9` → `1999-12-31` (year が最後の segment のため移動不要)
- 製品コードは変更していない (PR #259 head からの差分は GUI Map・test・設計資料・roadmap のみ)

## 6. diagnostics (GUI Debug Tool による記録)

- 両 Run とも新規 record なし・occurrences 更新なし (`diagnostics: nothing to write`、roadmap.yaml は Run 前後で不変)
- s06 record と F5 s03 record の state は planned のまま (Tool は state を変更しない)。
  planned → resolved は別の設計変更 PR (Owner 承認) で行う (GUI Debug Tool.md §12 State)

## 7. 未検証

- host OS の time zone が Asia/Tokyo のため、profile の表示タイムゾーン設定と OS 既定の区別はこの環境では観測できない
- packaged build / macOS / Linux / 他 locale は未実行

## 8. 構成

| path | 内容 |
| --- | --- |
| `runs/` | Run Artifact 4件 (result.yaml / run.jsonl。失敗 step がないため screenshot なし) |
| `tool/` | 各 Phase の Tool window log・events・status・screenshot、stdout |
| `environment/` | target-commit、plan.json、transpile.log、fixtures-generate-run*.log、workbench-run*.log、cycle*.txt、summary.txt |
| `automation/` | Tool window 操作 (`drive_tool.py`)、profile settings 追記 (`profile_settings.py`)、1 Run の手順 (`run_cycle.sh`)、集計 (`summ.py`) |
| `investigation/` | datetime-local の key 列の切り分け (`datetime-local-segment-probe.*`、Run 外の scratch Workbench / profile) |
