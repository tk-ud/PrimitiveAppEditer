# GUI再検証: 修正Bundle実装後 (f3d624b9613) の Regression Run 2回

GUI Verification Cycle step 4 (修正後の再検証)。PR #257 で検出した5件 (F1〜F5) に対して、PR #258 (設計変更) で登録し
PR #259 で実装した修正Bundle 3件の解消を、既存の GUI Debug Tool と Fixture Generator で実 Workbench に対して確認した。

- 対象 commit: `f3d624b961371ecb2f80d40d25766a726eeff921` (branch `claude/editor-inspector-input-commit`、PR #259 head。
  修正Bundle `editor.inspector-input-commit` / `tooling.gui-debugger-command-exact` / `tooling.gui-maps-step4-conformance` implemented)
- GUI Map 31件 (すべて regression: true)、Fixture Plan 32 fixture / 2 profile
- 検証中に製品コード・設計資料・GUI Map・GUI Debug Tool・Fixture Generator は変更していない。Retry なし

## 1. 実行環境・起動条件

前回 (`docs/verification/gui-reverification-f2a17b4/README.md` §2) と同じ。

- Windows 10 Home (19045)、host time zone Tokyo Standard Time / Node v24.18.0 / Python 3.12.0、PySide6 6.8.1、Playwright 1.49.1 / Electron 43.7.3
- `npm run transpile-client` (exit 0、`environment/transpile.log`)、dev 起動 `scripts\code.bat`
- 起動引数: `--remote-debugging-port=<port> --locale=en --disable-workspace-trust --skip-welcome --user-data-dir <root>/<fixture>+<profile>.user-data --extensions-dir <root>/extensions-<a|b> <初回Fixture>`
- profile settings に `files.simpleDialog.enable: true` / `window.dialogStyle: "custom"` を追記 (`automation/profile_settings.py`)
- Fixture root: Run ごとに `generate.ts --plan` で新規生成 (`E:\tmp\pae-gui-reverify-fix-run1` / `-run2`)
- Tool 操作: GUI Debug Tool window の `Worker.send` で Connect → Regression Run / Checkpoint 選択 → Run (`automation/drive_tool.py`)
- Phase A: invalid-template profile の Workbench で全31件の Regression Run (cp.data.value-display は user-data-dir 不一致で
  precondition_failed、Fixture 未使用)。Phase B: timezone-tokyo profile の新 Workbench で cp.data.value-display を単体 Run。
  value-display の最終結果は Phase B。

## 2. Run ID

| Run | Phase | Run ID | CDP port | 結果 |
| --- | --- | --- | --- | --- |
| #1 | A (Regression Run) | `run-20261208T140616569323Z` | 9250 | 30 passed / 1 precondition_failed (value-display) |
| #1 | B (value-display) | `run-20261208T141459013085Z` | 9251 | failed (s06) |
| #2 | A (Regression Run) | `run-20261208T141721715232Z` | 9252 | 30 passed / 1 precondition_failed (value-display) |
| #2 | B (value-display) | `run-20261208T142541893175Z` | 9253 | failed (s06) |

Run #2 は新しい Fixture root・新しい Workbench (新しい profile) の独立 Run。結果は Run #1 と Checkpoint / step 単位で一致した。

## 3. 結果件数 (各 Run の最終結果、Run #1・#2 で同一)

| | passed | failed | 未実行 | not_applicable | precondition_failed | connection_error | 合計 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Checkpoint | 30 | 1 (data.value-display) | - | 0 | 0 | 0 | 31 |
| Step | 442 | 1 | 12 | - | - | - | 455 |

未実行 step 12件 (value-display s07〜s11) は成功として扱っていない。Phase A の value-display precondition_failed は
最終結果にも成功にも数えていない (Phase B で実行)。

## 4. 修正対象5件の再検証結果

| # | record | step | Run #1 | Run #2 | 判定 |
| --- | --- | --- | --- | --- | --- |
| F1 | `gd-20261208T122627Z-cp.inspector.save-pointer-s07` | s07 (Save pointer click 1回) | passed (Checkpoint passed) | passed (Checkpoint passed) | 解消 |
| F2 | `gd-20261208T122802Z-cp.registry.table-namespace-s12` | s12 | passed (Checkpoint passed) | passed (Checkpoint passed) | 解消 |
| F3 | `gd-20261208T122740Z-cp.registry.relation-identity-s21` | s21 (Registry view、Relation UUID) | passed (Checkpoint passed) | passed (Checkpoint passed) | 解消 |
| F4 | `gd-20261208T122949Z-cp.workbench.views-s01` | s01 (group.explorer eq 3 + 各 eq 1) | passed (Checkpoint passed) | passed (Checkpoint passed) | 解消 |
| F5 | `gd-20261208T123201Z-cp.data.value-display-s03` | s03 (`2026-11-01T09:00`) | passed | passed | s03 は解消。Checkpoint は s06 で failed (§5) |

