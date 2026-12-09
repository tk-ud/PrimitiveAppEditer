# 9. 内部機能 (GUI を持たない機能)

[← 索引](README.md)

本章は利用者が直接操作しない内部機能の責務と、GUI 操作との関係を記述します。内容は設計資料と実装コードの読解によるもので、実機では GUI 操作の結果として間接的に動作を確認したものに限られます (各節の「確認状況」)。**仕様の正本は設計資料です。**

略記: **DOC** = `docs/primitive-app-editor/`、**SRC** = `src/vs/workbench/contrib/primitiveAppEditor/`。

---

## N-01 Project Open Steps

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | フォルダを開いたとき、Working Directory の検査・初期化、`project.sqlite` の Open、Editor DDL の適用、Function Scan、Asset Scan を順に行い、`Editor Ready` (Status Bar `Project: Ready`) にする。失敗時は `Project: Failed`。 |
| 使い方 | フォルダを開くだけで自動実行される ([W-02](01-workbench-project.md#w-02-project-の新規作成-空フォルダを開く) / [W-03](01-workbench-project.md#w-03-project-の-open--切替))。 |
| 関係 | Editor DDL は Registry 管理表と Runtime Save Data 用の `registry.current` / `logs.savedata` を作る。 |
| 確認状況 | 間接的に確認 (空フォルダの初期化、壊れた `project.sqlite` での Failed)。`Project: Incomplete` になる状況は未確認。 |
| 設計資料 | DOC `App Editer.md` §3 (Open), §4, §5 Editor DDL |
| 実装 | SRC `common/projectOpenSession.ts`, `common/projectDirectory.ts`, `common/editorDdl.ts`, `common/editorDdlResources.ts` |

## N-02 SQLite / Project SQLite Bridge

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Workbench (renderer, sandbox) から Node 側の SQLite adapter へ `project.sqlite` の操作を中継する。Bridge 自体は Authority / Schema / SQL を持たない。Node 側 adapter が無い Workbench では Open が `failed` で終わる。 |
| 使い方 | 利用者は意識しない。全ての保存操作 (Registry / Raw Data / Binding / Dependency) がこれを経由する。 |
| 確認状況 | 間接的に確認 (保存操作全般) |
| 設計資料 | DOC `App Editer.md` §4 SQLite, §39 Working Directory Integration |
| 実装 | SRC `common/projectSqlite.ts`, `common/projectSqliteBridge.ts`, `common/projectSqliteService.ts`, `electron-browser/projectSqliteBridge.contribution.ts`, `node/projectSqliteBridgeChannel.ts`, `node/projectSqliteDatabase.ts` |

## N-03 Registry Service / Physical Table Expansion

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Registry 定義の変更 (作成・変更・削除・並べ替え) を検証し、table_registry 等の管理表と Physical Table (DDL) を一貫して更新する。Column の kind 変更時は Raw Data を移行し、移行できなければ拒否する。参照されている定義・入力の削除を拒否する。 |
| 使い方 | Registry / Inspector の操作から呼ばれる ([02](02-registry.md))。拒否理由は Diagnostics に出る。 |
| 確認状況 | 間接的に確認 (Table / Column / Enum / Relation / Renderer 操作、Renderer input 削除の拒否) |
| 設計資料 | DOC `App Editer.md` §6 Registry Service, §7 UUID Identity, §8–§11 |
| 実装 | SRC `common/registryService.ts`, `common/registryPhysicalExpansion.ts`, `common/tableRegistry.ts`, `common/enumRegistry.ts`, `common/relationRegistry.ts`, `common/registryIdentity.ts` |

## N-04 Resolver

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Request を Registry / Binding 定義で解決し既存 Service / Storage へ dispatch する共通配線層。基本 Operation は `create` / `alter` / `truncate` / `drop` / `insert` / `delete` / `update` / `upsert` / `select` の 9 種。Application 固有の意味論を持たない。 |
| 使い方 | GUI からは Inspector / Data Grid の保存操作を通じて使われる。利用者が直接呼ぶ UI は無い。 |
| 確認状況 | 内部機能 (直接の確認なし) |
| 設計資料 | DOC `Resolver.md` 全体 |
| 実装 | SRC `common/resolver.ts` |

## N-05 Dynamic Resolve

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Selection → UUID Resolve → Registry / Binding Resolve → Kind / Surface Resolve → Component / Action Resolve。選択された 1 件から Inspector に出す Property・Control・Action を構造化定義から導出する。 |
| 使い方 | 選択操作のたびに自動で働く ([I-01](03-inspector.md#i-01-inspector-の表示))。 |
| 確認状況 | 間接的に確認 (Inspector の表示全般) |
| 設計資料 | DOC `App Editer.md` (Dynamic Resolve 節) / `Resolver.md` §14, §16, §17 / `Editor UI.md` §4 |
| 実装 | SRC `common/dynamicResolve.ts`, `common/inspector.ts`, `common/inspectorProperty.ts` |

## N-06 Function Scan / Function Primitive

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | **Function Scan**: `functions/` の Program を発見し、function_registry の executor が Code の Primitive に解決できるか検証する。解決できない executor は Load / Build を拒否する。**Function Primitive Catalog**: Catalog には Math / State / Input / Spatial / Event / Story / Data / Persistence の名前が並ぶが、Code に定義・実装されている executor は `Linear` と Persistence 用の `Save` / `Load` の 3 つのみ (それ以外は未実装で、function_registry の検証で拒否される)。**Dispatcher**: 関数名 → executor の選択と引数の受け渡しのみを行い、実行順序や状態は持たない。 |
| 使い方 | Project Open 時に自動実行。Program は App Explorer で編集する ([W-07](01-workbench-project.md#w-07-app-explorer-と-code-editor))。 |
| 確認状況 | 内部機能。Linear の評価は Debug Viewer で間接的に確認。 |
| 仕様との差異 | なし。以前は Function Scan が検証のみで function_registry に登録しなかったが ([11 §1 #4](11-findings.md#1-不具合仕様不整合))、Bundle `function.declaration-scan-registration` で Function Definition Declaration (`functions/**/*.function.json`) を登録するようになった ([C-02](12-application-code.md#c-02-function-definition-declaration))。 |
| 設計資料 | DOC `App Editer.md` §13–§18, §30 Function / Program Scan |
| 実装 | SRC `common/functionProgramScan.ts`, `common/functionPrimitive.ts`, `common/functionRegistry.ts`, `common/functionDispatcher.ts` |

## N-07 Asset Scan

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | `assets/` を走査して Asset (uuid / name / label / kind / source / metadata) を解決し Asset Registry に登録する。kind は `image` / `sprite` / `audio` / `font` / `shader` / `other`。 |
| 使い方 | Project Open 時に自動実行。結果は Assets View ([A-03](06-renderer-asset.md#a-03-assets-view-と-asset-editor))。 |
| 確認状況 | 間接的に確認 (`assets/image/goblin.png` が image として登録) |
| 設計資料 | DOC `App Editer.md` §29 Asset |
| 実装 | SRC `common/assetRegistry.ts` |

## N-08 Function Runtime / Runtime Loop

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | **Load**: Function Registry + Binding + Dependency を検証し、executor 解決・Runtime Address 解決を経て Execution Plan を作る。**Loop**: Input Capture → Current State → Execution Plan → Function Execute → Target Merge → Next State。1 フレームは Current State のみを読み、出力は Target Buffer に集めて Merge Policy (`overwrite` / `overlay`) で合成し、フレーム全体が成功したときだけ Next State にする。Loop は SQLite を読み書きしない。 |
| 使い方 | Debug Viewer の Preview Step ([V-02](07-debug-viewer-runtime.md#v-02-preview-step))。 |
| 確認状況 | 間接的に確認 |
| 設計資料 | DOC `App Editer.md` §21 Target Merge, §22 Function Runtime, §23 Runtime Addressing, §24 Runtime State |
| 実装 | SRC `common/runtimeExecutionPlan.ts`, `common/runtimeLoop.ts`, `common/targetMerge.ts`, `common/runtimeState.ts` |

## N-09 Runtime Persistence (Save / Load)

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Application の Save / Load Binding が発行した Persistence Request を Runtime Host が順に実行する。1 回の Save = `logs.savedata` への Save Event 1 件 + `registry.current` の `key` への UPSERT 1 件 (1 トランザクション、失敗時 ROLLBACK)。Load は `registry.current.data` を読む (無ければ `not_found`)。自動保存・毎フレーム保存は無い。結果は次フレームの Input Capture に渡る。 |
| 使い方 | Save / Load executor の Function Binding を作り、Preview で実行する設計。 |
| 確認状況 | **未確認** (使用した fixture に Save / Load の function_registry が無く、GUI から登録できないため) |
| 設計資料 | DOC `App Editer.md` §22 (Persistence Request / Result Reflection), §32 Persistence Boundary |
| 実装 | SRC `common/runtimePersistenceHost.ts`, `common/persistenceBoundary.ts` |

## N-10 Build Projection

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Authoring Data を Build Target に射影する。**PostgreSQL Projection**: `001_init_postgresql.sql` (DDL)、`002_seed_data.sql` (Seed Data)。**Web Program Projection**: ASP.NET Core API (`api/*.cs`, `*.csproj`, `appsettings.json`) と Next.js UI (`ui/…`)、`application.definition.json`。**Deploy Projection**: Template から `compose.yml` / `.env.example` / Dockerfile / (setup_script 有効時) `setup.sh` / `setup.bat`。Scaffold は既存ファイルを上書きしない。 |
| 使い方 | Build / Export ([B-05](08-build-deploy.md#b-05-export))。 |
| 確認状況 | ファイル生成までは確認。生成物の内容の正しさと実行は未確認。 |
| 設計資料 | DOC `App Editer.md` §31 Build / `Deploy Configuration.md` §5, §6 |
| 実装 | SRC `common/applicationOutput.ts`, `common/postgresqlProjection.ts`, `common/webProgramProjection.ts`, `common/deployProjection.ts`, `common/buildExportWriter.ts`, `common/buildValidation.ts` |

## N-11 AI Development

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Workbench は VS Code 系なので、AI coding extension を含む Extension が App Editor と同じ Working Directory で動く。AI 専用の Authoring Protocol や操作チャネル・コマンド・API は **無い**。AI は Repository / Code / Definition を操作し、App Editor は人間の Authoring / Inspection / Debug 面になる。流れは `AI → Repository / Working Directory → Debug Viewer → Human Review`。 |
| 使い方 | AI が Working Directory のファイル (Program / Asset / Script / Config) を編集し、人間が Debug Viewer で確認する。`project.sqlite` の Registry / Raw Data は Editor の GUI で編集する。 |
| 確認状況 | **未確認** (実際の AI 拡張機能を使った作業は行っていない。Workbench 右側に Code OSS 標準の Chat が表示されることのみ確認) |
| 設計資料 | DOC `App Editer.md` §39 (AI Development) |
| 実装 | SRC `common/aiDevelopment.ts` (構成と流れを記述するだけで状態・I/O を持たない) |

---

## N-12 開発ツール

PAE 本体ではなく、PAE の開発・検証に使うツールです。本調査では gui-fixtures のみ実行しました。

### gui-fixtures (Verification Fixture Generator)

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | GUI 検証用の Working Directory と user-data-dir profile を、既存 Service だけを使って決定的に生成する (UUID・時刻固定)。 |
| 使い方 | `node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts <fixture> <new-empty-dir> [--profile <user-data-dir>] [--profile-kind clean\|invalid-template]` |
| Fixture | `empty-project` / `project-open` / `registry-duplicate-name` / `seeded-project` / `seeded-project-pending-dependency` / `seeded-project-b` (詳細は `tools/primitive-app-editor/gui-fixtures/README.md`) |
| 確認状況 | 確認済 (本マニュアルのスクリーンショットは `seeded-project`、`seeded-project-pending-dependency`、`registry-duplicate-name` + `invalid-template` profile、空フォルダから取得) |
| 設計資料 | DOC `GUI Debug Tool.md` §17 Verification Fixture |

### GUI Debug Tool

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 起動中の PAE に CDP で接続し、GUI Map (検証仕様) の Checkpoint を Run / Step / Pause / Stop / Retry / Regression Run する Python (PySide6) ツール。結果は `roadmap.yaml` の `diagnostics.gui_debug.records` にのみ書く。 |
| 使い方 | PAE を `--remote-debugging-port=9222 --locale=en` で起動し、`tools/primitive-app-editor/gui-debugger` で `python -m gui_debugger --port 9222 [--fixtures <root>]`。詳細は同ディレクトリの README。 |
| 確認状況 | **未確認** (実行していない) |
| 設計資料 | DOC `GUI Debug Tool.md` |

### roadmap MCP (roadmap Agent Tool)

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | `roadmap.yaml` の次 Bundle の取得 (`roadmap.next`) と完了報告 (`roadmap.complete`) を提供する stdio MCP サーバ。 |
| 使い方 | リポジトリの `.mcp.json` に `primitive-app-editor-roadmap` として登録済み。`npm --prefix tools/primitive-app-editor/roadmap-mcp run --silent start-stdio`。 |
| 確認状況 | **未確認** (実行していない) |
| 設計資料 | DOC `Agent tool.md` |

### Deploy E2E harness

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | fixture から Build → Scaffold を生成し、実際の Docker Engine + Compose で build / up / API・UI・永続化を検証する。CI (`.github/workflows/deploy-e2e.yml`) で実行される。 |
| 使い方 | `node --experimental-strip-types tools/primitive-app-editor/e2e/run.ts` (Linux + Docker) |
| 確認状況 | **未確認** (実行していない) |
| 設計資料 | DOC `Deploy Configuration.md` §7.2 |
