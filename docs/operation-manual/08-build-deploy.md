# 8. Build / Export / Deploy

[← 索引](README.md)

Build は Authoring Data (Registry / Raw Data / Function / Asset など) を本番用 Application (PostgreSQL Web Application) のファイル群として出力し、Deploy Template に従って Docker Compose 用の Scaffold を生成します。**Editor は生成したファイルを実行しません。**

| 固定値 (実機表示) | 値 |
| --- | --- |
| Build Target | `PostgreSQL Web Application Output` (1 種類のみ。選択 UI は無く表示のみ) |
| Runtime / Storage Target | `ASP.NET Core API + Next.js UI / PostgreSQL` |
| Built-in Deploy Template | `Docker Compose (default)` (id `docker-compose-default`) |
| User Deploy Template の保存先 | Workbench のユーザーデータ `User/globalStorage/primitive-app-editor/deploy-templates/` (Project 外) |

略記: **DOC** = `docs/primitive-app-editor/`、**SRC** = `src/vs/workbench/contrib/primitiveAppEditor/`。

---

## B-01 Build / Export Configuration

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 出力対象・出力先・Deploy 設定を 1 画面で設定し、検証結果を確認して Export する。 |
| UI配置 | Activity Bar `Build` > `Build / Export Configuration` → Tab。選択中の Template は Inspector に表示。 |
| 操作前提条件 | `Project: Ready` |
| 確認状況 | 一部未確認。確認済: 各区画の表示と操作 (B-02〜B-05)。未確認: Output Path の変更 |

![Build / Export Configuration (全体)](images/build-modified-export-configuration-full.png)

![Build / Export Configuration (Template 未選択で Invalid)](images/build-modified-export-configuration.png)

| 区画 (上から) | 内容 |
| --- | --- |
| Build Target / Runtime / Storage Target | 表示のみ |
| `Include Seed Data` | チェックボックス |
| Raw Data tables / Raw Data rows | Table ごと・行ごとのチェックボックスと状態 (`Included` / `Excluded`) |
| Assets / Functions / Scripts / Config | ファイルごとのチェックボックスと状態 |
| Output Path | 出力先 (既定 `build/output`) |
| Deploy Environment | ホストの select (`linux` / `windows_wsl2` / `macos`) と Deploy Template の select (`(no Deploy Template)` / Template 一覧) |
| 選択中 Template の概要 | Description / API port / UI port / Database |
| Validation | `Valid.` と生成される Scaffold ファイル一覧と起動コマンド、または検証エラー |
| `Build / Export / Scaffold` ボタン | Export の実行 |

