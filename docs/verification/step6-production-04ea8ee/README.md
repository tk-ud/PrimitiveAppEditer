# Step 6 Application制作・実運用品質検証 (再検証) 報告 — 業務管理アプリ (main 04ea8ee)

- 対象 commit: `04ea8eef8de975f84a9af65ec22f46955a89463f`
- 実施日: 2026-12-25 (JST)。AI による操作であり、人間による操作性の評価は含まない
- 要求仕様: `業務管理アプリ.md`、`業務管理アプリ-在庫管理.md`、`business-app-contract/`
- 前回の報告: [step6-production-3b1ff19](../step6-production-3b1ff19/)。Owner 判断: [Issue 390](https://github.com/tk-ud/PrimitiveAppEditer/issues/390)

## 1. 結論

**空の Project からの制作、初回 Deploy、Registry 変更後の再 Deploy が、仕様からの逸脱なしで成立した。F-01〜F-06 はいずれも Owner 判断どおりの動作を確認した。**

**新規の Core 不具合候補が 1 件ある (N1: Preview Step)。** Step 7 の Owner 判断を待つ。Core、設計資料、roadmap.yaml、diagnostics は変更していない。

| 工程 | 結果 |
| --- | --- |
| 空の Project からの制作 (Registry / Raw Data / Function / Renderer / C# / Next.js) | 完了 |
| Runtime Preview | 完了。ただし **N1** あり。確認範囲は §5 |
| Build / Export | 完了 (Release 1、106 files) |
| Docker による初回 Deploy | 成功 |
| API・UI・業務操作 | 全スイート合格 (§4) |
| Registry 変更後の再 Build / 再 Deploy (Release 2) | 成功 |
| 既存データの保持、履歴からの復元 | 確認 |
| 競合・失敗する再 Deploy 7 件 | すべて仕様どおり拒否。DB は不変 |
| AWS 実環境 | 未実施 (Owner 判断により延期) |

JSON Contract 148 件の対応は [contract-coverage.json](evidence/contract-coverage.json) (pass 148)。読むときの条件は §4 と §7 にある。

## 2. 開始条件

すべて成立 ([start-conditions](evidence/start-conditions/))。PR 397 は merge 済み、main の CI 4 件は success、Open PR は 0 件、Open Issue は将来候補の 310 / 311 だけ、`contract_test.py` は PASS、Docker 29.5.3 が稼働。Step 4 の 41/41・636/636 は PR 397 とその監査コメントの記載で確認し、再集計はしていない。

## 3. F-01〜F-06 の再検証

| 項目 | 結果 | 確認した内容 | evidence |
| --- | --- | --- | --- |
| F-01 Deploy 設定 | **確認** | 生成 compose だけで起動すると、`Auth:SigningKey` を名指しして停止する。運用者の [override](deploy/compose.operator.yml) を足すと、生成物を編集せずに起動する | [api-no-override.log](evidence/logs/api-no-override.log)、TC-BA-04-14 |
| F-02 `int` の型 | **確認** | `int` = BIGINT。前回のような variant は使っていない。64 bit の上下限が往復し、範囲外は 400。全 10 kind と array 8 種の物理型が Core の出力と一致 | SPEC-1-INT、TC-BA-03-05 |
| F-03 再 Deploy | **確認** | §3.1 | [r2-update-deploy.log](evidence/logs/r2-update-deploy.log) |
| F-04 履歴順序 | **確認** | 失敗 → 別要求が成功 → 同じ key で再実行、の後に履歴が確定順になり、再構築した状態が実際の行と一致する。1 行への 6 並列更新 × 12 回でも一致。失敗行は `applied_order` が null | TC-BA-16-04 / 07 / 10、TC-BA-17-04 / 05 |
| F-05 Raw Data | **確認** | `writable: false` の必須列に入力・保存でき、seed に出力され、Deploy 後に表示される。Function Binding の Target 候補は writable 列だけで、Runtime 側の制限は維持されている | 15〜17 の screenshot、[002_seed_data.sql](evidence/output/release-2/002_seed_data.sql) |
| F-06 列一覧の表示 | **確認** | 列名と kind・制約が別の行に分かれて表示される。Scaffold の連番は既存の決定どおりで変更なし | 07-registry-column-kind.png、51-r2-tables.png |

### 3.1 再 Deploy (Release 1 → 2)

Editor で Enum `department_kind`、Table `departments`、列 `employees.department` を追加した。Deploy Configuration.md §5 の手順 (build → backup → stop → plan → apply → up) で更新した。更新前に、稼働中の Application 側で Table `runtime_notes` と行も追加してある。

| 確認 | 結果 |
| --- | --- |
| migrate 前の新 API | Schema Version Check で起動を拒否 (exit 1) |
| `--plan` | DB の内容は全 Table で不変 |
| `--apply` | DDL を 1 回だけ実行。digest が変わったのは `employees` (null 列の追加) と `schema_history` だけ |
| `--apply` の再実行 | 変化なし |
| `--apply` の 3 並列実行 | 1 process だけが DDL を実行。Release 3 の記録は 1 行 |
| Registry (`reg`) | 差分の 3 件だけを反映。`runtime_notes` とその行は残る |
| Seed | 再投入されない |
| 履歴 | 更新前と同一。更新前の状態へ復元でき、後から増えた列の値は変わらない |
| backup | `pg_restore` した DB の digest が更新前と一致 |

### 3.2 競合・失敗する再 Deploy

Project のコピー 6 つを Editor で変更して Export し、DB の複製に対して生成された `migrate` を Docker で実行した。04-04 と 04-11 は同じ Export を使い、DB 側の条件だけを変えた。各ケースで、終了コード、対象名の表示、DB の不変、旧 API の起動を確認した。

| Case | 状況 | 結果 |
| --- | --- | --- |
| TC-BA-04-03 | null 行のある列を NOT NULL にする | apply が失敗し rollback |
| TC-BA-04-04 | 同じ label を両側で変更し、列も追加 | plan / apply とも DDL の前に拒否 |
| TC-BA-04-09 | Application が列を足した Table を Editor が削除 (`AllowDropTables: true`) | DROP の前に拒否。追加列と値は残る |
| TC-BA-04-10 | Application が Editor 由来の列を改名 | 拒否。API で名前を戻すと成功し、データは残る |
| TC-BA-04-11 | 同名の列を両側で追加 | 拒否。Application 側の列と値は残る |
| TC-BA-04-12 | Application の列が使用中の Enum 値を Editor が削除 | 拒否 (§6 の修正後) |
| TC-BA-04-13 | Schema 変更を伴わない label の競合 | 起動時に失敗し、`deploy_state` に field を記録 |

## 4. 検証結果

生成された container に対して実行した。

| スイート | Release 1 | Release 2 (最終コード) |
| --- | --- | --- |
| API | 66 / 66 | 66 / 66 |
| 在庫 | 26 / 26 | 26 / 26 |
| UI (Chromium) | 19 / 19 | 19 / 19 |
| エラー応答 | 2 / 2 | 2 / 2 |
| 静的検査・仕様の表との比較 | 7 / 7 | 7 / 7 |
| DB 停止・再作成・設定欠落 | 3 / 3 | 3 / 3 |
| Deploy / reg | 18 / 18 | 18 / 18 |
| 契約の語彙・全エラーコードの観測 | — | 4 / 4 |

別に、再 Deploy 後の確認 4 / 4、競合 7 / 7、並列 apply と backup 復元 2 / 2、最終コードでの更新の再実行 1 / 1。結果は [release-1](evidence/logs/release-1/)、[release-2](evidence/logs/release-2/)、[logs](evidence/logs/)、画面は [app-r2](evidence/screenshots/app-r2/)。

結果を読むときの注意:

- Deploy / reg のスイートは container ではなく、Export した API コードをホストで build して使った
- アクセストークンの自動更新は、401 `token_expired` をブラウザ側で注入して確認した。15 分の経過は待っていない
- TC-BA-28-01 は 1 回の実行ではなく、Release 2 の各スイートの応答に全 code が現れたことの確認である
- TC-BA-09-03 と TC-INV-01-03 は独立したテストではなく、他のケースの結果から判定した ([coverage-notes.json](tests/coverage-notes.json))
- TC-BA-00-03 は route、Table、Enum 値、エラーコードだけの照合で、全識別子の照合ではない

## 5. 発見事項 (Step 7 owner_triage の対象。採否は Owner が決定する)

### N1 Target の現在値が null だと、overwrite でも Preview Step が失敗する (Core 不具合候補)

- 要求: App Editer.md §21。overwrite は Target Value Replace
- 操作: Employees の行の `Kana` (nullable な text) を空のまま保存し、Function `Set Kana` を overwrite で Bind して Preview の Step を実行
- 結果: `target merge: … base: text must be a string` でフレーム全体が拒否される。`Kana` に値を入れると進み、`Kana` は `Seed Employee` に置き換わる。Raw Data は変わらない
- 該当箇所: `src/vs/workbench/contrib/primitiveAppEditor/common/targetMerge.ts` の Text の検証。同じ関数の他の kind も null を拒否する書き方だが、実際に試したのは text だけ
- 以後の扱い: Core は修正していない。Preview の残りを確認するため、`Kana` に初期値 `initial` を入れて続行した
- evidence: [N1-preview-null-target-rejected.png](evidence/screenshots/N1-preview-null-target-rejected.png)、23-preview-step-with-value.png

### 操作性

- **Execution Context の指定漏れに Build まで気付けない。** Raw Data の行から Binding を追加するフォームに入力欄がなく、Build Validation で初めて指摘される
- **診断が UUID だけで対象を示す。** N1 のエラーでは、どの Table・列なのか画面から分からない
- **必須の bool の未入力が false に見える。** 保存するには 2 回クリックして false を確定する必要がある
- **新規の `*.function.json` を作った直後に警告が残る。** 空 file の時点で Scan され、Build Log に `Declaration is not JSON` が出る。保存後は登録される

### 仕様についての観測 (不具合とは判定していない)

- 同名の Table / 列の「削除 + 追加」を 1 回の Deploy で行うと拒否される。「current に同じ名前が無いこと」を文字どおり実装した結果で、コードと設計からの判断であり、実行はしていない
- Seed の行は履歴を持たない (`/history` が空)。Seed 時点の状態へは履歴から戻せない

### 前回の発見事項

| 項目 | 今回の観測 |
| --- | --- |
| N-01 Raw Data 除外の初期化 | 解消。file を新規作成・保存しても除外が残る (65-raw-data-exclusion-kept.png) |

### Preview の範囲

確認したのは、Raw Data 2 行、Renderer 2 件 (Gauge / Text)、Function Binding 1 件の動作である。手書きの Next.js 画面と C# の業務処理は Preview の対象外 (Issue 390 の F-05) で、Deploy 後に検証した。`Set Kana` の Deploy 後の動作は確認していない。

## 6. 途中の失敗と修正

| 失敗 | 原因 | 対応 |
| --- | --- | --- |
| TC-BA-04-12 が対象の列名を示さない ([初回の記録](evidence/logs/conflict-TC-BA-04-12.first-run.log)) | **Application コードの不具合** (`Deploy.cs`)。配列の parameter が展開され SQL が型エラーになった。Migration は拒否され DB は不変だった | Editor で 1 行を修正し、再 Export・再 Build。Release 2 の全スイートと 04-12 を再実行 |
| TC-BA-04-10 の初回 ([記録](evidence/logs/conflict_c10_c12.json)) | テスト script の引数の誤り | script を修正 |
| TC-BA-04-02 の初回 | テストの並び順の指定漏れ | `ORDER BY` を追加 |
| TC-BA-06-01 (Release 2) | 仕様 §3.3 にない `employees.department` を Release 2 で追加したため | 差がこの 1 列だけであることを検査する形に変更 |
| Deploy スイートの初回 7 件 | テスト用 `core-only.sql` の欠落 | 001 から生成して再実行 |

## 7. 開示

- Application コードは前回 (3b1ff19) の `application-source` を下書きにし、現在の仕様へ改修したもの。Project には空の状態から Editor 経由で入れ直した
- Project への入力は Workbench の自動操作で行い、本文は貼り付けイベントで入れて byte 比較した ([author.py](automation/author.py))
- 実際の Release 1 → 2 の更新と、04-12 以外の競合ケースは、§6 の `Deploy.cs` 修正前のコードで実行した。修正は Enum 値の使用確認の 1 行だけ。更新は、直前の DB の複製に対して最終コードでも実行し、同じ結果になった ([final_update_test.json](evidence/logs/final_update_test.json))。競合ケースは再実行していない
- テストは、日付の経過、在庫の不一致、障害を作るために検証用 DB を直接変更している。Registry、生成物、Project の状態は直接変更していない
- 競合ケースと N-01 の確認は、完成した Project のコピーで行った。TC-BA-03-05 は専用の別 Project ([kinds.registry.json](tests/kinds.registry.json)) を使った
- `application-source/functions/ui/` の `.js` / `.ts` / `.tsx` は、この repository の lint の対象にならないよう末尾に `.txt` を付けた。内容は変更していない
- log と script に含まれる OS のユーザー名は `<user>` に置き換えた
- 秘密情報と backup は repository の外に置いた。秘密値が evidence に含まれないことを確認した

## 8. 監査で確認してほしい点

1. N1 の分類 (Core の不具合か、null の Target を拒否する仕様か)
2. 04-12 以外の競合ケースを修正前のコードの結果で採用できるか (§7)
3. contract-coverage の判定が evidence と一致しているか
