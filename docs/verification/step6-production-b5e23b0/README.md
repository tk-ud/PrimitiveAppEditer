# Step 6 Application制作・実運用品質検証 (再検証) 報告 — 業務管理アプリ (main b5e23b0)

- 対象 commit: `b5e23b0a8167d964314bd814012e1fd2a94cf4e6`
- 実施日: 2026-12-28 (JST)。AI による操作であり、人間による操作性の評価は含まない
- 要求仕様: `業務管理アプリ.md`、`業務管理アプリ-在庫管理.md`、`business-app-contract/`
- 前回の報告: [step6-production-4637c82](../step6-production-4637c82/)。直前の Step 4: [gui-verification-f31a000](../gui-verification-f31a000/)

## 1. 結論

**空の Project からの制作、Build、初回 Deploy、Registry 変更後の再 Deploy、業務操作が成立した。前回の U1 / U2 と、Enum 値の保存拒否の理由表示は、制作した Application の Project で解消を確認した。**

**製品の新しい不具合は見つからなかった。** Core、設計資料、roadmap.yaml、diagnostics は変更していない。未確認の項目は §5 にある。

| 工程 | 結果 |
| --- | --- |
| 空の Project からの制作 (Registry / Raw Data / Function / Renderer / C# / Next.js) | 完了 |
| Runtime Preview | 完了。確認範囲は §5 |
| Build / Export | 完了 (Release 1、106 files) |
| Docker による初回 Deploy | 成功 |
| API・UI・業務操作 | 全スイート合格 (§4) |
| Registry 変更後の再 Build / 再 Deploy (Release 2) | 成功 |
| 競合・失敗する再 Deploy 7 件 | すべて仕様どおり拒否 |
| AWS 実環境 | 未実施 (Owner 判断により延期) |

JSON Contract 148 件の対応は [contract-coverage.json](evidence/contract-coverage.json) (pass 148)。読むときの条件は §4 と §7 にある。

## 2. 開始条件

[start-conditions](evidence/start-conditions/) に記録した。Step 4 の evidence PR 420 は独立監査を経て merge 済み、Open PR は 0 件、開始時の Open Issue は将来候補の 310 / 311 と Step 4 で起票した 419、`contract_test.py` は PASS、Docker 29.5.3 が稼働。

main の CI は、Code OSS / Monaco Editor checks / Component Fixtures が success。CodeQL は [main-ci.json](evidence/start-conditions/main-ci.json) の取得時点で実行中であり、成功とは数えていない。

## 3. 重点項目

| 項目 | 結果 | 今回の観測 | evidence |
| --- | --- | --- | --- |
| U1 保存拒否の原因行 | **解消** | `Kana` が空の行がある状態で `Not null` を保存すると、`Not saved: Employees · Seed Employee · Kana: null does not satisfy 'Not null'.` と Table・行・列を示す。入力は未保存の下書きとして残る | [60b](evidence/screenshots/60b-c03-not-null-rejected.png)、[log](evidence/logs/gui-u1-not-null.log) |
| U2 Execution Context の配置 | **解消** | Inspector 幅 232 / 292 (既定) / 460px のすべてで、各選択肢のチェックボックスとラベルが同じ行にある。幅が足りない 232 / 292px では `backend` が項目ごと次の行へ移る | [狭](evidence/screenshots/19-u2-narrow.png)、[既定](evidence/screenshots/19-u2-default.png)、[広](evidence/screenshots/19-u2-wide.png)、[座標](evidence/logs/gui-u2-widths.log) |
| Enum 値の保存拒否の理由 | **表示される** | 使用中の `Active` を削除すると、値の一覧の直下に `The change was not saved: Employees · Seed Employee · Current Status: "active" (enum) is not a value of enum 'Items Status'.` と表示され、値は変わらない。次に保存できた編集で表示が消える | [拒否](evidence/screenshots/66-enum-value-rejected.png)、[解除](evidence/screenshots/66b-enum-message-cleared.png)、[log](evidence/logs/gui-enum-cleared.log) |

### 3.1 前回未確認だった項目

| 項目 | 結果 |
| --- | --- |
| Preview の拒否表示の対象名 | **確認**。UUID に続けて `(…: Employees · Seed Employee · Score)` と対象名を併記する。null の Target への overlay で拒否を起こした (App Editer.md §21 の仕様どおりの拒否) ([68](evidence/screenshots/68-preview-reject-names.png)) |
| null の Target への overwrite (text 以外) | **double / bool を確認**。`Score = 2.5`、`Flag = true` で確定し、Raw Data は空のまま ([67](evidence/screenshots/67-null-double-bool.png)、[log](evidence/logs/gui-preview-null-targets.log)) |
| `Set Kana` の Deploy 後の動作 | **未確認**。生成された Runtime 画面 `/` は、この Application 自身の middleware が `/search` へ転送するため開けない ([log](evidence/logs/app-root-page.log)) |

### 3.2 以前の解消済み項目

次はいずれも解消のままだった: null への overwrite (text)、Execution Context 未選択の警告と Build 拒否、Build Validation の Function 名併記、必須 bool の `Not set` 表示、新規 Function 宣言の案内、N-01 (Raw Data 除外の保持)。

### 3.3 再 Deploy (Release 1 → 2)

Editor で Enum `department_kind`、Table `departments`、列 `employees.department` を追加し、Deploy Configuration.md §5 の手順で更新した ([r2-update-deploy.log](evidence/logs/r2-update-deploy.log))。

| 確認 | 結果 |
| --- | --- |
| migrate 前の新 API | Schema Version Check で起動を拒否 (exit 1) |
| `--plan` | DB の内容は全 Table で不変 |
| `--apply` / 再実行 | Release 2 を 1 回だけ適用。再実行では変化なし |
| `--apply` の 3 並列実行 | 1 process だけが DDL を実行 |
| 更新後 | 既存の行・履歴を保持、Seed は再投入されない、更新前の状態へ復元できる、新しい Table / 列 / Enum を使える (4 / 4) |
| backup | `pg_restore` した DB が更新前の状態と一致 |

### 3.4 競合・失敗する再 Deploy

Project のコピーを Editor で変更して Export し、DB の複製に対して実行した。04-04 と 04-11 は同じ Export を使った。

| Case | 状況 | 結果 |
| --- | --- | --- |
| TC-BA-04-03 | null 行のある列を NOT NULL にする | pass |
| TC-BA-04-04 | 同じ label を両側で変更し、列も追加 | pass |
| TC-BA-04-09 | Application が変更した Table を Editor が削除 | pass |
| TC-BA-04-10 | Application が Editor 由来の列を改名し、その後戻す | pass |
| TC-BA-04-11 | 同名の列を両側で追加 | pass |
| TC-BA-04-12 | Application の列が使用中の Enum 値を Editor が削除 | pass |
| TC-BA-04-13 | Schema 変更を伴わない競合 | pass |

## 4. 検証結果

| スイート | Release 1 | Release 2 |
| --- | --- | --- |
| API | 66 / 66 | 66 / 66 |
| 在庫 | 26 / 26 | 26 / 26 |
| UI (Chromium) | 19 / 19 | 19 / 19 |
| エラー応答 | 2 / 2 | 2 / 2 |
| 静的検査・仕様の表との比較 | 7 / 7 | 7 / 7 |
| DB 停止・再作成・設定欠落 | 3 / 3 | 3 / 3 |
| Deploy / reg | 18 / 18 | 18 / 18 |
| 契約の語彙・全エラーコードの観測 | — | 4 / 4 |

別に、再 Deploy 後の確認 4 / 4、競合 7 / 7、並列 apply と backup 復元 2 / 2、更新直前の DB の複製での更新の再実行 1 / 1。結果は [release-1](evidence/logs/release-1/)、[release-2](evidence/logs/release-2/)、[logs](evidence/logs/)、画面は [app-r2](evidence/screenshots/app-r2/)。

結果を読むときの注意:

- Deploy / reg のスイートは container ではなく、Export した API コードをホストで build して使った
- アクセストークンの自動更新は、401 `token_expired` をブラウザ側で注入して確認した。15 分の経過は待っていない
- TC-BA-28-01 は、Release 2 の各スイートの応答に全 code が現れたことの確認である
- TC-BA-09-03 と TC-INV-01-03 は、他のケースの結果から判定した ([coverage-notes.json](tests/coverage-notes.json))
- TC-BA-00-03 は route、Table、Enum 値、エラーコードだけの照合である

## 5. 発見事項と未確認の範囲 (Step 7 の入力)

製品の新しい不具合は 0 件。Step 7 へ渡す修正候補は、Step 4 で見つけた文書と test code の 2 件 (Issue 419) だけである。

未確認の範囲:

- AWS 実環境、人間による操作性の評価、アクセストークンの実時間での期限切れ
- Preview は Raw Data 2 行、Renderer 2 件 (Gauge / Text) と、Function Binding (text / double / bool) だけを試した。null への overwrite のほかの value kind は、この検証では試していない
- 手書きの Next.js 画面と C# の業務処理は Preview の対象外で、Deploy 後に検証した
- `Set Kana` の Deploy 後の動作 (§3.1)

## 6. 途中の失敗と修正

いずれも検証 script の問題で、Core と Application のコードは修正していない。

| 失敗 | 原因 | 対応 |
| --- | --- | --- |
| U2 の幅の測定の初回 | 境界線の drag が外れ、幅が変わっていなかった | script を直して測り直した。`gui-t35u.log` の narrow / wide の記録は無効で、幅の根拠は `gui-u2-widths.log` だけである |
| double / bool の Binding 作成の初回 | 入力欄の名前の指定誤り | 直して実行。その後、新しい Project コピーで最初から実行し直して log を残した |
| `build-c09.log` の Traceback | Table 削除の Decision を選ぶ前に script が Build を押した。Editor は仕様どおりボタンを無効にしていた | 続く `c09b.py` で Decision を記録して Export |
| Employees の未保存の行の消失 | 保存しないまま script が次の操作へ進んだ | 行を追加し直した |

## 7. 開示

- Application コードは前回の [application-source](../step6-production-4637c82/application-source/) と同一で、空の Project に Editor 経由で入れ直した。違いは Registry metadata の `departments` の UUID だけである (Editor が生成するため)。重複を避け、ここには[変更した metadata](application-source/config/application.registry-metadata.json) と全 file の [SHA256SUMS](application-source/SHA256SUMS) だけを置いた。Release 1 の metadata には `departments` の項目を含めていない
- Editor は f31a000 で transpile した `out/` で動かした。f31a000 と対象 commit の差は `docs/verification` だけである
- Project への入力は Workbench の自動操作で行い、本文は貼り付けイベントで入れて byte 比較した ([author.py](automation/author.py))
- `automation/` には、今回使っていない以前の script も含まれる
- テストは、日付の経過、在庫の不一致、障害を作るために検証用 DB を直接変更している。Registry、生成物、Project の状態は直接変更していない
- 競合ケース、U1、Enum 値の拒否、null の Target、N-01 の確認は Project のコピーで行った。TC-BA-03-05 は専用の別 Project ([kinds.registry.json](tests/kinds.registry.json)) を使った
- Release 1 の UI スイートの画面は容量を抑えるため含めていない。結果の JSON は含めた
- log と script に含まれる OS のユーザー名は `<user>` に置き換えた
- 秘密情報と backup は repository の外に置いた。管理者 password、DB password、署名鍵の値が、ここに置いた file に含まれないことを検索で確認した

## 8. 監査で確認してほしい点

1. `build-c09.log` の Traceback を script の問題とした判断 (§6)
2. `Set Kana` の Deploy 後の動作を未確認のまま残した判断 (§3.1)
3. contract-coverage の判定が evidence と一致しているか