| 項目 | 内容 |
| --- | --- |
| 他機能との関係 | [B-02](#b-02-include--exclude) 〜 [B-05](#b-05-export)、Deploy Template ([B-06](#b-06-built-in-deploy-template-と-duplicate) 〜 [B-09](#b-09-deploy-template-の削除))。 |
| 操作上の制約 | Output Path の変更操作は未確認。 |
| 設計資料 | DOC `Editor UI.md` §13 Export / Build Configuration / `App Editer.md` §31 Build / `Deploy Configuration.md` §4 |
| 実装 | SRC `browser/primitiveAppEditorSurfaces.ts`, `common/buildExportConfiguration.ts` |

---

## B-02 Include / Exclude

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Production Application に出力する Seed Data / ファイルを選ぶ (Build Target Filter)。 |
| UI配置 | 各項目のチェックボックス |
| 確認状況 | 確認済 |

![行を Exclude](images/build-row-excluded.png)

![Include Seed Data をオフ](images/build-seed-off.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | チェックボックスを切り替える。 |
| 操作結果・状態変化 | 状態表示が `Included` ↔ `Excluded` に変わる。Excluded のツールチップは `Not exported to the Production Application. Select it to include it.` 変更のたびに Validation が再評価される。`Include Seed Data` をオフにすると Raw Data tables が `Excluded` になる (各チェックボックスは操作可能なまま)。 |
| 操作上の制約 | 参照関係を壊す除外は Validation エラーになる。例: executor の Program (`functions/linear.ts`) を除外 → `Function Executor Validate` エラー。Function Binding の Target 行を除外 → `Runtime Address Validate` エラー ([B-04](#b-04-build-validation))。 |
| 設計資料 | DOC `Editor UI.md` §13 / `App Editer.md` §31 |
| 実装 | SRC `common/buildExportConfiguration.ts`, `common/buildValidation.ts` |

---

## B-03 Deploy Environment と Deploy Template の選択

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Deploy 先ホストの種類と、Scaffold 生成に使う Deploy Template を選ぶ。 |
| UI配置 | Build / Export Configuration の `Deploy Environment` の 2 つの select |
| 確認状況 | 一部未確認。確認済: 3 ホストの選択、Template の選択と Inspector 表示、`Build: Invalid` ↔ `Not Built` と Export ボタンの有効化。未確認: Template 未選択時の Validation 文言の画面表示 (記録は invalid 状態のみ)、`supported_hosts` 外のホストを選んだときの挙動 |

![Template を選択](images/build-modified-template-selected.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. ホスト (`linux` / `windows_wsl2` / `macos`) を選ぶ。2. Template を選ぶ。 |
| 操作結果・状態変化 | 初期状態は `(no Deploy Template)` で Validation は invalid、Status Bar は `Build: Invalid` (確認済。【設計】エラー文言は `Select a Deploy Template to validate and Scaffold the deployment.`)。Template を選ぶと Inspector に Template の詳細 (Template ID / Description / Provider / Supported hosts / Compatible build targets / API port / UI port / Database / Referenced by Selection) が表示され、Validation が `Valid.` になると `Build: Not Built` に戻り Export ボタンが有効になる。 |
| 操作上の制約 | 3 ホストとも Built-in Template では `Valid.` で、同じ Scaffold ファイルが生成された。Template の `supported_hosts` に含まれないホストを選んだ場合の挙動は未確認。 |
| 設計資料 | DOC `Deploy Configuration.md` §3 Definition Schema, §4 UI / Registrar Integration |
| 実装 | SRC `common/deployProjection.ts`, `common/deployTemplateService.ts` |

---

## B-04 Build Validation

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Export 前に定義の整合性を検証し、問題があれば Export を止める。 |
| UI配置 | Build / Export Configuration の `Validation`、Status Bar `Build` |
| 確認状況 | 一部未確認。確認済: Program の除外・Target 行の除外・Template unresolved のエラー文言、`Build: Invalid` と Export ボタンの無効化。【設計】Template 未選択時の文言 (画面上の文言は記録していない) |

![Function Executor Validate エラー](images/build-invalid-diagnostics.png)

![Runtime Address Validate エラー](images/build-invalid-runtime-address.png)

| 確認したエラー | 表示 |
| --- | --- |
| Template 未選択 | 【設計】`Select a Deploy Template to validate and Scaffold the deployment.` (`common/buildExportConfiguration.ts` の文字列。実機では invalid 状態のみ確認) |
| Program の除外 | `Primitive App Editor build (Function Executor Validate): Program 'functions/linear.ts' of executor 'Linear' is not in include.functions` |
| Binding の Target 行の除外 | `Primitive App Editor build (Runtime Address Validate): function binding '<UUID>' target: row '<UUID>' of table '<UUID>' is excluded by the Build Target Filter` |
| Template の解決不能 | `Primitive App Editor deploy (deploy.template_id): Template '<id>' is unresolved (not in the Editor Template Registry)` ([B-09](#b-09-deploy-template-の削除)) |

| 項目 | 内容 |
| --- | --- |
| 操作結果・状態変化 | エラーがある間は `Build: Invalid` で `Build / Export / Scaffold` が無効。 |
| 操作上の制約 | メッセージは UUID を保持し、末尾に対象の表示名を `(<UUID の先頭>: <表示名>; …)` の形で併記する (Binding は束縛先 Function の名称、行は `Table · Row`)。Build Log の失敗も同じ。解決できない UUID には併記しない (`common/diagnosticTargets.ts`、自動テストで確認。実機では未再確認で、上の画像と表は併記前のもの)。 |
| 設計資料 | DOC `App Editer.md` §31 Build / `Deploy Configuration.md` §7 Build Validation |
| 実装 | SRC `common/buildValidation.ts` |

---

## B-05 Export

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Application Output と Deploy Scaffold を Output Path に書き出す。 |
| UI配置 | `Build / Export / Scaffold` ボタン、Bottom Panel `Build Log` |
| 操作前提条件 | Validation が `Valid.` |
| 確認状況 | 一部未確認。確認済: Export、`Build: Exported`、Build Log、再 Export の `-001`。未確認: `Build: Failed` になる条件、生成物の内容の正しさ |

![Export 後](images/build-exported.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | `Build / Export / Scaffold` をクリック。 |
| 操作結果・状態変化 | `build/output/` に 21 ファイル (seeded-project + Built-in Template) が書き出され、Status Bar が `Build: Exported` になる。Build Log に `Build / Export: writing 21 files`、`Output: build/output/001_init_postgresql.sql`、`002_seed_data.sql`、`api/…` (C# の API)、`ui/…` (Next.js の UI)、`application.definition.json`、`Scaffold: build/output/compose.yml` / `.env.example` / `api/Dockerfile` / `ui/Dockerfile` と、`The Editor does not run the generated files.` が出る。 |
| 再 Export | Scaffold ファイルは上書きされず、既存がある場合は `compose-001.yml (compose.yml)`、`.env-001.example`、`api/Dockerfile-001` のように連番付きの名前で生成される。Validation の起動コマンドも `docker compose -f compose-001.yml up -d` に変わる。 |
| 操作上の制約 | 生成物は利用者が自分で実行する ([B-10](#b-10-生成物の実行-editor-外))。Build `Failed` になる条件は未確認。 |
| 設計資料 | DOC `App Editer.md` §31 / `Deploy Configuration.md` §5 Docker Projection / Scaffold |
| 実装 | SRC `common/buildExportWriter.ts`, `common/applicationOutput.ts`, `common/postgresqlProjection.ts`, `common/webProgramProjection.ts`, `common/deployProjection.ts` |

---

## B-06 Built-in Deploy Template と Duplicate

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Built-in Template を参照し、編集可能な User Template の元として複製する。 |
| UI配置 | Activity Bar `Build` > `Deploy Templates` > `Docker Compose (default)  Built-in` → Deploy Template Editor Tab の `Duplicate`。Side Bar 行のホバー時アクション `Duplicate`。 |
| 確認状況 | 一部未確認。確認済: Built-in の表示、Editor Tab の `Duplicate` ボタンによる複製。未確認: Side Bar 行アクション `Duplicate` の実行 (表示のみ確認) |

![Built-in Template](images/deploy-template-builtin.png)

![Duplicate の id 入力](images/deploy-template-duplicate-input.png)

![Side Bar 行のアクション (Duplicate / Delete)](images/sidebar-deploy-template-actions.png)

| 項目 | 内容 |
| --- | --- |
| 表示 | `Built-in Template (read-only). Duplicate it to create an editable Template.` と全フィールド (無効化)。 |
| 操作手順 | 1. Editor Tab の `Duplicate` をクリック。2. 入力ボックス `Duplicate Deploy Template` に新しい id (既定 `docker-compose-default-copy`) を入力し Enter。 |
| 入力項目 | id: `a-z`, `0-9`, `-` (`Enter the id of the new Template (a-z, 0-9, '-').`) |
| 操作結果・状態変化 | `Docker Compose (default) (copy)  User` が Side Bar に追加され、その Editor Tab が開く。 |
| 設計資料 | DOC `Deploy Configuration.md` §3, §4 |
| 実装 | SRC `browser/primitiveAppEditorService.ts` (`duplicateDeployTemplate`), `common/deployTemplateService.ts`, `common/deployTemplateFileStore.ts` |

---

## B-07 User Deploy Template の編集

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | User Template のポート・DB・capabilities などを編集して保存する。 |
| UI配置 | Deploy Template Editor Tab (`Save` / `Duplicate` / `Delete`) |
| 確認状況 | 確認済 (label・ポート・`capabilities.setup_script` を変更して Save。編集可否の表は各フィールドの入力欄が有効か無効かを実機の DOM で確認) |

![User Template](images/deploy-template-user.png)

![Invalid](images/deploy-template-invalid.png)

![Save 後](images/deploy-template-saved.png)

![setup script を有効にした Template を選択](images/build-user-template-setup-script.png)

| フィールド | 編集可否 (User Template) |
| --- | --- |
| `id` | 不可 |
| `label` / `description` | 可 |
| `provider` (`docker_compose`) | 不可 |
| `supported_hosts` (`linux` / `windows_wsl2` / `macos`) | 可 (チェックボックス) |
| `compatible_build_targets` | 可 (チェックボックス) |
| `services.api.dockerfile` / `services.ui.dockerfile` (`generated`) | 不可 |
| `services.api.internal_port` / `host_port`、`services.ui.internal_port` / `host_port` | 可 |
| `services.database.image` / `data_volume` / `password_env` | 可 |
| `capabilities.compose` | 不可 (true) |
| `capabilities.prerequisites_check` / `installer_assistance` / `setup_script` | 可 (チェックボックス) |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. フィールドを変更。2. Validation が `Valid.` であることを確認。3. `Save`。 |
| 操作結果・状態変化 | Side Bar の表示名が更新される (例 `Docker Compose (setup)`)。`capabilities.setup_script` を有効にして保存した Template を Build で選ぶと、Scaffold 一覧に `setup.bat` / `setup.sh` が加わる。 |
| 操作上の制約 | api と ui の host_port が同じだと `Primitive App Editor deploy (deploy_template.services): api and ui must use different host_port values` で Save 不可。 |
| 設計資料 | DOC `Deploy Configuration.md` §3, §4, §6 Setup Script / Docker Prerequisites |
| 実装 | SRC `browser/primitiveAppEditorService.ts` (`saveDeployTemplate`), `common/deployTemplateService.ts` |

---

## B-08 New Deploy Template

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 白紙から User Template を作る。 |
| UI配置 | Side Bar `Build` > `New Deploy Template` |
| 確認状況 | 一部未確認。確認済: `New Deploy Template` で下書きが開くこと、既定値、id が空のときの検証エラー。未確認: id 等を入力して Save し、User Template として登録されるまでの操作 |

![New Deploy Template](images/deploy-template-new.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 (確認済の範囲) | Side Bar の `New Deploy Template` をクリックすると下書きの Editor Tab が開く。以降の入力と保存は未確認のため手順として記載しない (保存済み User Template の編集・Save は [B-07](#b-07-user-deploy-template-の編集))。 |
| 操作結果・状態変化 | 既定値 (supported_hosts は linux のみ、ポート 8080 / 3000、`postgres:16.4` など) の下書きが開く。id が空の間は `Primitive App Editor deploy (deploy_template.id): '' does not match ^[a-z][a-z0-9-]{0,62}$`。 |
| 設計資料 | DOC `Deploy Configuration.md` §4 |
| 実装 | SRC `common/deployTemplateService.ts` |

---

## B-09 Deploy Template の削除

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | User Template / Invalid Template を削除する。 |
| UI配置 | Editor Tab の `Delete`、Side Bar 行のホバー時アクション `Delete` |
| 確認状況 | 一部未確認。確認済: Side Bar 行アクション `Delete` による User Template の削除 (参照ありの確認ダイアログ)、削除後の `Template unresolved`、Invalid Template の表示、Built-in Template の Editor に `Delete` が無いこと。未確認: Editor Tab の `Delete` ボタンの実行、Invalid Template の削除の実行、参照されていない Template を削除するときのダイアログ |

![削除確認 (参照あり)](images/deploy-template-delete-confirm.png)

![Template unresolved](images/build-template-unresolved.png)

![Invalid Template](images/deploy-template-invalid-profile.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | Side Bar の Template 行にマウスを乗せ、行アクション `Delete` → 確認ダイアログで `Delete`。 |
| 操作結果・状態変化 | Build で選択中の Template を削除する場合、ダイアログに `The Build / Export Selection references this Template. It is not rewritten; it becomes 'Template unresolved' and cannot be scaffolded until another Template is selected. Already scaffolded files are not affected.` と表示される。削除後、Build の Validation は `Template '<id>' is unresolved` になり、別の Template を選ぶまで Export できない。 |
| Invalid Template | 読み込めない User Template (例: host_port 重複) は Side Bar に `Invalid` と表示され、Editor Tab は理由と `Delete` のみを表示する。 |
| 操作上の制約 | Built-in Template は削除できない。既に出力済みのファイルは削除されない。 |
| 設計資料 | DOC `Deploy Configuration.md` §4 |
| 実装 | SRC `browser/primitiveAppEditorService.ts` (`deleteDeployTemplate`) |

---

## B-10 生成物の実行 (Editor 外)

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 生成した Application を Docker で起動する。**Editor の機能ではなく利用者が行う作業。** Editor は生成物を実行しない。 |
| 操作前提条件 | Linux ホスト、Docker Engine + Docker Compose plugin (`docker compose`)、image build 時の NuGet / npm registry と container image (`mcr.microsoft.com/dotnet/sdk:8.0`、`mcr.microsoft.com/dotnet/aspnet:8.0`、`node:20.15-alpine`、Template の database image 既定 `postgres:16.4`) への network 接続。DOC `Deploy Configuration.md` §6 Setup Script / Docker Prerequisites。 |
| 確認状況 | 一部未確認。【契約テスト】下記手順 1〜8 は Deploy E2E (`tools/primitive-app-editor/e2e/run.ts`) が Built-in Template `Docker Compose (default)` の Scaffold に対して実行している手順で、CI run [48366425052](https://github.com/tk-ud/PrimitiveAppEditer/actions/runs/48366425052) (job 148526514945、head `7d342ad4`、2026-12-09、Ubuntu、`E2E OK: 32 checks passed`) で成功。Deploy E2E は Editor の GUI を経由せず、同じ Build / Scaffold の処理で Output を作る。未確認: Editor の GUI で Export した Output での実行、`windows_wsl2` / `macos` ホスト、setup script (`setup.sh` / `setup.bat`) の実行、宣言した依存 ([C-04](12-application-code.md#c-04-application-dependency-declaration)) を含む image build。 |

| # | 手順 (Output Path で実行) | 確認すること |
| --- | --- | --- |
| 1 | [B-05](#b-05-export) で Export する。Validation 欄の `To start (run it yourself; the Editor does not execute it):` に表示された compose ファイル名を控える (初回 `compose.yml`。既存がある再 Export では `compose-001.yml` など)。 | Output に `001_init_postgresql.sql`、(Seed を含めた場合) `002_seed_data.sql`、`application.definition.json`、`api/`、`ui/`、`compose.yml`、`.env.example`、`api/Dockerfile`、`ui/Dockerfile` がある。 |
| 2 | `cd <Project>/build/output` (Output Path を変えた場合はそのフォルダ) | 以降のコマンドはこのフォルダで実行する。 |
| 3 | `cp .env.example .env` → `.env` の `DB_PASSWORD=<set-a-database-password>` を実際のパスワードに書き換える (変数名は Template の `services.database.password_env`)。 | `.env` はリポジトリに commit しない。未設定だと compose が `set DB_PASSWORD in .env` で停止する。生成ファイルにパスワードは埋め込まれない。 |
| 4 | `docker compose -f compose.yml config -q` | 終了コード 0 (YAML と変数の解決が成功)。 |
| 5 | `docker compose -f compose.yml build` | `api` (ASP.NET Core) と `ui` (Next.js) の image build が成功する。 |
| 6 | `docker compose -f compose.yml up -d` | `database` / `api` / `ui` の 3 service が起動する (`docker compose -f compose.yml ps`)。database の healthcheck 成功後に api が起動する。 |
| 7 | API: `http://localhost:8080/api/definition` (Application Definition)、`http://localhost:8080/api/tables/items/<table name>` (行の一覧)。UI: `http://localhost:3000/` | Definition が返り、Seed の行が返る (PostgreSQL の DDL と Seed が適用済み)。UI が API の値を表示する。ポートは Template の `host_port`。 |
| 8 | `docker compose -f compose.yml stop` → `docker compose -f compose.yml start` | 停止・再起動後もデータが残る (Template の `data_volume` の named volume に保存)。 |

| 項目 | 内容 |
| --- | --- |
| API の操作 | 【契約テスト】`GET /api/tables/items/<table>`、`GET /api/tables/items/<table>/<uuid>`、`POST` (201 と `uuid`)、`PUT /api/tables/items/<table>/<uuid>`、`DELETE .../<uuid>`。入力の誤りは 400 `application/problem+json` (`errors.<列>`)、unique 違反は 409 ([C-03](12-application-code.md#c-03-unique--array-列))。生成 endpoint は既定では認証なし ([C-05](12-application-code.md#c-05-生成-endpoint-の保護-認証認可--cors))。 |
| 停止と削除 | `docker compose -f compose.yml down` は container を削除し volume (データ) は残す。`down -v` は volume も削除し **データが失われる** (Deploy E2E は後片付けに `down -v` を使う)。 |
| 操作上の制約 | 【設計】DDL / Seed の SQL は PostgreSQL 公式 image の初期化 (`/docker-entrypoint-initdb.d`) で、volume が空のときだけ適用される。Registry を変更して再 Export しても既存 volume には再適用されない (E2E では未検証)。再 Export で作られた `compose-001.yml` 等を使う場合は手順 4〜8 の `-f` をそのファイル名にする (Scaffold は既存ファイルを上書きしない。[B-05](#b-05-export))。 |
| setup script | Template の `capabilities.setup_script` が有効なら `setup.sh` (`sh ./setup.sh`) / `setup.bat` が生成される。前提条件の確認と `docker compose up -d` を行い、導入・権限昇格は利用者の明示的な同意なしに行わない (終了コード 0 起動 / 2 前提条件不足 / 3 同意なし / 4 起動失敗 / 5 `.env` なし / 6 非対応ホスト)。【設計】実行は未確認。 |
| 設計資料 | DOC `Deploy Configuration.md` §5 Docker Projection / Scaffold, §6 Setup Script / Docker Prerequisites, §7 Build Validation / E2E |
| 実装 | SRC `common/deployProjection.ts`、Deploy E2E `tools/primitive-app-editor/e2e/run.ts` (CI `.github/workflows/deploy-e2e.yml`) |
