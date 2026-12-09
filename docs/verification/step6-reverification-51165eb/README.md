# Step 6 再検証 — 実装前監査 (main 51165eb)

PR #264 (Step 6 制作・品質検証) の監査判定 **AUDIT NG** を受け、サンプルApplicationの設計資料に準拠した制作検証をやり直す。本ディレクトリはその **実装前監査** の結果であり、Application制作は開始していない。再制作は本監査の承認後に行う。

- 本ディレクトリは PR #264 (branch `claude/step6-production-51165eb`) に追加した。前回の検証結果・Evidence (`docs/verification/step6-production-51165eb/`) は観測Evidenceとして保持し、変更・削除しない。
- Step 6 再検証の報告・修正・Evidence追加は以後 PR #264 の更新で行う。当初この資料を出した PR #265 は、#264 への統合後にマージせず Close した。
- Core・Code OSS・GUI Map・Tool・roadmap.yaml・diagnosticsは変更していない。
- 本書の時点で停止し、独立監査を待つ。Step 7 には進まない。

> **位置付け (Step 7 design_change 時点の追記):** 本ディレクトリの実装前監査資料 (本書、`contract/` の requirements / owner_questions / contract / testcases、`tests/contract_test.py`、`traceability.md`) と JSON Contract は **未承認の検討資料** であり、確定済みの Application 実装契約ではない。Application 要求仕様の補完・JSON Contract の確定・Application の再制作は、Core 修正 (roadmap.yaml section "Step 6 Re-verification Fixes (51165eb)") とは別の工程で扱う。

> **位置付け (Sample Application 設計仕様確定時点の追記):** Owner が OQ-02〜OQ-19 を決定し、業務管理アプリ.md / 業務管理アプリ-在庫管理.md に反映した。確定した JSON Contract は [docs/primitive-app-editor/business-app-contract/](../../primitive-app-editor/business-app-contract/README.md) であり、本ディレクトリの `contract/` は **置き換えられた (superseded) 履歴資料** である。`tests/contract_test.py` は仕様書の現行版ではなく `target_main` (51165eb) の版と照合するよう変更した (照合対象の固定のみ。contract の内容は変更していない)。

## 0. 発見事項の確定 (追補)

Step 6 の発見事項 N-01〜N-19 と OQ-01〜OQ-19 を Core 設計契約・Evidence・コードと照合して確定した結果を [triage/](triage/README.md) に置く。

- [triage/README.md](triage/README.md): 発見事項の確定 (観測・原因・契約・Authority・修正要否・方針・検証条件)、PR #264 の監査指摘への対応 (旧報告の訂正)
- [triage/core-fix-contracts.md](triage/core-fix-contracts.md): Step 7 Core 修正契約案 B-01〜B-06 (提案。roadmap.yaml には未追加)
- [triage/application-decisions.md](triage/application-decisions.md): OQ-02〜OQ-19 の区分 (既存資料から確定可 / 技術判断 / Owner 判断)

実装前監査の内容は、この §0 を追補した以外は変更していない。OQ-01 (F-01) は triage で GUI 再現した (§13 の「GUI での再現は再制作時」は triage で実施済み)。

## 1. 開始状態

