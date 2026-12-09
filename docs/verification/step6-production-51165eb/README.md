# Step 6 Application制作・品質検証 報告 — 業務管理アプリ (main 51165eb)

- 検証対象 commit: `51165eb78ff294bed8ccb50f1bf2f64b0b375151` (main, Merge PR #263)
- 実施日: 2026-12-09 (JST)
- 実施者: Claude (AI 操作。人間による主観 UX 評価は含まない)
- 参照資料: README.md (GUI Verification Cycle Step 6) → roadmap.yaml `sample_application_verification` → docs/primitive-app-editor/業務管理アプリ.md → 業務管理アプリ-在庫管理.md → docs/operation-manual → App Editer.md (§17, §19, §31, §39)
- 前回 Step 6 報告: [../step6-business-management-app/](../step6-business-management-app/) (100c5ce, F-01..F-21)。本報告は新規ディレクトリで独立に記録する。

## 1. 結論 (要約)

- 空の Project から GUI 通常操作のみで Registry (Enum 9 / Table 10 / Relation 3 / Renderer 3)、Raw Data、Function Declaration / Binding、Renderer Binding を制作し、Application Code Boundary に従って Working Directory に C# (6 ファイル) と Next.js (13 ファイル) を PAE エディタ上で作成した。Runtime Preview → Build / Export → Docker Compose Deploy → 実運用検証まで到達した。
- 実運用検証: API 46 項目 (R-01..R-46) すべて期待値一致、UI 20 項目 (U-01..U-20) すべて期待値一致 (最終 Deploy、初期化 DB)。ただし R-41 / R-42 は「期待どおり問題が再現した」観測項目であり、要求充足ではなくセキュリティ上の発見事項 (N-03 / N-02 / N-18) である。
- 再 Build で Application code が失われないこと (Export 2 回のハッシュ比較) を確認した。
- 主要な発見事項:
  - **N-01 (Core 動作不良)**: Build / Export Configuration の Raw Data table 除外設定が、Working Directory の変更 (ファイル新規作成・既存ファイル編集) のたびに Included へ戻る。3 回再現。気付かずに Export すると除外したはずのテーブルが seed される。
  - **N-02 / N-03 (Core 機能不足・セキュリティ)**: `writable` が Application Definition に含まれず実行時に判定不能 (一般ユーザが自分の role を admin に変更できた: R-42)。生成 API `/api/tables/{schema}/{table}` は認証なしで `pass_hash` を含む全列を返し (R-41)、Application 側から保護する拡張点がない。
  - **N-04 (Core 機能不足)**: Function Binding の constructor を GUI で編集できない (Aggregate は既定 `count` 固定)。
  - calendar / todo / dashboard、reg schema の実行時 CRUD、enum registry API、JSON Contract は仕様不足・Core 機能不足により **blocked**。仕様不足は独自に確定せず §8 に Owner 判断事項として列挙した。
- 本報告で Core・Code OSS・GUI Map・GUI Debug Tool・Fixture Generator・roadmap.yaml・diagnostics は変更していない。Step 7 (分析・設計変更・修正 Bundle) には進まず、ここで停止する。

## 2. 開始条件の確認

| 条件 | 結果 | 根拠 |
| --- | --- | --- |
| 最新 main 取得 | 51165eb78ff (PR #263 merge) | `git log` |
| 全 Bundle implemented | 114 bundles implemented、`roadmap_next` = completed ("All executable roadmap bundles are implemented.") | [evidence/logs/start-condition-roadmap-next.json](evidence/logs/start-condition-roadmap-next.json) |
| diagnostics open / planned 0 件 | resolved 16 / wontfix 7 / open・planned 0 | roadmap.yaml 読み取り |
| Open PR・Issue 0 件 | 0 / 0 | `gh pr list` / `gh issue list` |
| 最新 main CI 全成功 | Component Fixtures 48204706169、Monaco Editor checks 48204706246、Code OSS 48204706341、CodeQL 48204706199 すべて success | [evidence/logs/start-condition-ci.json](evidence/logs/start-condition-ci.json) |

**開示**: 開始時点で上記 CI のうち 2 run が in_progress だった。その状態で GUI 作業 (PAE 起動・空 Project 作成) を開始してしまい、完了後にすべて success であることを確認した。開始条件の厳密な順序には反しているため記録する。CI 結果自体は全成功で、検証対象 commit は変わっていない。

## 3. 実行環境

| 項目 | 値 |
| --- | --- |
| OS | Windows 10 Home 10.0.19045 |
| PAE | `scripts\code.bat` (51165eb をビルドした Code OSS dev 起動)、`--locale=en --disable-workspace-trust --new-window`、独立 `--user-data-dir` / `--extensions-dir`、`--remote-debugging-port=9333`、`VSCODE_SKIP_PRELAUNCH=1` |
| GUI 操作 | Playwright for Python を CDP (`connect_over_cdp`) で Workbench に接続し、クリック・キー入力・貼り付けで操作 ([automation/](automation/))。ウィンドウ 1200×800 (CDP の setWindowBounds 非対応のため既定のまま) |
| Deploy | Docker 29.5.3 (Docker Desktop, WSL2)、`docker compose -p step6r2 -f compose.yml up -d --build` |
| 実運用検証 | API: Python urllib + `docker exec psql` で DB 比較。UI: Playwright + ローカル Chromium (ms-playwright chromium-1228) |
| 作業領域 | Core リポジトリ外の `E:\User\AppEditer\pae-step6-r2\` (projects / app-src / automation / evidence / seed-config) |

PAE のユーザ設定は自動貼り付けの忠実性のため既定から以下を変更した (Core の変更ではない): `editor.autoClosingBrackets/Quotes` 等の自動補完・自動インデント・formatOnPaste・suggest を無効化、`files.eol` = `\n`、`window.dialogStyle` = custom、`files.simpleDialog.enable` = true、`workbench.startupEditor` = none、telemetry off、workspace trust off。全文: [evidence/logs/pae-user-settings.json](evidence/logs/pae-user-settings.json)。

## 4. 制作手順 (A. Application 制作)

AI 自動操作の所要時間 (スクリーンショットのタイムスタンプ、JST)。人間の操作時間の推定ではない。

| # | 工程 | 使用機能 | 時刻 | 主な Evidence |
| --- | --- | --- | --- | --- |
| 1 | PAE 起動、Sign-in をスキップ、File > Open Folder で空フォルダを開く | Welcome、Open Folder (simple dialog) | 10:40–10:42 | 00, 01-open-folder-dialog, 02 |
| 2 | Enum 9 件作成 (user_role, user_status, employee_status, action, mutation_status, auth_status, items_status, decision, trade_status) | Registry > Enum editor | –10:44 | 04–07 |
| 3 | Table 10 件作成 (items.users / employees / stock_config、logs.mutations / auth / items_status / items_data / aggregated / stocks_verification / trade_unique_item)、kind・unique・searchable・writable・not null 設定 | Registry > Table editor、Column Inspector | –10:53 | 08–13 |
| 4 | Relation 3 件 (employee_user left、product_id inner、verification_target inner) | Registry > Relation editor | –10:54 | 14–17 |
| 5 | Renderer 3 件 (stock_name: Text、stock_current: Gauge、stock_available: Gauge 未使用) | Registry > Renderer | –10:56 | 18 |
| 6 | Raw Data 入力 (users: admin、stock_config 2 件、trade_unique_item 5 件、stocks_verification 1 件) | Raw Data grid / Inspector | –10:59 | 19–24 |
| 7 | Function Declaration `details_set_count_total.function.json` と `Aggregate.cs` を Working Directory に作成 → Function Scan 登録 | Code OSS Explorer New File、エディタ、Function Scan | –11:03 | 25–27 |
| 8 | Function Binding (Brake pad details → current、tick、overwrite)、Renderer Binding (stock_name←Name、stock_current←Current) | Binding editor | –11:05 | 28–32 |
| 9 | Runtime Preview (Frame 0 → Step) | Debug Viewer | 11:05 | 33–35 |
| 10 | Build / Export 1 回目 (Application code は Aggregate.cs のみ) | Build / Export Configuration | 11:10 | 36–41 |
| 11 | C# 5 ファイル・Next.js 13 ファイルを PAE エディタで作成 (自作 `author.py`: New File → 貼り付け → 保存。全ファイル作成後にソースとバイト一致を確認: 18/18 IDENTICAL) | Code OSS Explorer、エディタ | –11:2x | 43 |
| 12 | Raw Data 除外の再設定 → Export (最終)、再 Export (保持確認) | Build / Export | 11:27–11:30 | 42–45 |
| 13 | UI 不具合修正 (Application 固有、N-16) → CrudSearch.tsx を GUI で再編集 → 除外再設定 → Export | エディタ、Build / Export | 11:34 | 46, 47 |

回避操作:
- `items.users.pass_hash` (writable: false) は Raw Data Inspector で入力不可だった。Column の Writable を一時的に on → ハッシュ入力 → off に戻した (Registry 編集 2 回の追加操作。データは保持)。→ N-02
- Raw Data table の除外は Working Directory 変更のたびに戻るため、Export 直前に毎回再設定した (計 3 回)。→ N-01
- Application code の作成は App Explorer に作成操作がないため Code OSS Explorer の New File を使用した。→ N-13
- 初期 admin ユーザは仕様に作成手段がないため、Raw Data にテスト用ハッシュで投入した (テスト値はリポジトリ外 `seed-config/`)。

## 5. Application 構成

Build 出力の構成 (PAE 生成) に Application code を統合した:

| 層 | 生成 (PAE) | Application code (Working Directory → 出力先) |
| --- | --- | --- |
| DB | `001_init_postgresql.sql`、`002_seed_data.sql` (PostgreSQL 16.4) | — |
| API (ASP.NET Core 8) | Program.cs、ApplicationDefinition.cs、TableRuntime.cs、FunctionRuntime.cs、RequestValidation.cs、`/api/definition`、`/api/tables/...`、`/api/functions/{binding}` | `functions/Aggregate.cs` → `api/Application/Aggregate.cs` (IApplicationFunction)、`functions/Application/{Store,Auth,Crud,Inventory,BusinessModule}.cs` → `api/Application/Application/` (IApplicationModule) |
| UI (Next.js 14) | `ui/app/page.tsx` (Renderer Binding 表示 + Application routes 一覧)、`ui/lib/*` | `functions/ui/app/{auth,search,details,inventory,admin,calendar,todo,dashboard}/page.tsx`、`functions/ui/application/{client.ts,KindField.tsx,AppShell.tsx,CrudSearch.tsx,renderers.tsx}` |
| Deploy | `compose.yml`、`.env.example`、`api/Dockerfile`、`ui/Dockerfile` (Docker Compose default template、host windows_wsl2) | — |

Application 側の実装内容 (仕様の API 定義に対応):
- 認証: `POST /api/auth/sign-up` / `sign-in` (PBKDF2-SHA256 ハッシュ、HS256 JWT、logs.auth 記録)。bcrypt / JwtBearer は依存追加手段がないため代替 (N-05)。
- Registry: `GET /api/registry/tables` / `dtos` (Application Definition から提供)、`/api/registry/enums` は 501 (N-06)。
- CRUD: `GET /api/crud/search` (text / date / hybrid、dto join)、`GET/POST/PATCH/DELETE /api/crud/{id}`。全更新は idempotency_key 付き 1 mutation (logs.mutations)、items schema は logs.items_status / items_data を記録、items の削除は論理削除。
- 在庫: `/api/inventory/{stocks,items,purchase,receive,sell,use,lost,stocktaking,stocktaking/{id}/decide,cleanup-targets}` (パスは仕様未定義のため Application 側で決定。§8 Q-11)。
- UI: 仕様 UI 定義の public.auth / private (on_mount、header、CRUD_Search_Aggregate、details、admin redirect) を素の React で実装 (MUI / Tailwind は依存追加不可: N-05)。calendar / todo / dashboard は blocked 理由を表示。

制作 Application の保存先 (Core リポジトリから分離): **https://github.com/tk-ud/business-management-app** branch `step6-production-51165eb` (commit a169997)。Project (`project.sqlite`)、Working Directory (`functions/`)、Build 出力 (`build/output/`、`.env` を除く) を含む。再現手順はその README に記載。

## 6. 要求仕様と結果の対応表

結果区分: passed / failed / blocked / not_executed。

### 6.1 業務管理アプリ.md

| 要求 | 結果 | 根拠 |
| --- | --- | --- |
| public.auth sign_in (POST /api/auth/sign-in) | passed | R-01, R-02, R-03, R-08, U-03 |
| public.auth sign_up / pass_confirm / new_account toggle | passed | R-05, R-06, R-07, U-04, U-05 |
| private: 未認証の拒否 | passed | R-04, U-01 |
| on_mount registry tables | passed | R-09, U-08 |
| on_mount registry enums | blocked | R-10 (501)。enum_registry が Application Definition にない (N-06) |
| admin: role=admin 以外は redirect | passed | U-06, U-07 |
| admin: reg schema の CRUD + search | blocked | reg schema = App Editor Registry であり実行時は読み取り専用の Definition のみ (N-06、Q-07)。U-20 で blocked 表示 |
| header navigation (search / calendar / todo / dashboard / sign_out) | passed | U-08 |
| dashboard admin_message (markdown, free writing) | blocked | 保存先・編集手段が仕様にない (Q-09) |
| CRUD_Search_Aggregate: table toggle と kind (date only / text only / hybrid) | passed | U-10 (kind は start_date / end_date と searchable 列から導出: Q-08) |
| search text only | passed | R-17, U-10 |
| search date only / hybrid | passed | R-44, R-45, R-46 (logs.aggregated)、R-19 (期間列のない表は 400) |
| cardlist details (new tab, dto_id) | passed | U-12, R-18 |
| edit_true: kind dispatch と Enter key up で PATCH | passed | U-11, R-15, R-16 |
| edit_true: `writable == true` 条件 | failed | writable が実行時に不明のため全列編集可能 → R-42 で role 昇格 (N-02, N-18) |
| delete: confirm → DELETE (idempotency_key) | passed | U-13, R-20 (items は論理削除)。logs は 501 (Q-05) |
| add modal: kind dispatch、required、completed message | passed | U-09 |
| add modal: `writable: true` filter | failed | N-02 と同じ理由で全列表示 |
| details (GET /api/crud/{id}, dto_id) | passed | U-12, R-18 (ただし join 先の全列を返す: N-17) |
| calendar | blocked | dto_registry.calendar_todo_rendering / search_surface、log の start / end が未定義 (Q-04) |
| todo | blocked | 同上 + status (Q-04) |
| DB 定義 (10 テーブル、enum、relation) | passed | 001_init_postgresql.sql、R-09, R-11 |
| Mutation / Idempotency | passed | R-13, R-23, R-33 |
| items_status / items_data 履歴 | passed | R-14, R-15, R-20 |
| Aggregate (Function) | passed (制約付き) | R-40 (`/api/functions/{binding}` で count=2)。Runtime Preview §7.1。constructor を GUI で変更できない (N-04)。Aggregate 用の業務 API は仕様未定義 (Q-10) |
| 運用方法: JSON 正本化 / JSON を利用した Test 実装 | blocked | 正本 JSON の発行主体・形式が Owner 判断待ち (Q-12) |

### 6.2 業務管理アプリ-在庫管理.md

| 要求 | 結果 | 根拠 |
| --- | --- | --- |
| 仕入れ (発注済み未入庫 = await stock) | passed | R-22, R-23, U-15 |
| 入庫 (await stock → buyed、buying_date) | passed | R-25, R-26, U-16 |
| 販売 / 整備使用 (buyed / reserved から上位、sold_date / used_date / bringout_user) | passed | R-27, R-28, U-17 (「上位」は buying_date 昇順と解釈: Q-13) |
| await stock は販売・使用不可 | passed | R-24, R-29 |
| 紛失 (buyed / reserved → lost、await stock は承認者判断が必要) | passed | R-30, R-31 |
| 棚卸し申請 (pending、request_user) | passed | R-34, U-18 |
| 棚卸し承認 / 却下 (verdicter のみ、二重決定不可) | passed | R-35, R-36, R-37, R-38, R-39, U-19 (verdicter = admin は暫定: Q-14) |
| ユニークアイテム管理 | passed | R-22..R-31, R-39 |
| 帳簿在庫 (stock_config.current) とユニークアイテムの関係 | blocked | 仕様未定義 (Q-15)。仕入れ / 販売は current を更新しない実装。UI 1 回目実行で book 3 / buyed 1 の不整合による 409 を観測 ([runtime-ui-verify-run1.log](evidence/logs/runtime-ui-verify-run1.log), ui-07 初回) |
| 片付け (sold / used / lost の整理、期間、databank、監査アーカイブ) | blocked | 対象一覧のみ実装 (R-32)。期間・移送先が未定義 (Q-16) |

## 7. Runtime Preview / Build / Deploy / 実運用の結果

### 7.1 B. Runtime Preview — passed
- Frame 0: stock_name "Brake pad"、stock_current Gauge 3 (Raw Data の値)。
- Step → Frame 1: Function Binding (Aggregate count) により Gauge 1、Function Output "Details set count total -> 1"、Runtime Paused。
- Preview 後も Raw Data の current は 3 のまま (Preview が永続データを書き換えない)。Evidence: 33, 34, 34b, 35。

### 7.2 C. Build — passed (N-01 の回避操作あり)
- Build Validation "Valid."、Export 43 ファイル。Application code 19 ファイル + Function Declaration が出力に統合され、`ui/lib/application.ts` に Application routes 8 件と renderer components が登録された (44, 47)。
- `002_seed_data.sql` は除外設定どおり users / stock_config のみ (除外を Export 直前に再設定した場合)。
- 再 Build: Export を 2 回行い、既存出力ファイルのハッシュが全件一致 (追加されたのは番号付き scaffold コピーのみ: N-14)。Working Directory の各ファイルと出力先がバイト一致 ([hash-after-export1.txt](evidence/logs/hash-after-export1.txt), [hash-after-export2.txt](evidence/logs/hash-after-export2.txt))。

### 7.3 D. Deploy — passed
- `.env.example` を `.env` にコピーして `DB_PASSWORD` にテスト値を設定 (scaffold の指示どおり。値はリポジトリに含めない)、`docker compose -p step6r2 -f compose.yml up -d --build`。database healthy → api → ui 起動 ([deploy-up.log](evidence/logs/deploy-up.log))。UI 修正後の再 Deploy も成功 ([deploy-up-3.log](evidence/logs/deploy-up-3.log))。API コンテナログに例外なし ([api-container.log](evidence/logs/api-container.log))。

### 7.4 E. 実運用検証
- API: [automation/runtime/api_verify.py](automation/runtime/api_verify.py)、最終実行 42/42 ([runtime-api-verify.log](evidence/logs/runtime-api-verify.log), [runtime-api-results.json](evidence/logs/runtime-api-results.json))、補足 4/4 ([runtime-api-dates-verify.log](evidence/logs/runtime-api-dates-verify.log))。DB 状態: [db-state-after-api-verify.txt](evidence/logs/db-state-after-api-verify.txt)。
- UI: [automation/runtime/ui_verify.py](automation/runtime/ui_verify.py)、最終実行 20/20 ([runtime-ui-verify.log](evidence/logs/runtime-ui-verify.log))、スクリーンショット `ui-*.png`。
- 各最終実行は `docker compose down -v` で DB を初期化した直後に行った。
- 経過の開示:
  - API 1 回目は 38/42。失敗 4 件はテストスクリプトの誤り (logs.items_status / items_data の列名を `target` と誤記、mutation 件数の期待値の数え違い) で、Application は変更せずスクリプトを修正して再実行した ([runtime-api-verify-run1.log](evidence/logs/runtime-api-verify-run1.log))。
  - UI 1 回目は U-09 で停止。原因は Application の不具合 (N-16) で、修正して再 Build・再 Deploy した。2 回目 18/20 の失敗 2 件はテストの期待値誤り (await stock セルの数え方、および Q-15 による 409) で、テストを修正した ([runtime-ui-verify-run1.log](evidence/logs/runtime-ui-verify-run1.log))。

### 7.5 前回 Step 6 からの改善確認 (観測)

| 前回 | 今回の観測 |
| --- | --- |
| F-01 Function Declaration が登録されない | `*.function.json` が Function Scan で登録される (27) |
| F-04 schema 選択不可 | Table の schema items / logs を選択可能 |
| F-05 / F-08 Relation name / label、Row Identity join | 設定可能、Row Identity への join が機能 (R-18) |
| F-06 uuid 列入力 | Relation による選択入力が可能 |
| F-07 unique / array / group_tags | unique・group_tags 設定可能。unique 違反はインライン表示 "Another row already has this value (unique)." と Save 無効化 (22) |
| F-11 json グリッド表示 | 表示される |
| F-12 タブタイトル | label に追従 |
| F-14 App Explorer | functions / scripts を表示 (作成操作は未提供: N-13) |
| F-16 timestamp タイムゾーン | Asia/Tokyo 表示 |
| F-18 Raw Data 行順 | 未改善 (N-10) |
| — Application Code Integration | Export に統合される (§7.2) |

## 8. 発見事項

分類: Core機能不足 / Core動作不良 / 操作性 / 操作マニュアル不足・不整合 / Application固有実装問題 / サンプル仕様不足・不整合 / 実行環境問題。「観測」は実際に確認した事実、「推測」は原因の見立て。

### 8.1 発見事項一覧

| ID | 分類 | 対象仕様 | 使用機能 | 操作手順 | 期待 | 実測 (観測) | 再現条件 | 影響 | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N-01 | Core動作不良 | App Editer.md Build / Export (Include Seed Data、Raw Data tables) | Build / Export Configuration | Raw Data tables で Stocks verification / Trade unique item を Excluded → Working Directory にファイル作成 (または既存ファイル編集・保存) → Configuration を再表示 | 除外設定が保持される | Excluded にしたテーブルが Included に戻る (4 テーブルすべて Included 表示)。host / template は保持。1 回目の Export では除外したテーブルが 002_seed_data.sql に出力された | 3 回再現 (Aggregate.cs 追加時、18 ファイル作成時、CrudSearch.tsx 編集時) | 意図しない seed データの配布。毎回の再確認が必要 | 41, 42, 43, 46、s67/s68/s69 出力 |
| N-02 | Core機能不足 | 業務管理アプリ.md UI定義 `writable` (treenode.edit_true / add.modal) | Registry Column Writable、Application Definition、Raw Data Inspector | Column を writable: false に設定 → Raw Data で値入力 / Build 出力を確認 | Editor で初期値投入可能、Application が writable を参照可能 | Raw Data Inspector で writable: false 列が入力不可 (Writable を一時 on にして回避)。application.definition.json の columns に writable がない。Application は writable 判定ができず R-42 で一般ユーザが自分の role を admin に変更できた | 常時 | 権限昇格。仕様の edit / add 条件を実装できない | 21, R-42, application.definition.json |
| N-03 | Core機能不足 (セキュリティ) | App Editer.md §31 生成 API | 生成 `/api/tables/{schema}/{table}` | 認証なしで `GET /api/tables/items/users` | Application が認証・列制限を掛けられる | 200 で pass_hash を含む全列を返す。IApplicationModule は ConfigureServices / MapEndpoints のみで、生成エンドポイントにフィルタを掛ける拡張点がない (推測: ミドルウェア追加手段もない) | 常時 | パスワードハッシュ漏えい、任意データ改変 (POST / PUT / DELETE も同様に無認証と推測。GET のみ確認) | R-41 |
| N-04 | Core機能不足 | App Editer.md §19 Function Binding constructor | Function Binding 追加フォーム、Binding Inspector | Aggregate の Binding を作成し constructor op を変更しようとする | constructor を編集可能 | 編集 UI がない。Definition の constructor は `{}` で既定値 count のみ | 常時 | sum / average 等の集計を Binding で選べない | 28, 29, application.definition.json |
| N-05 | Core機能不足 | 業務管理アプリ.md 技術 Stack (MUI、Tailwind、bcrypt、JWT 等) | Build 出力 csproj / package.json | 依存追加手段を探す | Application が NuGet / npm 依存を追加できる | csproj は Npgsql 8.0.3 のみ、package.json は next / react のみ。生成ファイルは上書きされ、Application code からの追加手段がない | 常時 | PBKDF2 / 自作 HS256 JWT / 素の React で代替。仕様 Stack と相違 | build/output/api/*.csproj, ui/package.json |
| N-06 | Core機能不足 | 業務管理アプリ.md on_mount enums、admin reg schema | Application Definition | Build 出力の application.definition.json を確認 | enum_registry (name / group_tags)、Registry の label、dto の search_surface 等を参照可能 | tables / relations / functions / renderers / bindings のみ。enum は列ごとの値のみ | 常時 | /api/registry/enums 501、reg schema CRUD 不可 | R-10, U-20 |
| N-07 | Core機能不足 (仕様準拠・負担) | App Editer.md §17 Primitive executor | Build Validation | Function Binding を持つ状態で Build | Core Primitive (Aggregate) が実行時に提供される | "executor 'Aggregate' has no Program" で Build 不可。Application が Aggregate.cs を実装して解消 | Core primitive を使う Binding がある場合 | Primitive ごとに Application 実装が必要 | 36–39 |
| N-08 | 操作性 | Registry Enum editor | Enum 値一覧 | label と value を持つ値を追加 | label と value が区別して表示 | "Adminadmin" のように連結表示 | 常時 | 値の確認が困難 | 05, 06 |
| N-09 | 操作性 | Relation editor | join 列ピッカー | text 列と Row Identity の join を選択 | 不正な組み合わせは選択肢に出ない、または editor 内で理由表示 | 選択肢に出る。保存は拒否されるが editor 上は無反応で、理由は App Editor > Diagnostics にのみ内部文言と relation UUID 付きで表示 | 型不一致 join の選択 | 原因特定に時間を要する | 17, 17b |
| N-10 | 操作性 | Raw Data grid | 行表示 | 行を追加 | 追加順 / index 順で表示 | UUID 順 (前回 F-18 と同じ) | 常時 | 入力直後の行を見失う | 23 |
| N-11 | 操作性 | Build / Export Configuration | 行ラベル | 一覧を表示 | 内容を表すラベル | "Row N" のみの行がある | 常時 | 設定対象の識別が困難 | 36 |
| N-12 | 操作性 | Build Log | ログ表示 | 空の Declaration を一時的に保存後、正しい内容で保存 | 解消済みエラーが残らない、または区別される | "Declaration is not JSON" が以降の Export ログにも残る | 一時的な不正ファイル保存後 | 現状の誤認 | 44 (Build Log) |
| N-13 | 操作性 | App Explorer | 作成操作 | functions 配下にファイルを作成しようとする | App Explorer から作成可能 | 作成操作がない。Code OSS Explorer の New File を使用 | 常時 | 操作経路が分散 | 25, 25b |
| N-14 | 操作性 | Build / Export scaffold | Export | Export を繰り返す | scaffold は保持され重複しない | Export ごとに `.env-00N.example`、`compose-00N.yml`、`api/Dockerfile-00N`、`ui/Dockerfile-00N` が追加 (4 回の Export で各 3 個) | 2 回目以降の Export | 出力フォルダの散乱、どれを使うか不明瞭 | 45, hash-after-export2.txt |
| N-15 | 操作マニュアル不足 | docs/operation-manual | — | Application Code Integration、Function Declaration、schema / unique / array、Deploy 手順を参照 | 手順が記載 | 記載なし (App Editer.md の仕様本文を参照して操作した) | — | 制作者が仕様書を読む必要 | docs/operation-manual |
| N-16 | Application固有実装問題 (修正済み) | UI add.completed message | CrudSearch.tsx | add 実行 | 完了メッセージ表示 | 直後の再検索がメッセージを消去していた。制作中に修正・再 Build | — | — | runtime-ui-verify-run1.log |
| N-17 | Application固有実装問題 (未修正) | details / dto join | Crud.cs Projection | dto 付き検索 | join 先は必要列のみ | users の pass_hash を含む全列を返す | dto に users を含む場合 | ハッシュ露出 | R-18 evidence |
| N-18 | Application固有実装問題 (未修正) | edit / add の writable 条件 | Crud.cs | 一般ユーザで PATCH role | 拒否 | 許可される (N-02 により writable 不明、Application 側の暫定拒否リストも未実装) | 常時 | 権限昇格 | R-42 |
| N-19 | 実行環境問題 | — | Playwright | `chromium.launch()` / channel msedge | 起動 | 同梱 headless shell 不在、Edge は即終了。ローカル chromium-1228 を executable_path 指定で使用 | この PC | 検証のみ。Application / Core に影響なし | runtime ログ |

### 8.2 サンプル仕様不足・不整合 (Owner 判断事項)

独自に確定せず、暫定選択で実装または blocked とした。

| ID | 内容 | 暫定対応 |
| --- | --- | --- |
| Q-01 | enum の値の多く (user_status, employee_status, mutation_status, auth_status, items_status の値) が未定義 | 空の enum として作成、status 列は null |
| Q-02 | action enum の値 | API 名から sign_in / sign_up / insert / update / delete |
| Q-03 | group_tags の値 | 仕様のグループ名を使用 |
| Q-04 | calendar / todo: dto_registry.calendar_todo_rendering / search_surface、log の start / end / status の定義 | blocked |
| Q-05 | logs schema の論理削除 | 501 |
| Q-06 | users.name の unique、employees.user / mutations.user の relation、relation の join type | unique、relation 作成、inner / left を選択 |
| Q-07 | reg schema の実体 (App Editor Registry か、実行時 DB か) と admin による実行時 CRUD | Registry を Definition から読み取り専用で提供、CRUD は blocked |
| Q-08 | search kind (date only / text only / hybrid) の決定方法 | start_date / end_date 列と searchable 列から導出 |
| Q-09 | dashboard admin_message の保存先、通知 (サーバ通知) | blocked |
| Q-10 | Aggregate の業務 API、集計結果 (logs.aggregated) の生成タイミング | Function Binding と /api/functions のみ |
| Q-11 | 在庫操作の API パス | `/api/inventory/*` を Application 側で決定 |
| Q-12 | JSON 正本化と JSON を利用した Test の発行主体・形式 | blocked |
| Q-13 | 販売 / 使用時の「上位から」の順序 | buying_date 昇順 (null は最後)、uuid |
| Q-14 | 棚卸しの承認者 (verdicter) | role = admin |
| Q-15 | 帳簿 (stock_config.current) とユニークアイテム数の関係、仕入れ / 販売時の current 更新、「個別管理」品の定義、非整数差分 | current は棚卸し承認時のみ更新。trade item を持つ品を個別管理とみなす。非整数差分は 400 |
| Q-16 | 片付けの期間、databank、監査アーカイブ | 対象一覧のみ |
| Q-17 | 初期 admin ユーザの作成手段 | Raw Data にテスト値で投入 |
| Q-18 | items_data.column_type の型 | text |

## 9. 未検証項目 (not_executed)

- 生成 `/api/tables` の POST / PUT / DELETE の無認証動作 (GET のみ確認: N-03)。
- 複数ブラウザ・モバイル表示、性能、同時更新競合 (unique 違反時の replay 分岐は実装のみで未実行)。
- Deploy Environment linux / macos、他の Deploy Template。
- Renderer stock_available (未バインド) の扱い。
- JWT 鍵の永続化 (Jwt:Key 未設定時はプロセス毎の乱数鍵。API 再起動でトークン無効化は未確認)。
- 人間による主観 UX 評価。

## 10. 禁止事項の遵守

- Core / Code OSS / GUI Map / GUI Debug Tool / Fixture Generator / roadmap.yaml / diagnostics.gui_debug: 変更なし (本 PR は `docs/verification/step6-production-51165eb/` のみ)。
- Registry・project.sqlite・Project 内部状態の直接編集: なし (project.sqlite は読み取り専用接続でテーブル一覧のみ確認)。
- Build 生成物の直接編集: なし。`.env` は scaffold の指示 (`.env.example` をコピー) に従って作成。自動操作の選択誤りで Project の assets/functions 配下に作成された未保存の空ファイル 1 件 (Don't Save で破棄) を、自分の誤操作の後始末としてシェルで削除した (Registry / project.sqlite には関与しない)。
- Application 固有要件の Core への追加: なし。
- 未実施・未確認項目の成功扱い: なし (§6, §9)。
- 仕様にない要求の独自補完: 暫定選択はすべて §8.2 に列挙。

## 11. 証跡一覧

- [evidence/screenshots/](evidence/screenshots/): PAE GUI 00–47、デプロイ済み UI ui-01–ui-08
- [evidence/logs/](evidence/logs/): 開始条件、PAE 起動ログ、PAE ユーザ設定、Export ハッシュ、Deploy ログ、API コンテナログ、実運用検証ログと結果 JSON (run1 含む)、DB 状態
- [automation/](automation/): GUI 操作スクリプト (pae.py、lib*.py、s00–s70、author.py、author-list-all.txt)、[automation/runtime/](automation/runtime/) 実運用検証スクリプト。テスト用認証情報はリポジトリ外 (`seed-config/test-credentials.json`) から読み込む。

## 12. 再現手順

1. 51165eb の PAE を §3 の引数で起動し、空フォルダを File > Open Folder で開く。
2. §4 の順に Registry / Raw Data / Function / Binding を作成 (操作は automation/s01–s66 に対応)。
3. Working Directory の Application code は https://github.com/tk-ud/business-management-app (branch `step6-production-51165eb`) の `functions/` と同一内容を PAE エディタで作成 (automation/author.py)。
4. Build / Export Configuration で Deploy Environment windows_wsl2、Docker Compose (default)、Raw Data の Stocks verification / Trade unique item を Excluded (N-01 のため Export 直前に確認) → Export。
5. `build/output` で `.env` を作成し `docker compose -p step6r2 -f compose.yml up -d --build`。
6. `automation/runtime/api_verify.py`、`api_verify_dates.py`、`ui_verify.py` を実行 (DB 初期化は `docker compose -p step6r2 -f compose.yml down -v`)。
