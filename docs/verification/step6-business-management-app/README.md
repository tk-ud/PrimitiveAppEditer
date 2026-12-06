# Step 6 実用Application制作検証 報告 — 業務管理アプリ

GUI Verification Cycle Step 6 (`human_quality_test`) の `sample_application_verification` (docs/primitive-app-editor/roadmap.yaml) に従い、Primitive App Editor (PAE) を制作環境として業務管理Applicationを空のProjectから制作した結果の報告です。

> 本報告は記録のみです。PAE 本体・設計資料・roadmap.yaml・GUI Map・Tool は変更していません。発見事項の roadmap への還元 (Bundle 追加 / reopen) は Step 7 の Owner 判断 (design_change) に委ねます。**Step 6 は Owner の品質確認まで完了扱いにしません。**

## 1. 結論 (要約)

| 観点 | 結果 |
| --- | --- |
| 制作能力 (end to end) | **部分的に可能。** 空の Project → Registry (Enum / Table / Column / Relation / Renderer) → Raw Data → Renderer Binding → Runtime Preview → Build / Export → Deploy (docker compose) → 生成 Web Application の起動・汎用 CRUD まで、App Editor の正規操作経路だけで到達した。 |
| 機能充足性 | **不足が大きい。** Application 固有処理 (在庫変動・棚卸し・認証・検索・集計) を App Editor で実行可能な形にする経路が無い (Function 登録経路なし / executor は Core の 3 種のみ / Build 生成物に Application コードを載せる経路なし)。`logs` namespace の Table、行 UUID を参照する Relation、unique 制約も作れない。結果として要求仕様の UI・API・業務処理の大半は未実現。 |
| 操作性 | Registry / Data / Binding / Build の基本操作は少ない手順で行えた。一方、名前規則違反がその場で示されない、Relation に名前が無い、uuid 列に値を入れられない、Tab 見出しが旧名のまま、等の問題がある。 |

## 2. 実施環境