| 項目 | 状態 | 確認方法 |
|---|---|---|
| 検証対象 main | `51165eb78ff294bed8ccb50f1bf2f64b0b375151` (origin/main と一致) | `git fetch origin main` / `git rev-parse origin/main` |
| main の CI | Code OSS / Monaco Editor checks / Component Fixtures / CodeQL すべて completed success | `gh run list --branch main` |
| open issue | 0 | `gh issue list --state open` |
| open PR | 1 (#264、監査済み・監査判定の指示により open のまま) | `gh pr list --state open` |

open PR が 0 ではない点は、監査指示により #264 を open のまま保持しているためである。再制作 (§10) の開始時に開始条件を再確認する。

## 2. 参照資料 (確認順)

1. `README.md` — sample_application の Authority (Core の仕様 Authority を持たない)、GUI Verification Cycle step 6
2. `docs/primitive-app-editor/roadmap.yaml` `sample_application_verification` (L4177-4218)
3. `docs/primitive-app-editor/業務管理アプリ.md` (Application制作の正本)
4. `docs/primitive-app-editor/業務管理アプリ-在庫管理.md` (Application制作の正本)
5. Core設計資料: `App Editer.md` §4 Logical Namespace、§5 Registry DDL、§8 table_registry、§31 Build (Build Configuration / Application Code Integration / PostgreSQL Web Application Output / Request Validation / Deploy)、§32 Application Responsibility、§39 Application Code Boundary。`Deploy Configuration.md` §2 / §5
6. 操作マニュアル `docs/operation-manual/README.md`
7. PR #264 の検証報告と監査コメント

Core設計資料は Editor の機能・Authority・Boundary の判定にのみ使用し、Application の要求は sample の2資料のみから取る。

## 3. 結論

| 項目 | 結果 |
|---|---|
| 要求仕様 | 78件 ([contract/requirements.json](contract/requirements.json))。各件に出典行と原文引用を付け、JSON Contract Test で原文との一致を確認した |
| 実装単位 | 37単位 ([contract/contract.json](contract/contract.json)) |
| JSON Contract 発行可 (issued) | 6単位: IU-00 (JSON / Test 運用), IU-02 (reg.table_registry), IU-04 (reg.enum_registry), IU-10 (GET /api/registry/tables), IU-19 (private on_mount), IU-25 (カード削除) |
| Owner 判断待ち (pending_owner_decision) | 31単位。定義補完が必要な事項を OQ-01〜OQ-19 として報告する ([contract/owner_questions.json](contract/owner_questions.json)) |
| 現行 Editor で実装可能 | 1単位 (IU-00、検証資料のみ)。Application の全36単位は OQ-01 (依存パッケージを追加できない) により blocked |
| JSON Contract Test | passed: 1714/1714 checks ([evidence/logs/contract-test.log](evidence/logs/contract-test.log)) |

**再制作は、OQ-01 (技術Stackの依存追加) と OQ-02 (reg schema の作成と bootstrap) の Owner 判断なしには開始できない。** issued の6単位も、OQ-01 により Build / Static Test の段階で blocked になる。

## 4. 前回制作 (PR #264) の設計不適合

| # | 不適合 | 設計資料の定義 | 是正方針 |
|---|---|---|---|
| D-01 | Application の reg (table_registry / dto_registry / enum_registry) を App Editor の Application Definition で代替した (N-06 / Q-07) | reg は Application 実行時 DB の schema。EF Core は reg 専用 (app L376-418, L495) | reg は Application コードが EF Core で持つ。App Editor の Registry / Definition を代替に使わない (IU-01〜IU-04) |
| D-02 | items / logs を App Editor Registry で定義し Build の DDL で作成した | items / logs は reg.table_registry への手動登録から function trigger で生成 (app L372) | 生成主体を Application の trigger とする。App Editor Registry に items / logs を定義するかは OQ-02 で Owner 判断 |
| D-03 | 技術Stack の代替: EF Core 不使用、bcrypt / JwtBearer 不使用、MUI / Tailwind 不使用 | app L1-4, L15-16, L495-496 | 代替せず、Editor の機能不足により追加できない依存は blocked として記録する (OQ-01) |
| D-04 | JSON Contract を発行せずに実装し、未定義事項を暫定実装した (Q-01〜Q-18 の暫定選択) | app L788-855 (運用方法) | 本ディレクトリで JSON を先に発行し、定義補完が必要な単位は Owner 判断まで着手しない |
| D-05 | Application 独自の API (`/api/inventory/*` など) と UI を仕様外に追加した | API / UI 定義に存在しない | JSON に存在しない仕様は実装しない (OQ-17) |

## 5. 要求仕様一覧

[contract/requirements.json](contract/requirements.json) が一覧の正本である。区分ごとの件数は次のとおり。

| 区分 | 件数 | 範囲 |
|---|---|---|
| STK 技術Stack | 9 | app L1-4, L15-16, L495-496 |
| FEA 機能概要 | 5 | app L6-10 |
| UI 定義 | 22 | app L12-369 |
| DB 定義 | 11 | app L371-491 |
| API 定義 | 11 | app L494-786 |
| OPS 運用方法 | 2 | app L788-855 |
| INV 在庫管理 | 18 | inv L1-168 |

要求 → 実装単位 → Test Case の対応表は [traceability.md](traceability.md) (contract/*.json から生成)。

## 6. 要求仕様間の整合性・矛盾

| # | 内容 | 箇所 | 扱い |
|---|---|---|---|
| C-01 | UI の kind dispatch は text / int / bool / date / timestamp / enum / jsonb の7種だが、テーブル定義は uuid / float / text[] / timestamp_tz / "hash text" / "user name" / "config uuid" / "type" を使う | app L201-208, L244-251 と app L421-490, inv L5-38 | OQ-03 |
| C-02 | table_registry.columns に enum 参照がなく、enum 列がどの group を使うか表せない | app L386-396 と app L425 等 | OQ-03 |
| C-03 | クエリ例は `table=`、UI 定義は `table_id` | app L368-369 と L271-277 | OQ-18 |
| C-04 | 在庫テーブルには index / created_at がなく、型表記も timestamptz / timestamp_tz で揺れる | inv L5-38 と app L380-490 | OQ-18 |
| C-05 | 冪等時の応答 table_uuid を logs.mutations から得られない (table / table_uuid 列がない) | app L441-447 と L673-704 | OQ-10 |
| C-06 | 論理削除を表す列が items / logs のどちらにもない | app L774-781 | OQ-09 |
| C-07 | admin は reg の CRUD を要求するが、API は registry の GET のみ | app L64-67 と L546-588 | OQ-13 |
| C-08 | calendar / todo は log の start / end / status を使うが、定義済みの logs テーブルに該当する列がない | app L309-346 と L440-490 | OQ-14 |
| C-09 | 在庫は仕入れ / 販売 / 整備の業務ログと関連付けるとするが、それらのテーブル定義がない | inv L42-72 | OQ-17 |
| C-10 | admin route は header navigation に含まれない | app L64-74 | 矛盾ではない (route は分離と明記)。記録のみ |

App Editor の「DB Triggerは使用しない」(App Editer.md §5) は project.sqlite の Authoring 用であり、Application の PostgreSQL trigger (app L372) とは対象が異なるため矛盾しない。

## 7. Owner 判断が必要な事項

詳細 (該当箇所・不足している定義・制作への影響・必要な判断) は [contract/owner_questions.json](contract/owner_questions.json)。

| ID | 区分 | 内容 | 影響する単位 |
|---|---|---|---|
| OQ-01 | Coreの汎用機能不足 | Application コードから NuGet / npm 依存を宣言できない (EF Core / bcrypt / JwtBearer / MUI / Tailwind) | Application の全36単位 |
| OQ-02 | 要求仕様の不足 | reg schema の作成手段、初期登録 (bootstrap) の手順、App Editor Registry に items / logs を定義するか | IU-01, IU-05, IU-06 |
| OQ-03 | 要求仕様の不足・矛盾 | trigger の契約、kind の語彙と PostgreSQL 型の対応、enum 列と group の対応 | IU-05, 06, 07, 15, 16, 24, 26 |
| OQ-04 | 要求仕様の不足 | 各列の not_null / writable / searchable | IU-06, 07 |
| OQ-05 | 要求仕様の不足 | ロジックが使う enum 値、group_tags の文字列、enum 列の保存形式 | IU-06, 08, 09, 15, 16, 17, 35 |
| OQ-06 | 要求仕様の不足 | 認証の詳細 (id と列の対応、失敗時の応答と記録、JWT の内容と有効期限、sign_up の検証、token の保持と sign_out、初期 admin) | IU-08, 09, 18, 20 |
| OQ-07 | 要求仕様の不足 | private API のロール別権限 | IU-15, 16, 17, 21 |
| OQ-08 | 要求仕様の不足 | 検索の意味論 (kind の出所、text の一致方法、start / end 列、境界、limit / offset、dto join の形、論理削除行) | IU-13, 14, 22, 28, 29 |
| OQ-09 | 要求仕様の不足 | 論理削除の表現 | IU-13, 14, 17 |
| OQ-10 | 要求仕様の不足・矛盾 | 冪等応答の table_uuid、失敗時の mutation 記録 | IU-15, 16, 17 |
| OQ-11 | 要求仕様の不足 | items_data の記録形式 (column_type の型など) | IU-06, 15, 16 |
| OQ-12 | 要求仕様の不足 | search_surface の型、group_tags の絞り込み方 | IU-03, 11, 12 |
| OQ-13 | 要求仕様の不足・矛盾 | admin の reg 更新 API、「Normal top」の path | IU-21 |
| OQ-14 | 要求仕様の不足・矛盾 | calendar / todo の列対応と status 値 | IU-28, 29 |
| OQ-15 | 要求仕様の不足 | dashboard コメントの保存と編集、server notify | IU-30, 31 |
| OQ-16 | 要求仕様の不足 | aggregate の API / UI / 生成時期 / status | IU-32 |
| OQ-17 | 要求仕様の不足・矛盾 | 在庫業務の API / UI、業務ログ、「上位」の順序、評決者、帳簿とユニーク品の関係、cleanup | IU-33〜36 |
| OQ-18 | 要求仕様の矛盾 | クエリ例と UI のパラメータ名、details の route、在庫テーブルの共通列と型表記 | IU-07, 20, 23, 27 |
| OQ-19 | 要求仕様の不足 | 全 API のエラー応答 (status / body) | IU-08, 09, 13〜17 |

### 7.1 OQ-01 の根拠

- Build が生成する `api/PrimitiveApplication.Api.csproj` の PackageReference は `Npgsql 8.0.3` のみ (`src/vs/workbench/contrib/primitiveAppEditor/common/webProgramProjection.ts` の `CSPROJ`)。
- `ui/package.json` の dependencies は next / react / react-dom、devDependencies は型定義と typescript のみ (同ファイルの `UI_PACKAGE_JSON`)。
- Application コードの配置は次のとおり (`mapApplicationCodePath`)。
  - `functions/ui/<rest>` → `ui/<rest>`
  - `functions/<rest>.cs` → `api/Application/<rest>.cs`
  - それ以外 → `application/<path>`
- csproj のあるディレクトリにもその親にも、ファイルを置けない。
- `functions/ui/package.json` は生成ファイルと衝突し、Build Validation で reject される (Core のテスト `applicationCodeIntegration.test.ts` の衝突ケース、roadmap.yaml L3241 の evidence)。
- App Editer.md §31 の Extension Point に依存宣言の契約はない。したがって既存の Core 設計契約への違反ではなく、**Coreの汎用機能不足**に区分する。Application 固有要件が実現できないことだけを根拠に Core の不具合とはしない。
- Deploy Configuration.md §2 は、Scaffold 済みの Dockerfile を生成後に利用者が直接編集してよいと定める。この経路で依存を追加してよいかは Owner の判断事項であり、本書では採用していない。

## 8. 前回の Q-01〜Q-18 の再確認

| 前回 | 判定 | 根拠 | 引継ぎ先 |
|---|---|---|---|
| Q-01 enum の値 | 未定義 (実在) | 値は reg.enum_registry の行 (name + group_tags) として持つ。ロジックが使う値は normal / admin 以外に定義がない | OQ-05 |
| Q-02 action の値 | 未定義 (実在) | 値の列挙がない | OQ-05 |
| Q-03 group_tags の値 | 未定義 (実在) | "user role group" などの表記はあるが、タグ文字列そのものは定義されていない | OQ-05 |
| Q-04 calendar / todo | **一部見落とし** | calendar_todo_rendering と search_surface は dto_registry に定義済み (app L409-410)。未定義なのは log の start / end / status 列の対応のみ | OQ-14 |
| Q-05 logs の論理削除 | 未定義 (実在) | 論理削除を表す列がない。前回の 501 応答は暫定実装だった | OQ-09 |
| Q-06 users.name の unique、relation | **一部見落とし** | join は dto_registry.relation で実行時に定義される。App Editor の relation は不要で、前回作成したものは補完だった。id と列の対応および unique は未定義 | OQ-04, OQ-06 |
| Q-07 reg schema の実体 | **見落とし** | reg は Application 実行時 DB として定義済み (app L376-418, L495)。未定義なのは作成手段と更新 API のみ | OQ-02, OQ-13 |
| Q-08 search kind の決定 | 未定義 (実在) | kind を持つ列がない | OQ-08 |
| Q-09 dashboard / notify | 未定義 (実在) | — | OQ-15 |
| Q-10 aggregate | 未定義 (実在) | logs.aggregated のテーブルのみ定義されている | OQ-16 |
| Q-11 在庫 API の path | 未定義 (実在) | 在庫業務の API そのものが未定義。前回の `/api/inventory/*` は仕様外の追加だった | OQ-17 |
| Q-12 JSON 正本化の主体・形式 | **見落とし** | 運用方法 (app L788-855) に定義済み。本ディレクトリで実施した | IU-00 |
| Q-13 「上位」の順序 | 未定義 (実在) | — | OQ-17 |
| Q-14 評決者 | 未定義 (実在) | — | OQ-05, OQ-17 |
| Q-15 帳簿とユニーク品 | 未定義 (実在) | — | OQ-17 |
| Q-16 cleanup | 未定義 (実在) | — | OQ-17 |
| Q-17 初期 admin | 未定義 (実在) | — | OQ-02, OQ-06 |
| Q-18 column_type の型 | 未定義 (実在) | — | OQ-03, OQ-11 |

新たに確認した未定義・矛盾: OQ-01, OQ-03 (kind の語彙), OQ-07, OQ-10, OQ-12, OQ-18, OQ-19。

## 9. Authority

| 対象 | Authority | 根拠 |
|---|---|---|
| reg schema (table_registry / dto_registry / enum_registry) と、その EF Core の mapping | Application | app L376-418, L495 |
| items / logs の物理テーブルの生成 (function trigger) | Application | app L372。App Editer.md §39 Application Code Boundary |
| 認証・権限、CRUD / 検索、冪等性、mutation 記録、論理削除 | Application | App Editer.md §39 (Core の実装要件にしない) |
| 在庫業務、calendar / todo / dashboard / aggregate | Application | App Editer.md §39 |
| Web UI | Application (Next.js コード) | App Editer.md §31 Application Code Integration, §39 |
| Application コードの正本 (Working Directory) と Build への統合 | Core (Build) | App Editer.md §31 Application Code Integration |
| 生成コード (Program.cs, csproj, package.json, lib/*) と Extension Point (IApplicationModule / IApplicationFunction / rendererComponents / routes) | Core (Build) | App Editer.md §31 |
| Build Configuration (include.functions, seed) | Core (Build) | App Editer.md §31 Build Configuration |
| Deploy Template と Scaffold | Core (Deploy) | Deploy Configuration.md |
| App Editor の Registry (items / logs のみ) | Core (Authoring)。Application の reg の代替にしない | App Editer.md §4, §8 |

## 10. 使用する Editor 機能と Application コードの範囲 (承認後の制作計画)

制作計画は OQ-01 と OQ-02 の判断によって変わるため、ここでは判断に依存しない部分のみを示す。判断前に実装手段を選ばない。

| 工程 | Editor 機能 (通常操作) | 区分 |
|---|---|---|
| 新しい空 Project の作成 | Project 作成 (Welcome / コマンド) | Editor 汎用 |
| Application C# の記述 (EF Core による reg、Application Module の endpoint、trigger の DDL を実行する処理) | Code OSS の Explorer / Code Editor で `functions/*.cs` | Application コード |
| Application UI の記述 (Next.js の page / component) | Code OSS の Explorer / Code Editor で `functions/ui/**` | Application コード |
| Build への取込み | Build / Export Configuration の include.functions | Editor 汎用 |
| Build Validation / Export | Build view | Editor 汎用 |
| Deploy | Deploy Template の選択と Scaffold、利用者による CLI 実行 | Editor 汎用 + 利用者操作 |
| Runtime Preview | Runtime Preview | Editor 汎用 (App Editor Registry を使わない場合、Preview で確認できる対象は限られる。OQ-02 の判断後に確定する) |
| App Editor の Registry / Raw Data | OQ-02 の判断待ち。Application の reg の代替には使わない | — |

前回の Project・Registry・Application コード・Build 生成物は流用しない。

## 11. JSON Contract と Test Case

| ファイル | 内容 |
|---|---|
| [contract/requirements.json](contract/requirements.json) | 要求仕様 78件 (出典行と原文引用) |
| [contract/contract.json](contract/contract.json) | 実装単位 37件。必須 key は実装対象、入力、出力、必須変数、型、参照先、条件、禁止事項、期待値、Test Case、依存、未決事項、実装可否 |
| [contract/owner_questions.json](contract/owner_questions.json) | Owner 判断事項 19件 |
| [contract/testcases.json](contract/testcases.json) | issued 単位の Test Case 17件 (段階: JSON Contract / Implementation Consistency / Build・Static / Runtime) |
| [tests/contract_test.py](tests/contract_test.py) | JSON Contract Test |
| [traceability.md](traceability.md) | 要求 → 単位 → Test Case の対応表と、Test Case → 期待値の対応表 (JSON から生成) |

JSON Contract Test の確認項目:
- 必須 key の存在
- 要求の出典行の存在と原文引用の一致
- 全要求が実装単位に対応していること
- 参照先 (要求・OQ・依存単位・Test Case・ファイル行) の存在
- issued 単位: 期待値と Test Case があり、未決事項と pending 記述がないこと
- pending 単位: 未決事項を挙げ、期待値と Test Case を定義していないこと
- Test Case の一覧が contract.json と一致すること

JSON Contract Test の結果:
- 1714/1714 checks passed ([evidence/logs/contract-test.log](evidence/logs/contract-test.log))。
- 検査が機能することも変異で確かめた。原文引用を1件改変した場合と、issued 単位の期待値を空にした場合に、それぞれ FAIL を検出した (この確認の出力は記録していない)。

Test Case は issued の単位にのみ定義した。pending の単位は期待値を定義できないため Test Case を置いていない。期待値は実装前に固定したものであり、実測に合わせて変更しない。

## 12. 検証工程の状態

| 工程 | 状態 | 理由 / 依存 |
|---|---|---|
| 1. JSON Contract Test | passed | §11 |
| 2. Implementation Consistency Test | not_executed | 実装前 (監査承認待ち) |
| 3. Build / Static Test | not_executed (実施しても blocked) | OQ-01 |
| 4. Runtime Preview | not_executed | 監査承認待ち。OQ-02 |
| 5. Build / Export | not_executed | 監査承認待ち |
| 6. Deploy | not_executed | 監査承認待ち |
| 7. Runtime Test | not_executed | 監査承認待ち。OQ-01 と、issued 単位の依存先 (IU-01, IU-08 など) が pending |
| 8. Acceptance | not_executed | 上記すべて |

## 13. 本工程の発見事項

| ID | 区分 | 内容 | 期待 | 観測 | Evidence |
|---|---|---|---|---|---|
| F-01 | Coreの汎用機能不足 | Application コードから NuGet / npm 依存を追加できない | 指定 Stack (EF Core, bcrypt, JwtBearer, MUI, Tailwind) で Application を Build できる | 生成される csproj / package.json は固定。Application コードの配置先から依存を宣言できない。package.json の配置は reject される | §7.1 のソース位置と Core テストの衝突ケース (コード読解による確認。GUI での再現は再制作時に行う) |
| F-02 | Application要求仕様の不足・矛盾 | 定義補完が必要な事項 OQ-02〜OQ-19 | — | — | [contract/owner_questions.json](contract/owner_questions.json) |
| F-03 | 前回検証の不適合 (Application 実装不良) | D-01〜D-05 | — | — | §4、PR #264 |

F-01 は GUI での再現をまだ行っていない (本工程は実装前監査のため)。再制作時に、空 Project で `functions/ui/package.json` を Build に含めた場合の Build Validation の結果を Evidence として記録する。

## 14. 再現手順

```powershell
git fetch origin claude/step6-production-51165eb
git switch claude/step6-production-51165eb
cd docs/verification/step6-reverification-51165eb
python -I tests/contract_test.py --write-traceability
```

`traceability.md` が再生成され、終了コード 0 で `1714/1714 checks passed` を出力する。

## 15. 停止点

実装前監査の結果を PR #264 で報告し、独立監査を待つ。承認と Owner 判断 (少なくとも OQ-01, OQ-02) を受けるまで、Application の制作には着手しない。
