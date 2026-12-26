# Step 6 Application制作・実運用品質検証 (再検証) 報告 — 業務管理アプリ (main 4637c82)

- 対象 commit: `4637c825432261cc0d66bcc11d1729287197634e`
- 実施日: 2026-12-26 (JST)。AI による操作であり、人間による操作性の評価は含まない
- 要求仕様: `業務管理アプリ.md`、`業務管理アプリ-在庫管理.md`、`business-app-contract/`
- 前回の報告: [step6-production-04ea8ee](../step6-production-04ea8ee/)。直前の Step 4: [gui-verification-0a592b4](../gui-verification-0a592b4/)

## 1. 結論

**空の Project からの制作、初回 Deploy、Registry 変更後の再 Deploy が、仕様からの逸脱なしで成立した。前回の N1 と操作性 4 件は、いずれも実際の制作手順の中で解消を確認した。**

**機能上の新しい不具合は見つからなかった。操作性の観測が 2 件ある (§5)。** Core、設計資料、roadmap.yaml、diagnostics は変更していない。

| 工程 | 結果 |
| --- | --- |
| 空の Project からの制作 (Registry / Raw Data / Function / Renderer / C# / Next.js) | 完了 |
| Runtime Preview | 完了。確認範囲は §5 |
| Build / Export | 完了 (Release 1、106 files) |
| Docker による初回 Deploy | 成功 (§6 の設定修正後) |
| API・UI・業務操作 | 全スイート合格 (§4) |
| Registry 変更後の再 Build / 再 Deploy (Release 2) | 成功 |
| 既存データの保持、履歴からの復元 | 確認 |
| 競合・失敗する再 Deploy 7 件 | すべて仕様どおり拒否。DB は不変 |
| AWS 実環境 | 未実施 (Owner 判断により延期) |

JSON Contract 148 件の対応は [contract-coverage.json](evidence/contract-coverage.json) (pass 148)。読むときの条件は §4 と §7 にある。

## 2. 開始条件

すべて成立 ([start-conditions](evidence/start-conditions/))。PR 408 (Step 4 の evidence) は独立監査を経て merge 済み、main の CI は success、Open PR は 0 件、Open Issue は将来候補の 310 / 311 だけ、`contract_test.py` は PASS、Docker 29.5.3 が稼働。

## 3. 前回の発見事項の再検証

| 前回の発見事項 | 結果 | 今回の観測 | evidence |
| --- | --- | --- | --- |
| N1 現在値が null の Target への overwrite | **解消** | `Kana` を空のまま Preview Step を実行すると確定し、`Kana = "Seed Employee"` になる。Raw Data の `Kana` は空のまま。前回の回避策 (初期値の入力) は使っていない | [23-preview-runtime-state.png](evidence/screenshots/23-preview-runtime-state.png) |
| Execution Context の指定漏れ | **解消** | 作成フォームに Execution Context の選択欄がある。未選択の間は、Build で拒否されることが表示される。`frontend` を選んで保存した Binding は Build Validation を通る | [19](evidence/screenshots/19-function-binding-form.png)、[19b](evidence/screenshots/19b-binding-form-frontend.png)、[25](evidence/screenshots/25-build-valid.png) |
| 診断が UUID だけで対象を示す | **Build Validation で解消を確認** | UUID を残したまま `(6e0c45f5: Set Kana)` と Function 名を併記する。Preview の reject 表示は、拒否が起きなかったため本検証では見ていない (Step 4 の GUI Map の対象) | [20-build-validation-names.png](evidence/screenshots/20-build-validation-names.png) |
| 必須の bool の未入力が false に見える | **解消** | 未入力は `Not set` と表示され、保存できない。false は 1 回のクリックで設定できる | [16a](evidence/screenshots/16a-bool-unset.png)、[16c](evidence/screenshots/16c-stock-config-saved.png) |
| 新規の `*.function.json` 作成直後の警告 | **解消** | Build Log は `Function Declaration is empty and not registered yet` という案内になり、内容の保存後に登録される | [08b](evidence/screenshots/08b-new-declaration-notice.png) |
| N-01 Raw Data 除外の初期化 | **解消のまま** | file を新規作成・保存しても除外が残る | [65](evidence/screenshots/65-raw-data-exclusion-kept.png) |

F-01 (Deploy 設定の不足を名指しして停止)、F-02 (`int` = BIGINT)、F-03 (再 Deploy)、F-04 (履歴順序)、F-05 (Raw Data)、F-06 (列一覧の表示) も前回と同じ動作だった。

### 3.1 再 Deploy (Release 1 → 2)

Editor で Enum `department_kind`、Table `departments`、列 `employees.department` を追加した。Deploy Configuration.md §5 の手順 (build → backup → stop → plan → apply → up) で更新した ([r2-update-deploy.log](evidence/logs/r2-update-deploy.log))。更新前に、稼働中の Application 側で Table と行も追加してある。

| 確認 | 結果 |
| --- | --- |
| migrate 前の新 API | Schema Version Check で起動を拒否 (exit 1) |
| `--plan` | DB の内容は全 Table で不変 |
| `--apply` / 再実行 | Release 2 を 1 回だけ適用。再実行では変化なし |
| `--apply` の 3 並列実行 | 1 process だけが DDL を実行 |
| 更新後 | 既存の行・履歴を保持、Seed は再投入されない、更新前の状態へ復元できる、新しい Table / 列 / Enum を使える (4 / 4) |
| backup | `pg_restore` した DB の digest が更新前と一致 |

### 3.2 競合・失敗する再 Deploy

Project のコピー 6 つを Editor で変更して Export し、DB の複製に対して生成された `migrate` を Docker で実行した。04-04 と 04-11 は同じ Export を使った。

| Case | 状況 | 結果 |
| --- | --- | --- |
| TC-BA-04-03 | null 行のある列を NOT NULL にする | apply が失敗し rollback |
| TC-BA-04-04 | 同じ label を両側で変更し、列も追加 | plan / apply とも DDL の前に拒否 |
| TC-BA-04-09 | Application が列を足した Table を Editor が削除 | DROP の前に拒否。追加列と値は残る |
| TC-BA-04-10 | Application が Editor 由来の列を改名 | 拒否。API で名前を戻すと成功し、データは残る |
| TC-BA-04-11 | 同名の列を両側で追加 | 拒否。Application 側の列と値は残る |
| TC-BA-04-12 | Application の列が使用中の Enum 値を Editor が削除 | 拒否。行の値は表示されない |
| TC-BA-04-13 | Schema 変更を伴わない label の競合 | 起動時に失敗し、`deploy_state` に field を記録 |

## 4. 検証結果

生成された container に対して実行した。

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
- TC-BA-28-01 は 1 回の実行ではなく、Release 2 の各スイートの応答に全 code が現れたことの確認である
- TC-BA-09-03 と TC-INV-01-03 は独立したテストではなく、他のケースの結果から判定した ([coverage-notes.json](tests/coverage-notes.json))
- TC-BA-00-03 は route、Table、Enum 値、エラーコードだけの照合で、全識別子の照合ではない

## 5. 発見事項 (Step 7 の入力)

### U1 列の保存を拒否する表示から、原因の行を特定できない (操作性)

- 操作: `Kana` が空の行がある Employees で、列 `Kana` の `Not null` を有効にして保存
- 結果: 拒否そのものは正しく、入力は未保存の下書きとして残る。表示は `table 'items__employees' row 'an unresolved item' column 'kana': null (text) is not a value …` で、行が `an unresolved item`、Table が内部の物理名になる
- 該当箇所: `registryDefinitionProperty.ts` の `describeRegistryDefinitionRejection` が UUID を一律に置き換える。行は実在するので「unresolved」という語も実態と合わない
- 仕様との関係: この欄に UUID を出さないのは既存の規則どおり。Diagnostic Target Display (Editor UI.md) の対象は Preview と Build Validation で、この欄は含まれない。仕様違反とは判定していない
- evidence: [60b-c03-not-null-rejected.png](evidence/screenshots/60b-c03-not-null-rejected.png)

### U2 Execution Context の `backend` が、チェックボックスとラベルの間で改行される (操作性)

- 結果: 幅 1200px の Window・既定の Inspector 幅で、`backend` のチェックボックスが `frontend` の右に残り、ラベルだけが次の行に落ちる。どちらの項目のチェックボックスか紛らわしい。操作自体はできる
- evidence: [19-function-binding-form.png](evidence/screenshots/19-function-binding-form.png)

### Preview の範囲

確認したのは、Raw Data 2 行、Renderer 2 件 (Gauge / Text)、Function Binding 1 件の動作である。null の Target への overwrite は text だけを試した。手書きの Next.js 画面と C# の業務処理は Preview の対象外 (Issue 390 の F-05) で、Deploy 後に検証した。`Set Kana` の Deploy 後の動作は確認していない。

## 6. 途中の失敗と修正

Core と Application の C# / Next.js コードは修正していない。

| 失敗 | 原因 | 対応 |
| --- | --- | --- |
| Release 1 の初回起動が `metadata.tables.… the table does not exist in the Registry` で停止 ([記録](evidence/logs/r1-first-attempt-metadata.log)) | **準備の誤り**。下書きに使った前回の Registry metadata に、Release 2 の Table `departments` (前回の UUID) が残っていた。Application は仕様どおり拒否した | Editor で該当の項目を除いて再 Export。Release 2 では今回の UUID で追加 |
| TC-BA-04-03 の Export の初回 | `Kana` を空のままにした今回の行を、Editor が NOT NULL 化の前に拒否した (U1) | コピーした Project の行に Editor で値を入れてから Export。DB 側の null 行はそのまま |
| UI スイートの初回 (Release 1) | テスト script のブラウザの path が、公開用の `<user>` のままだった | path を直して実行。1 件も実行される前の停止 |
| kinds の Project の初回 | Project を開き終わる前に操作した | 空の Project からやり直し |
| ホスト側の API の build の初回 | `application.definition.json` の置き場所の誤り | 置き直して build |

## 7. 開示

- Application コードは前回 (04ea8ee) の `application-source` と同一で、Project には空の状態から Editor 経由で入れ直した。違いは Registry metadata の `departments` の UUID だけである (Editor が生成するため)
- Project への入力は Workbench の自動操作で行い、本文は貼り付けイベントで入れて byte 比較した ([author.py](automation/author.py))
- 今回の重点確認の script は [t30](automation/t30.py)、[t32](automation/t32.py)〜[t36](automation/t36.py)、[c03n](automation/c03n.py)。`automation/` には、今回使っていない前回の script (s32、s34、s35、s38、s39 など) も含まれる
- Release 1 は §6 の metadata 修正後に再 Export した。[release-1.sha256](evidence/output/release-1.sha256) は修正後のもので、再 Export で増えた `-001` の Scaffold を含む
- テストは、日付の経過、在庫の不一致、障害を作るために検証用 DB を直接変更している。Registry、生成物、Project の状態は直接変更していない
- 競合ケース、U1 の再現、N-01 の確認は、完成した Project のコピーで行った。TC-BA-03-05 は専用の別 Project ([kinds.registry.json](tests/kinds.registry.json)) を使った
- Release 1 の UI スイートの画面は容量を抑えるため含めていない。結果の JSON は含めた
- `application-source/functions/ui/` の `.js` / `.ts` / `.tsx` は、この repository の lint の対象にならないよう末尾に `.txt` を付けた。内容は変更していない
- log と script に含まれる OS のユーザー名は `<user>` に置き換えた
- 秘密情報と backup は repository の外に置いた。秘密値が evidence に含まれないことを確認した

## 8. 監査で確認してほしい点

1. U1 / U2 の分類 (操作性の観測とし、仕様違反とはしていない)
2. Release 1 の metadata の誤りを、Core ではなく準備の誤りとした判断 (§6)
3. contract-coverage の判定が evidence と一致しているか