| 項目 | 値 |
| --- | --- |
| App Editor | `tk-ud/PrimitiveAppEditer` main `100c5ce633ea542a287f26a8c1cc81c999514363` (PR #221 マージ後)。`npm run transpile-client` 後に `scripts\code.bat` で Desktop (Electron) 起動 |
| 開始条件 | PR #221 マージ済み、`roadmap.next` = `completed` (`All executable roadmap bundles are implemented.`) を確認 |
| 制作物 Repository | https://github.com/tk-ud/business-management-app (private) commit `a8ed5fee9e4e9a9ae089b7d5d17cf1b011c7b534` |
| OS / Docker | Windows 10 Home 10.0.19045 / Docker 29.5.3, Compose v5.1.4 (Docker Desktop) |
| Profile | 新規の isolated user-data-dir / extensions-dir、`--locale=en`。User Settings に `window.dialogStyle: custom` (確認ダイアログを Workbench 内に表示させるため) と `workbench.startupEditor: none` を設定 |
| 開始 Project | 空フォルダ `business-management-app` を Open (fixture / seeded-project 不使用) → `Project: Ready` ([01](screenshots/01-empty-project-open.png)) |
| 操作主体 | **AI Agent (Claude) が Workbench を CDP (Playwright `connect_over_cdp`) 経由のクリック・キー入力で操作した。** DB・Project 状態・生成物の直接編集は行っていない。操作スクリプトは [automation/](automation/)。人間による目視・手操作の UX 評価は未実施 (§8)。 |

## 3. 制作手順と利用した App Editor 機能

| # | 段階 | 利用した機能 (マニュアル ID) | 操作 | 結果 | 証跡 |
| --- | --- | --- | --- | --- | --- |
| 1 | Project | W-02 | 空フォルダを Open | `Project: Ready`、`project.sqlite` と `assets/ build/ config/ functions/ scripts/` が作成された | [01](screenshots/01-empty-project-open.png) |
| 2 | Enum | R-04, I-02 | New Enum ×9、Add Value、Inspector で Name / Label / `Value N` / `Value N label` を編集して Save | 9 Enum 作成。**Value の編集・保存はマニュアルで未確認だったが動作を確認**。空白を含む値 `await stock` も保存できた | [03](screenshots/03-enum-new.png) [04](screenshots/04-enum-user-role.png) [05](screenshots/05-enums-created.png) |
| 3 | Table / Column | R-02, R-03, I-02 | New Table ×10、Add Column (kind / enum を Quick Pick)、Inspector で Name / Label | 10 Table・60 Column。**Column Kind 変更 (enum → int、Raw Data 0 行) の保存を確認** | [06](screenshots/06-table-new.png) [07](screenshots/07-add-column-kind.png) [07b](screenshots/07-add-column-enum.png) [08](screenshots/08-column-kind-change.png) [09](screenshots/09-registry-tables.png) [10](screenshots/10-physical-table.png) |
| 4 | Relation | R-05, R-07 | New Relation → Add Join (4 段階 Quick Pick)。2 つ目の Relation は join 先に `uuid` が無く作成できず、Registry Editor の Delete で削除 | `stock_config.product_id = trade_unique_item.product_id (inner)` を作成。**Relation 定義の削除を確認** | [11](screenshots/11-relation-product_relation.png) [12](screenshots/12-relation-join-uuid-unavailable.png) [12b](screenshots/12-relation-delete-native-dialog.png) |
| 5 | Program | W-07 (Code Editor) | Code OSS Explorer の `functions/` → New File → `inventory.ts` を Code Editor に貼り付けて保存 | 保存内容が原稿と一致。TypeScript の診断 0 件 | [14](screenshots/14-app-explorer.png) [15](screenshots/15-code-editor-inventory.png) |
| 6 | Function | R-09, F-02 | Window Reload (Project Open → Function Scan) 後に Functions View / Registry > Function / Bindings `+` を確認 | **Function Registry は空のまま。Binding 候補に Function が出ない** (F-01) | [13](screenshots/13-functions-empty.png) [18](screenshots/18-functions-after-scan.png) [19](screenshots/19-binding-add-options.png) |
| 7 | Raw Data | D-02, D-04, I-05 | Add Row → Inspector → Save Row | users 1 / stock_config 1 / trade_unique_item 4 / stocks_verification 1 行 (検証用テストデータ)。`target` (uuid) は入力不能 (F-06) | [16](screenshots/16-rawdata-stock_config.png) [16b](screenshots/16-rawdata-logs.trade_unique_item.png) [16c](screenshots/16-rawdata-users.png) [17](screenshots/17-verification-target-control.png) [17b](screenshots/17-verification-row.png) |
| 8 | Renderer | R-06, A-02 | New Renderer (Text / Gauge) → Raw Data 行の Bindings `+` で input に Column を割当て | `stock_name` ← `stock_config.name`、`stock_current` ← `stock_config.current` | [20](screenshots/20-renderer-stock_name.png) [20b](screenshots/20-renderer-stock_current.png) [21](screenshots/21-renderer-binding-Stock_current.png) |
| 9 | Runtime Preview | V-01, V-02 | App Debug > Debug Viewer → Preview Step | Canvas に `Brake pad` (Text) と `3` (Gauge) を描画。**新規作成した Renderer Binding の Canvas 表示を確認** (マニュアル未確認項目)。Step で Frame 1 / `Runtime: Paused`。Function が無いため値の変化は無し | [22](screenshots/22-debug-viewer.png) [23](screenshots/23-debug-viewer-step.png) |
| 10 | Build | B-01〜B-05 | Build / Export Configuration → host `windows_wsl2` → Template `Docker Compose (default)` → `Valid.` → `Build / Export / Scaffold` | `Build: Exported`、`build/output/` に 21 ファイル | [24](screenshots/24-build-configuration.png) [25](screenshots/25-build-validation.png) [26](screenshots/26-build-exported.png) |
| 11 | Deploy | B-10 | `build/output` で `.env.example` → `.env` (DB_PASSWORD 設定) → `docker compose -p business-management-app -f compose.yml up -d --build` | database (healthy) / api / ui の 3 コンテナ起動 (exit 0)。**マニュアル未確認だった生成物の実行を確認** | [logs/deploy-compose-up.log](logs/deploy-compose-up.log) |
| 12 | 実動作 | — | 生成 API / UI に対して要求仕様の業務操作を実行 | §6 | [logs/runtime-api-operations.log](logs/runtime-api-operations.log) [27](screenshots/27-deployed-ui.png) |

Registry の最終構成は制作物 Repository の [README](https://github.com/tk-ud/business-management-app#registry-app-editor-で定義) に記載。

## 4. 要求仕様ごとの実現状況

凡例: ✅ 実現 / 🟡 部分実現 / ❌ 未実現 / ⏸ 未実施 (App Editor の範囲外または前提不成立)

### 4.1 業務管理アプリ.md

| 要求 | 状況 | 内容 / 関連する発見事項 |
| --- | --- | --- |
| 技術Stack: PostgreSQL | ✅ | Build が PostgreSQL 16 の DDL / Seed を生成し Deploy で稼働 |
| 技術Stack: C# + ASP.NET Core | 🟡 | 生成 API は ASP.NET Core (Npgsql)。EF core (reg schema 専用)・bcrypt・JWT(JwtBearer) は無い (F-03, F-20) |
| 技術Stack: Next.js + MUI + tailwind | 🟡 | 生成 UI は Next.js 14。MUI / tailwind は無い (F-03, F-19) |
| UI定義: registry を参照して map 関数で UI を作る / table 専用 interface を作らない | 🟡 | App Editor 自体は Registry Driven。生成 UI は Renderer Binding を列挙するだけで、table_registry.columns からフォーム・カードを作る UI は無い (F-19) |
| 機能 1: CRUD + search + aggregate | 🟡 | 汎用 CRUD (`/api/tables/{schema}/{table}`) のみ。search / aggregate は無い (F-20) |
| 機能 2〜5: calendar / Todo list / server notify / dashboard comment | ❌ | 生成物に該当機能が無く、追加する経路も無い (F-03) |
| public.auth (sign_in / sign_up / new_account toggle) | ❌ | `/api/auth/*` は 404 (F-20) |
| private.on_mount (`/api/registry/tables`, `/api/registry/enums`) | ❌ | 404。類似の `/api/definition` (tables / renderers / bindings) はあるが enums を含まない |
| private.admin / header navigation / dashboard | ❌ | F-03, F-19 |
| CRUD_Search_Aggregate (target toggle / search kinds / cardlist / edit / delete confirm / add modal / details) | ❌ | F-19, F-20 |
| calendar / todo (dto_registry 経由) | ❌ | dto_registry (search_surface / calendar_todo_rendering) に相当する定義が無い (F-07)。UI も無い |
| DB: reg.table_registry | 🟡 | App Editor の Registry (table_registry) で定義。ただし Deploy 後の DB には reg schema が無く、定義は `application.definition.json` のみ。`writable` は生成 API で検証されない |
| DB: reg.dto_registry | 🟡 | relation_registry (main table / join / type) で一部を表現。`search_surface`・`calendar_todo_rendering` は無い (F-07) |
| DB: reg.enum_registry | 🟡 | Enum で定義。`group_tags (text[])` に相当する項目と配列 kind が無い (F-07) |
| DB: items.users / employees | 🟡 | Table 作成済み。`employees.user` (users の uuid 参照) は Relation にできず入力もできない (F-05, F-06) |
| DB: logs.mutations / auth / items_status / items_data / aggregated | 🟡 | `logs` を選べず `items` に作成 (F-04)。`idempotency_key uuid unique` の unique は作れない (F-07)。`column_type: "type"` の型が未定義 (F-21) |
| API (auth / registry / crud search / details / insert / update / delete) | 🟡 | 生成 API は汎用 CRUD (GET / GET by uuid / POST / PUT / DELETE)。idempotency_key・logs.mutations 記録・logical delete・PATCH・dto join・writable 検証は無い。spec の path はすべて 404 (§6) |
| 運用方法 (JSON 契約発行 / JSON Contract Test 等) | ⏸ | App Editor の操作対象外。JSON 発行前に補完が必要な定義 (F-21) があり、要求仕様の規定どおり Owner 報告が必要な状態 |

### 4.2 業務管理アプリ-在庫管理.md

| 要求 | 状況 | 内容 / 関連する発見事項 |
| --- | --- | --- |
| items.stock_config | 🟡 | 作成済み。`product_id text unique` の unique は作れない (F-07)。`details` は json 列 |
| logs.stocks_verification | 🟡 | `items` に作成 (F-04)。`target: config uuid` を stock_config の行 UUID に関連付けられず、Editor で値を入力できない (F-05, F-06) |
| logs.trade_unique_item | 🟡 | `items` に作成 (F-04)。status Enum は定義済みだが Deploy 後は Enum 外の値も保存できる (F-09) |
| relation: product_id | ✅ | Relation `stock_config.product_id = trade_unique_item.product_id` (join type は仕様に無く `inner` を選択、F-21) |
| 在庫変動 (仕入れ / 入庫 / 販売 / 整備使用 / 棚卸し紛失、await stock の扱い、カレント在庫) | 🟡 | `functions/inventory.ts` に実装しテスト済み (§5)。App Editor の Runtime / 生成 API では実行できない (F-01〜F-03)。Deploy 後は汎用 CRUD で状態を手で書き換えられるだけで、`await stock` の販売も拒否されない (§6 #4) |
| 棚卸し (diff / approve で current 反映 / reject は変更しない / await stock は評決者承認) | 🟡 | 同上。Deploy 後に decision を approve にしても `stock_config.current` は変わらない (§6 #7) |
| bringout_user | 🟡 | 列は作成。記録処理は inventory.ts のみ |
| cleanup (終端状態) / databank / audit archive | ❌ | inventory.ts は cleanup 対象の抽出のみ。databank / audit archive は仕様に構造が無い (F-21) |

## 5. Application 側で実装した処理

| ファイル | 内容 | 作成経路 | 検証 |
| --- | --- | --- | --- |
| `functions/inventory.ts` | `currentStockCount` (buyed / reserved のみ)、`purchase` (await stock 発行)、`receive` (→ buyed + buying_date)、`sell` / `use` (buyed / reserved を上位から選択、await stock 不可、sold_date / used_date、bringout_user)、`lossCandidates` / `requiresVerdict` / `markLost` (await stock は承認必須)、`stocktakingDiff` / `applyVerification` (approve のみ反映、減少は lost、増加は buyed 発行、reject は不変)、`cleanupTargets` | App Editor の Code Editor | `tests/inventory.test.ts` (node `--experimental-strip-types`): **all assertions passed** |

この処理は App Editor 上では Function として登録・Binding・Preview 実行できず、Build 生成物にも含まれない (F-01〜F-03)。したがって「Application 側で実装した」状態に留まり、制作した Application の動作には組み込まれていない。

## 6. Runtime Preview / Build / Deploy / 実動作の結果

| 工程 | 結果 | 証跡 |
| --- | --- | --- |
| Runtime Preview | ✅ Debug Viewer が Raw Data を Runtime State に Load し、Renderer Binding (Text / Gauge) を Canvas に描画。Preview Step で Frame 1 (Function 0 件のため値の変化なし) | [22](screenshots/22-debug-viewer.png) [23](screenshots/23-debug-viewer-step.png) |
| Build | ✅ `Valid.` → Export、`Build: Exported`。21 ファイル (DDL / Seed / API 8 / UI 8 / definition / Scaffold 4)。`functions/inventory.ts` は Include 表示だが出力・definition (`functions: []`) に含まれない | [25](screenshots/25-build-validation.png) [26](screenshots/26-build-exported.png) |
| Deploy | ✅ docker compose up (exit 0)、3 コンテナ起動、DB healthy | [logs/deploy-compose-up.log](logs/deploy-compose-up.log) |
| 実動作: 読み取り | ✅ `/api/definition` が 10 Table・Renderer 2・Binding 2 を返す。Seed 行を取得できる。json 列は文字列で返る (F-10)。`/api/tables/logs/...` は 404 (F-04) | [logs/runtime-api-read.log](logs/runtime-api-read.log) |
| 実動作: UI | 🟡 http://localhost:3000 が 200。Renderer 2 件を汎用 JSON 表示 (Text / Gauge の描画ではない、F-19) | [27](screenshots/27-deployed-ui.png) [logs/runtime-ui.log](logs/runtime-ui.log) |
| 実動作: 業務操作 | 下表 | [logs/runtime-api-operations.log](logs/runtime-api-operations.log) |

| # | 業務操作 (要求仕様) | 実行した操作 | 期待 (要求仕様) | 実際 |
| --- | --- | --- | --- | --- |
| 1 | 仕入れ | POST trade_unique_item `{status: await stock}` | 数量分の発行 | 201 (1 件ずつの汎用 INSERT) |
| 2 | 入庫 | PUT `{status: buyed, buying_date}` | buyed + buying_date | 204 (手で値を書き換え) |
| 3 | 販売 | PUT `{status: sold, sold_date}` | buyed / reserved を上位から選択 | 204 (選択規則は無く、対象 uuid を利用者が指定) |
| 4 | await stock は販売不可 | await stock の行を PUT `{status: sold}` | 拒否 | **204 で保存された** |
| 5 | status は定義済み状態のみ | PUT `{status: "not-a-status"}` | 拒否 | **204 で保存された** (F-09) |
| 6 | kind 検証 | stock_config PUT `{current: "three"}` | 拒否 | 400 `Must be a finite number.` ✅ |
| 7 | 棚卸し approve で current 反映 | stocks_verification PUT `{decision: approve}` → stock_config 取得 | current = 3 + (2 − 3) = 2 | **current は 3 のまま** |
| 8 | 削除は logical delete + logs.mutations | DELETE → GET | 論理削除・mutation 記録 | 物理削除 (GET 404)、mutations は空 |
| 9 | spec の API | `/api/auth/sign-in`, `/sign-up`, `/api/registry/tables`, `/enums`, `/api/crud/search`, `POST /api/crud` | 各処理 | すべて 404 |
| 10 | Function Runtime | `POST /api/functions/{binding}` | — | 404 (Function Binding 0 件) |
| 11 | カレント在庫 (buyed + reserved) | 全件取得して集計 | — | 3 (await stock 1 / buyed 2 / reserved 1 / sold 1)。集計は API 外で実施 |

Deploy 後はコンテナを `docker compose down` で停止した (volume は保持)。

## 7. 発見した問題と分類

分類: **Bug** = 既存設計と実装の不整合 / **Design Gap** = Core の汎用機能の不足 / **UX** = 操作性・制作効率 / **App** = Application Responsibility / **Req** = Requirement Gap。「既知」は [operation-manual 11](../../operation-manual/11-findings.md) に既出で、本制作でも再現したもの。分類は報告者の判断であり、確定は Owner に委ねる。

| ID | 分類 | 事象 | 発生条件・操作手順 | 期待結果 | 実際の結果 | 関連仕様 | 証跡 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F-01 | Bug (既知 #4) | 新規 Project に Function を登録する経路が無く、Function Binding を作れない | `functions/inventory.ts` を Code Editor で作成 → Window Reload (Project Open / Function Scan) → Functions > Function Registry、Registry > Function、Raw Data 行の Bindings `+` | Function Scan が function_registry を登録し、Binding の候補に出る | Function Registry は空。Binding 候補は Renderer のみ | App Editer.md §30 Function / Program Scan | [18](screenshots/18-functions-after-scan.png) [19](screenshots/19-binding-add-options.png) |
| F-02 | Design Gap | Application 固有の処理を executor にする汎用経路が無い。executor は Core の `Linear` / `Save` / `Load` のみで、`functions/` の Program は実行されない | F-01 が解消しても、在庫変動・棚卸しの規則を executor として登録できない | Application 固有処理を Application Content として Runtime / Build で実行できる (sample_application_verification `application_logic`) | Program は Build の Include 一覧に出るだけ | App Editer.md §13–§18, §30 / roadmap.yaml `sample_application_verification.production.application_logic` | [15](screenshots/15-code-editor-inventory.png) [24](screenshots/24-build-configuration.png) |
| F-03 | Design Gap | Build 生成物に Application コードを含める経路が無い | Build で `functions/inventory.ts` を Include のまま Export | Application の処理 (C# `IApplicationFunction` / UI component) が生成物に載る | 出力に含まれず、definition の `functions` は `[]`。生成 API は「Application Functions を service container に登録せよ」とあるが登録箇所が生成物 (`api/Program.cs`、再 Export で上書き) にしか無く、UI の `rendererComponents` も同様。生成物の改変は禁止のため組み込めない | App Editer.md §31 / `webProgramProjection.ts` の Boundary コメント | [logs/editor-build-log.txt](logs/editor-build-log.txt), 制作物 `build/output/` |
| F-04 | Bug | `logs` namespace の Table を作れない | Registry > New Table → Inspector / Registry Editor Tab | `table_registry.schema: items \| logs` のどちらかを選べる | 常に `Schema: items`。Inspector は Name / Label のみ。`logs` の Table は `items` に作るしかない (Deploy 後は `/api/tables/items/...`) | App Editer.md §4 Logical Namespace, §8 table_registry | [06](screenshots/06-table-new.png) [10](screenshots/10-physical-table.png) |
| F-05 | Design Gap | Relation の join 列に行 UUID (`uuid`) を選べず、他 Table の行への参照 (`target: config uuid`、`employees.user`、`mutation_uuid` 等) を Relation で表せない | New Relation (main `stocks_verification`) → Add Join → join table `stock_config` → main column `target` → join 列 | `stock_config` の `uuid` を選べる | 候補は `name / product_id / details / current` のみ。fixture は別の `id` 列を設けて回避している | App Editer.md §7 UUID Identity, §10 relation_registry | [12](screenshots/12-relation-join-uuid-unavailable.png) |
| F-06 | Bug | Relation の無い `uuid` 列は Inspector で値を入力できない | `stocks_verification` で Add Row → `target` | uuid を入力・選択できる (Kind Dispatch) | 選択肢の無い select になり、空のまま保存するしかない | Editor UI.md §6 Kind Dispatch / operation-manual I-05 | [17](screenshots/17-verification-target-control.png) |
| F-07 | Design Gap | Registry に一意制約・配列 kind・DTO の付加情報が無い | Column の Inspector (Not null / Writable / Searchable のみ)、kind 一覧 | `uuid unique` / `text unique`、`text[]`、dto_registry の `search_surface` / `calendar_todo_rendering` を定義できる | 定義手段が無い | App Editer.md §8, §10, §11 | [07](screenshots/07-add-column-kind.png) |
| F-08 | UX | Relation に名前・ラベルが無く、Side Bar / Tab / Inspector で main table 名だけが表示される。同じ main table の Relation を見分けられない | New Relation 作成後 | 識別できる表示 | `stock_config` / `logs.stocks_verification` の表示のみ、Inspector は `Open …` ボタンのみ | Editor UI.md §19 Item Identity | [11](screenshots/11-relation-product_relation.png) |
| F-09 | Bug | 生成 API / DDL が enum 列の値を検証しない | Deploy 後 `PUT trade_unique_item {status: "not-a-status"}` | Enum 外の値を拒否 | 204 で保存。DDL は `TEXT` で CHECK 無し、RequestValidation は enum を文字列として扱う | App Editer.md §8 kind (enum), §31 | [logs/runtime-api-operations.log](logs/runtime-api-operations.log) #5 |
| F-10 | Bug | 生成 API が json (jsonb) 列を JSON 値ではなく文字列で返す | `GET /api/tables/items/stock_config` | `details` が JSON 配列 | `"details":"[{\"location\": ...}]"` の文字列 | App Editer.md §31 | [logs/runtime-api-read.log](logs/runtime-api-read.log) |
| F-11 | Bug (既知 #1) | Data Grid の json 列が `[object Object]` | stock_config の Raw Data | Kind Dispatch の表示 | `[object Object]` | Editor UI.md §6 | [16](screenshots/16-rawdata-stock_config.png) |
| F-12 | Bug (既知 #2) | 新規作成した定義の Tab 見出しが既定名 (`enum_1` / `table_1`) のまま。連続作成すると同名 Tab が並ぶ | New Enum ×9 (各回 Inspector で Name / Label を変更して Save) | 現在の name / label | 9 つの Tab がすべて `enum_1` | App Editer.md §39 Views State Consistency | [05](screenshots/05-enums-created.png) |
| F-13 | UX | 名前規則違反がその場で示されず、Save 後に内部形式のメッセージが出る。拒否後も入力欄に違反値が残る | Table `users` の Name を `Users` / `employees` に変更 (Tab で確定) → Save | 入力時に Invalid 表示、または利用者向けの文言 | 入力時は valid・Save 有効。Save 後に `schemaValidate: table 'Users': Primitive App Editor table name must match ^[a-z]…` / `schemaValidate: tables 'employees' and 'employees' resolve to the same physical table 'items__employees'`。永続状態は変わらない (再選択で元に戻る) | Editor UI.md §6 / operation-manual 02 名前の規則 | [28](screenshots/28-name-rule-Users.png) [28b](screenshots/28-name-rule-uppercase-save.png) [28c](screenshots/28-name-rule-duplicate-save.png) |
| F-14 | UX | App Explorer に Project ルートしか表示されず、Program ファイルを作る操作も無い | Activity Bar `App Explorer` | `functions/` 等が見え、Program を作成・編集できる | ルートのみ。作成は Code OSS 標準 Explorer で行った | App Editer.md §39 / Editor UI.md | [14](screenshots/14-app-explorer.png) |
| F-15 | UX | Inspector の値変更は入力欄から focus を外す (change) まで Save が有効にならない | Inspector で 1 項目だけ入力し、focus を外さずに Save を確認 | 入力中に Save が有効になる | focus を外すまで Save は無効。**人がマウスで直接 Save を押した場合に 1 回で保存できるかは未確認** (自動操作では Tab で確定した) | Editor UI.md §6 | — |
| F-16 | Bug (候補) | datetime-local 入力がタイムゾーン変換されずに UTC として保存される | Raw Data の timestamp に `2026-12-01T10:00` (JST 環境) | ローカル時刻として解釈、または明示 | `2026-12-01T10:00Z` で保存・Seed 出力 | Editor UI.md §6 (timestamp) | [16b](screenshots/16-rawdata-logs.trade_unique_item.png) |
| F-17 | UX | Build Log が Window Reload で消え、Export 結果を後から確認できない | Export → Window Reload → Build Log | 直近の Export 記録 | `No output.` | Editor UI.md (Bottom Panel) | [30](screenshots/30-build-log.png) |
| F-18 | UX / Req | Raw Data Grid の行順が入力順ではなく UUID 順で、「上位から選択」の順序を Editor 上で表せない | trade_unique_item に 4 行追加 | 入力順 / 指定順 | UUID 順に並ぶ。要求仕様にも順序の定義が無い (F-21) | — | [16b](screenshots/16-rawdata-logs.trade_unique_item.png) |
| F-19 | Design Gap | 生成 UI が Primitive Renderer (Text / Gauge) を描画せず汎用 JSON 表示になる。Runtime Preview と見た目が一致しない | Deploy 後 http://localhost:3000 | Preview と同等の Renderer 表示 | `<pre>{"value": "Brake pad"}</pre>` 等 (`rendererComponents` が空) | App Editer.md §27, §31 | [27](screenshots/27-deployed-ui.png) vs [22](screenshots/22-debug-viewer.png) |
| F-20 | App | 認証 (bcrypt / JWT)、registry API、search / aggregate、idempotency・mutation 記録、logical delete、calendar / todo / dashboard 等は Application の実装責務。ただし F-02 / F-03 により App Editor で制作した Application に組み込む経路が無い | §6 #8 #9 | — | 未実装 | 業務管理アプリ.md API定義 | [logs/runtime-api-operations.log](logs/runtime-api-operations.log) |
| F-21 | Req | 要求仕様の未定義事項 (補完していない) | — | — | 下記 | 業務管理アプリ.md / -在庫管理.md | — |

F-21 の内訳 (本検証では補完せず、必要な選択は最小限として記録):

- Enum の値: action group / mutation status group / auth status group / items status group / users.current_status / employees.current_status は値が無い → 値なしの Enum として作成。user role は `admin` / `normal` (仕様の `role=admin` / `default role normal` から)。
- 各列の `not_null` / `writable` / `searchable` の値 → App Editor 既定値 (Not null off / Writable on / Searchable off) のまま。
- dto_registry の実データ、relation の `join_type` → product_id の Relation は Quick Pick 必須のため `inner` を選択。
- `items_data.column_type: "type"` の型 → `text` で作成。
- 「上位から選択」の順序、在庫 `current` (float) と個体数 (整数) の対応、`season_stock` / `set_count` の用途、aggregated の kind / values、databank / audit archive / タイムラプス検証の構造、cleanup の「一定期間」、初期管理者の作成方法。
- 運用方法の JSON 契約は、上記の補完が必要なため発行していない (仕様の「JSON 発行前に定義補完しなければならない場合は Owner に報告」に該当)。

## 8. 未実現・未確認事項

- **人間による操作・UX 評価は未実施。** すべての GUI 操作は AI Agent が CDP 経由で行った。ホバー表示・クリック感・視認性等の主観評価、F-15 の人の操作での挙動は未確認。
- Function Binding / Function Graph / Dependency / Save・Load Persistence: F-01 により実施できず未確認。
- Assets / Sprite Renderer、Deploy Template の Duplicate / New / 編集、setup script、`linux` / `macos` ホスト、Output Path の変更、再 Export (`-001`) 後の Deploy: 未実施。
- Column Kind 変更時の Raw Data 移行 (データありの場合)、Table / Enum 定義の削除、join の並べ替え・削除: 未実施。
- 生成 API の認証・Function Runtime (`/api/functions/{binding}`) の実行: Function Binding が無いため未確認。
- 要求仕様の UI (§4.1) と業務処理 (§4.2) の大半: 未実現 (F-02, F-03, F-19, F-20)。

## 9. テスト結果

| テスト | 結果 |
| --- | --- |
| `node --experimental-strip-types tests/inventory.test.ts` (制作物 Repository) | passed |
| 生成 API の業務操作 (§6) | 11 項目実行。期待どおり: #6。要求仕様と不一致: #4, #5, #7, #8, #9。参考: #1〜#3, #10, #11 |
| Build Validation | `Valid.` |
| docker compose up | exit 0 |

## 10. 禁止事項の遵守

- PAE 本体・設計資料・roadmap.yaml・GUI Map・Tool は変更していない (本 PR は `docs/verification/` 配下の追加のみ)。
- `project.sqlite`・Physical Table・生成物 (`build/output/`) を直接編集していない。Deploy で作成した `build/output/.env` は `.env.example` の指示に従う利用者作業であり、Repository には含めていない。
- Application 固有仕様を Core に組み込んでいない。修正 Bundle / Issue は追加していない。
- 未実施・未確認の項目は §8 に記載し、成功として扱っていない。

## 11. 証跡一覧

- [screenshots/](screenshots/): 実機スクリーンショット 36 枚 (1440×900、`--locale=en`)
- [logs/](logs/): Deploy (compose up / api / ui / database)、生成 API の実行ログ、生成 UI、Editor Build Log
- [automation/](automation/): GUI 操作に使った CDP ドライバ (`pae.py`) と操作ヘルパ (`lib.py`)