- F2: cp.build.export-checklists s13 (同じ `View: Close Editor`) も両 Run で passed。完全一致選択により
  `View: Close Editor` (workbench.action.closeActiveEditor) が実行されている (Tool 側は `investigation/command-exact-probe.*` で、
  `View: Close All Editor Groups` が recently used で先頭にある状態から editor 1件だけが閉じることを確認)。
- F5: s06 / s07 の正規化形式の期待値 (`2026-12-01T10:00`) は、s06 で入力値自体が `202610-12-01T00:00` になったため
  正規化の検証には到達していない (s06 は値不一致で failed、s07 は未実行)。

## 5. 新規 failure: cp.data.value-display s06 (両 Run で再現)

```text
kind      expectation_failed
expected  input_value == '2026-12-01T10:00'
actual    '202610-12-01T00:00'
record    gd-20261208T141505Z-cp.data.value-display-s06 (state open、occurrences 2、GUI Debug Tool が記録)
```

s03 が F5 で失敗していたため、Step 4 (f2a17b46d2b) では s04 以降が実行されず観測されていなかった step である。

原因の切り分け (`investigation/datetime-local-probe.*`、Run 外の scratch Workbench、同じ Electron の Chromium):
GUI Map s05a〜s05o と同じ key 列 (`1 2 0 1 2 0 2 6 1 0 0 0 0 0 A`) を、`step=1`、値 `2026-11-01T09:00` の素の
`<input type="datetime-local">` (listener なし) に focus 後 press すると、同じ `202610-12-01T00:00` になる。
year segment は4桁入力後に次の segment へ進まず (最大6桁を受け付ける)、hour の `1 0` が year に入る。

- 製品コード (F1 の `input` 確定を含む) に依存しない: listener なし / `input` listener ありで同じ値
- GUI Map の s05 の前提 (「each completed segment advances to the next」) が year segment で成立しない。GUI Map の操作手順の不備と判断する
- 修正は Owner 判断 (step 5) の対象。本検証では GUI Map を変更していない。Step 6 には移行しない

s06 の screenshot (`runs/run-20261208T141459013085Z/screenshots/cp.data.value-display/s06.png`) では、Joined At Control が
`12/01/202610 12:00:00 AM` を表示し、`Not a valid timestamp value.` の Inline Message が出ている (入力中の Edit Value が Inline
Validation される F1 の挙動)。

## 6. diagnostics (GUI Debug Tool による記録)

- 新規 open record 1件: `gd-20261208T141505Z-cp.data.value-display-s06` (Run #1 Phase B で生成、Run #2 Phase B で occurrences 2)
- F1〜F5 の5件は再発せず (同 fingerprint の追加なし)。state は planned のまま (Tool は state を変更しない)
- planned → resolved は設計変更 PR (Owner 承認) で行う (GUI Debug Tool.md §12 State)

## 7. 未検証

- value-display s07〜s11 (Grid 表示更新 / date 入力 / 保存後表示) は s06 の失敗により未実行
- host OS の time zone が Asia/Tokyo のため、profile の表示タイムゾーン設定と OS 既定の区別はこの環境では観測できない
- packaged build / macOS / Linux / 他 locale は未実行

## 8. 構成

| path | 内容 |
| --- | --- |
| `runs/` | Run Artifact 4件 (result.yaml / run.jsonl / screenshots) |
| `tool/` | 各 Phase の Tool window log・events・status・screenshot、stdout |
| `environment/` | target-commit、plan.json、transpile.log、fixtures-generate-run*.log、workbench-run*.log、summary.txt |
| `automation/` | Tool window 操作 (`drive_tool.py`)、profile settings 追記 (`profile_settings.py`) |
| `investigation/` | command 完全一致の実 Workbench 確認 (`command-exact-probe.*`)、command value 10種の label 確認 (`command-labels-probe.*`)、datetime-local key 入力の切り分け (`datetime-local-probe.*`)。いずれも Run 外の scratch Workbench / profile |
