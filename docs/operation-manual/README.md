# Primitive App Editor 機能・操作マニュアル

Primitive App Editor (以下 PAE) の実装済み機能と操作方法を、実機スクリーンショット付きで整理した利用者向けマニュアルです。
人間の利用者と、利用者の制作要求から具体的な Editor 操作を案内する AI の双方が参照できるよう、各機能を同じ項目立てで記述しています。

[← リポジトリ README](../../README.md)

## 位置づけ (必ず読むこと)

| 項目 | 内容 |
| --- | --- |
| 仕様の正本 (SSOT) | [`docs/primitive-app-editor/`](../primitive-app-editor/) の設計資料 (`App Editer.md` / `Editor UI.md` / `Function Graph.md` / `Resolver.md` / `Deploy Configuration.md` / `GUI Debug Tool.md` / `Agent tool.md` / `roadmap.yaml`)。 |
| 本マニュアルの権威 | **仕様の権威を持たない。** 実装済み機能の「使い方」を記述するだけで、新しい仕様を定めない。本書と設計資料が食い違う場合は設計資料が正しい (食い違いは [11. 不具合・仕様不整合・未確認一覧](11-findings.md) に報告済み)。 |
| GUI Map との関係 | `tools/primitive-app-editor/gui-debugger/maps/` の GUI Map は検証仕様であり、本書はその転記ではない。本書の手順は実機を操作して確認したもの。 |
| 調査対象 | `main` の commit `4d439818d378bd978b4a7d2c70e53a4803429b61` (Merge pull request #218) をビルドした Code - OSS Dev。 |
| スクリーンショット | 全て上記 commit の実機 (Windows 10, `--locale=en`, 既定設定 + simple Open Folder dialog) から取得。 |
| 確認範囲の表記 | **確認済**: 実機で操作し結果を確認した。**未確認**: 実機で操作・確認していない。未確認の操作は確定手順として書かない。**【設計】**: 実機ではなく設計資料・実装コード・画面上の説明文から記述した内容 (動作は実機未確認)。**【契約テスト】**: 実機 GUI ではなく、実装の自動テスト (単体テスト・生成コード契約テスト・Deploy E2E) の結果から記述した内容 (テストが確認した範囲の動作は確定。GUI の操作は実機未確認)。**内部機能**: GUI を持たない機能で、設計資料と実装コードから責務を記述した。 |
| 追補 (Application コード制作) | [12. Application コード制作](12-application-code.md) と [B-10](08-build-deploy.md#b-10-生成物の実行-editor-外) の手順は `main` の commit `49f30516` 時点の設計資料・実装・自動テスト (Step 6 再検証 N-15 の対応) から記述した。実機スクリーンショットは無い。 |
| 追補 (Registry JSON Import) | [R-10](02-registry.md#r-10-registry-json-import) は `main` の commit `26cd2cd5` 時点の設計資料・実装・自動テスト (再検証 b3aee53 Step 6 事前確認 P-3 の対応) から記述した。実機スクリーンショットは無い。 |
| Human Quality Test | 本書の作成は Human Quality Test の完了を意味しない。 |

## 文書構成

| # | 文書 | 対象 |
| --- | --- | --- |
| 0 | [README.md](README.md) (本書) | 位置づけ、文書構成、機能一覧と索引、AI 向け利用ガイド |
| 1 | [01-workbench-project.md](01-workbench-project.md) | Workbench 画面構成、Project の作成・Open・切替・失敗、Status Bar、Bottom Panel、App Explorer / Code Editor |
| 2 | [02-registry.md](02-registry.md) | Registry (Table / Column / Relation / Enum / Function / Renderer) の作成・構造編集・削除、Registry Editor、Registry JSON Import |
| 3 | [03-inspector.md](03-inspector.md) | Registry Driven Inspector (Select → Inspect → Edit → Save)、Help、Validation |
| 4 | [04-data.md](04-data.md) | Data (Physical Table 表示、Raw Data の Data Grid、行の追加・編集・削除) |
| 5 | [05-function-binding-graph.md](05-function-binding-graph.md) | Binding Section、Function Binding Component、Functions View、Input Discovery、Function Graph |
| 6 | [06-renderer-asset.md](06-renderer-asset.md) | Renderer Editor、Renderer Binding、Assets / Asset Editor |
| 7 | [07-debug-viewer-runtime.md](07-debug-viewer-runtime.md) | Debug Viewer (Runtime Preview / Canvas / Camera / Entity 選択)、Runtime 出力 |
| 8 | [08-build-deploy.md](08-build-deploy.md) | Build / Export Configuration、Build Validation、Export、Deploy Template Registrar |
| 9 | [09-internal-features.md](09-internal-features.md) | GUI を持たない内部機能 (Project Open Steps、Resolver、Dynamic Resolve、Scan、SQLite Bridge、Runtime Loop、Persistence、AI Development、開発ツール) |
| 10 | [10-workflow.md](10-workflow.md) | 機能横断フロー: Project 作成 → Application / Game Authoring → Runtime Preview → Build → Deploy |
| 11 | [11-findings.md](11-findings.md) | 発見した不具合・仕様不整合と対応状況、未確認項目、スクリーンショット網羅状況 |
| 12 | [12-application-code.md](12-application-code.md) | Application コード制作: Application Code Integration、Function Definition Declaration、unique / array 列、Application Dependency Declaration、生成 endpoint の保護 (認証・認可 / CORS) |
| - | [images/](images/) | 実機スクリーンショット (PNG) |

## 各機能の記述項目

機能ごとに次の項目を記述します (該当しない項目は「なし」と明記)。

`機能名` / `目的・責務` / `UI配置` / `スクリーンショット` / `操作前提条件` / `操作手順` / `入力項目・設定値・選択肢` / `操作結果・状態変化` / `他機能との関係・依存` / `操作上の制約` / `対応する設計資料・実装箇所` / `確認状況`

設計資料は `docs/primitive-app-editor/<ファイル>` の `§番号` で、実装箇所は `src/vs/workbench/contrib/primitiveAppEditor/` からの相対パスで示します。

## 機能一覧と索引

確認状況: ✅ 本文の操作手順・表示・結果をすべて実機で確認 / ⚠️ 一部未確認 (未確認部分と【設計】の記述は本文の「確認状況」欄に明記) / 🧪 自動テスト (【契約テスト】) で確認、実機 GUI は未確認 / ❌ 未確認 / 🔧 内部機能 (GUI なし)

### Workbench / Project

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| W-01 | Workbench 画面構成 (Activity Bar / Side Bar / Editor Area / Inspector / Bottom Panel / Status Bar) | ⚠️ | [01 §1](01-workbench-project.md#w-01-workbench-画面構成) |
| W-02 | Project の新規作成 (空フォルダの Open) | ⚠️ | [01 §2](01-workbench-project.md#w-02-project-の新規作成-空フォルダを開く) |
| W-03 | Project の Open / 切替 (File: Open Folder...) | ⚠️ | [01 §3](01-workbench-project.md#w-03-project-の-open--切替) |
| W-04 | Project Open 失敗の表示 (Project: Failed) | ✅ | [01 §4](01-workbench-project.md#w-04-project-open-失敗の表示) |
| W-05 | Status Bar (Project / Runtime / Build) | ⚠️ | [01 §5](01-workbench-project.md#w-05-status-bar) |
| W-06 | Bottom Panel「App Editor」(Console / Build Log / Runtime State / Event Log / Function Output / Diagnostics) | ✅ | [01 §6](01-workbench-project.md#w-06-bottom-panel-app-editor) |
| W-07 | App Explorer と Code Editor | ⚠️ | [01 §7](01-workbench-project.md#w-07-app-explorer-と-code-editor) |
| W-08 | Side Bar 各 View の表示内容 | ✅ | [01 §8](01-workbench-project.md#w-08-side-bar-各-view) |

### Registry

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| R-01 | Registry View と定義の選択 | ⚠️ | [02 §1](02-registry.md#r-01-registry-view-と定義の選択) |
| R-02 | Table の新規作成 | ⚠️ | [02 §2](02-registry.md#r-02-table-の新規作成) |
| R-03 | Column の追加・並べ替え・削除 (Registry Editor) | ✅ | [02 §3](02-registry.md#r-03-column-の追加並べ替え削除) |
| R-04 | Enum の新規作成と値の追加 | ⚠️ | [02 §4](02-registry.md#r-04-enum-の新規作成と値の追加) |
| R-05 | Relation の新規作成と Join の追加 | ⚠️ | [02 §5](02-registry.md#r-05-relation-の新規作成と-join-の追加) |
| R-06 | Renderer の新規作成 | ✅ | [02 §6](02-registry.md#r-06-renderer-の新規作成) |
| R-07 | Registry 定義の削除 | ⚠️ | [02 §7](02-registry.md#r-07-registry-定義の削除) |
| R-08 | 同名定義の識別 (UUID Identity) | ⚠️ | [02 §8](02-registry.md#r-08-同名定義の識別) |
| R-09 | Function 定義 (function_registry) の扱い | ⚠️ | [02 §9](02-registry.md#r-09-function-定義-function_registry) |
| R-10 | Registry JSON Import (Explorer Context Menu `Import into Registry` / Command Palette `Primitive App Editor: Import Registry JSON`) | 🧪 | [02 §10](02-registry.md#r-10-registry-json-import) |

### Inspector

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| I-01 | Inspector の表示 (Select → Inspect) | ⚠️ | [03 §1](03-inspector.md#i-01-inspector-の表示) |
| I-02 | Property の編集と Save | ⚠️ | [03 §2](03-inspector.md#i-02-property-の編集と-save) |
| I-03 | 入力検証 (Invalid) | ⚠️ | [03 §3](03-inspector.md#i-03-入力検証) |
| I-04 | Help / Tooltip | ✅ | [03 §4](03-inspector.md#i-04-help--tooltip) |
| I-05 | Kind 別の入力 Control | ✅ | [03 §5](03-inspector.md#i-05-kind-別の入力-control) |

### Data

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| D-01 | Physical Table の表示 | ✅ | [04 §1](04-data.md#d-01-physical-table-の表示) |
| D-02 | Raw Data の Data Grid | ⚠️ | [04 §2](04-data.md#d-02-raw-data-の-data-grid) |
| D-03 | 行の値編集 | ✅ | [04 §3](04-data.md#d-03-行の値編集) |
| D-04 | 行の追加 (Add Row → Save Row) | ✅ | [04 §4](04-data.md#d-04-行の追加) |
| D-05 | 行の削除 | ✅ | [04 §5](04-data.md#d-05-行の削除) |

### Function / Binding / Graph

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| F-01 | Binding Section (Binding の一覧・追加・削除) | ⚠️ | [05 §1](05-function-binding-graph.md#f-01-binding-section) |
| F-02 | Function Binding の作成 | ✅ | [05 §2](05-function-binding-graph.md#f-02-function-binding-の作成) |
| F-03 | Function Binding Component の編集 | ✅ | [05 §3](05-function-binding-graph.md#f-03-function-binding-component-の編集) |
| F-04 | Functions View と Input Discovery | ✅ | [05 §4](05-function-binding-graph.md#f-04-functions-view-と-input-discovery) |
| F-05 | Function Graph (Dependency の表示・Connect・Delete) | ⚠️ | [05 §5](05-function-binding-graph.md#f-05-function-graph) |

### Renderer / Asset

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| A-01 | Renderer Editor (inputs の追加・並べ替え・削除) | ⚠️ | [06 §1](06-renderer-asset.md#a-01-renderer-editor) |
| A-02 | Renderer Binding の作成・選択 | ⚠️ | [06 §2](06-renderer-asset.md#a-02-renderer-binding) |
| A-03 | Assets View と Asset Editor | ⚠️ | [06 §3](06-renderer-asset.md#a-03-assets-view-と-asset-editor) |

### Debug Viewer / Runtime

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| V-01 | Debug Viewer を開く (Runtime Load) | ✅ | [07 §1](07-debug-viewer-runtime.md#v-01-debug-viewer-を開く) |
| V-02 | Preview Step (フレーム実行) | ⚠️ | [07 §2](07-debug-viewer-runtime.md#v-02-preview-step) |
| V-03 | Canvas / Camera 操作 | ⚠️ | [07 §3](07-debug-viewer-runtime.md#v-03-canvas--camera) |
| V-04 | Entity 選択と Runtime Memory の直接操作 | ✅ | [07 §4](07-debug-viewer-runtime.md#v-04-entity-選択と直接操作) |
| V-05 | Runtime Load 拒否時の表示 | ⚠️ | [07 §5](07-debug-viewer-runtime.md#v-05-runtime-load-拒否) |
| V-06 | Runtime 出力 (Runtime State / Event Log / Function Output) | ⚠️ | [07 §6](07-debug-viewer-runtime.md#v-06-runtime-出力) |

### Build / Deploy

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| B-01 | Build / Export Configuration | ⚠️ | [08 §1](08-build-deploy.md#b-01-build--export-configuration) |
| B-02 | Include / Exclude の切替 (Seed / Raw Data / Rows / Assets / Functions / Scripts / Config) | ✅ | [08 §2](08-build-deploy.md#b-02-include--exclude) |
| B-03 | Deploy Environment と Deploy Template の選択 | ⚠️ | [08 §3](08-build-deploy.md#b-03-deploy-environment-と-deploy-template-の選択) |
| B-04 | Build Validation | ⚠️ | [08 §4](08-build-deploy.md#b-04-build-validation) |
| B-05 | Export (Application Output + Deploy Scaffold) | ⚠️ | [08 §5](08-build-deploy.md#b-05-export) |
| B-06 | Deploy Template: Built-in の参照と Duplicate | ⚠️ | [08 §6](08-build-deploy.md#b-06-built-in-deploy-template-と-duplicate) |
| B-07 | Deploy Template: User Template の編集・Save | ✅ | [08 §7](08-build-deploy.md#b-07-user-deploy-template-の編集) |
| B-08 | Deploy Template: New Deploy Template | ⚠️ | [08 §8](08-build-deploy.md#b-08-new-deploy-template) |
| B-09 | Deploy Template: Delete と Template unresolved | ⚠️ | [08 §9](08-build-deploy.md#b-09-deploy-template-の削除) |
| B-10 | 生成物の実行 (docker compose / setup script) | 🧪 | [08 §10](08-build-deploy.md#b-10-生成物の実行-editor-外) |

### Application コード制作

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| C-01 | Application Code Integration (`functions/*.cs` → C# API、`functions/ui/**` → Next.js UI、拡張点、生成ファイルとの衝突) | 🧪 | [12 §1](12-application-code.md#c-01-application-code-integration) |
| C-02 | Function Definition Declaration (`functions/**/*.function.json` による Function 登録) | 🧪 | [12 §2](12-application-code.md#c-02-function-definition-declaration) |
| C-03 | unique / array 列 | 🧪 | [12 §3](12-application-code.md#c-03-unique--array-列) |
| C-04 | Application Dependency Declaration (`config/application.dependencies.json`) | 🧪 | [12 §4](12-application-code.md#c-04-application-dependency-declaration) |
| C-05 | 生成 endpoint の保護 (認証・認可 / CORS) | 🧪 | [12 §5](12-application-code.md#c-05-生成-endpoint-の保護-認証認可--cors) |

### 内部機能 (GUI なし)

| ID | 機能 | 確認 | 文書 |
| --- | --- | --- | --- |
| N-01 | Project Open Steps (Editor DDL / Function Scan / Asset Scan) | 🔧 | [09 §1](09-internal-features.md#n-01-project-open-steps) |
| N-02 | SQLite / Project SQLite Bridge | 🔧 | [09 §2](09-internal-features.md#n-02-sqlite--project-sqlite-bridge) |
| N-03 | Registry Service / Physical Table Expansion | 🔧 | [09 §3](09-internal-features.md#n-03-registry-service--physical-table-expansion) |
| N-04 | Resolver | 🔧 | [09 §4](09-internal-features.md#n-04-resolver) |
| N-05 | Dynamic Resolve | 🔧 | [09 §5](09-internal-features.md#n-05-dynamic-resolve) |
| N-06 | Function Scan / Function Primitive Catalog / Dispatcher | 🔧 | [09 §6](09-internal-features.md#n-06-function-scan--function-primitive) |
| N-07 | Asset Scan | 🔧 | [09 §7](09-internal-features.md#n-07-asset-scan) |
| N-08 | Function Runtime / Runtime Loop / Target Merge | 🔧 | [09 §8](09-internal-features.md#n-08-function-runtime--runtime-loop) |
| N-09 | Runtime Persistence (Save / Load) | 🔧 | [09 §9](09-internal-features.md#n-09-runtime-persistence-save--load) |
| N-10 | Build Projection (PostgreSQL / Web Program / Deploy) | 🔧 | [09 §10](09-internal-features.md#n-10-build-projection) |
| N-11 | AI Development 構成 | 🔧 | [09 §11](09-internal-features.md#n-11-ai-development) |
| N-12 | 開発ツール: gui-fixtures / GUI Debug Tool / roadmap MCP / Deploy E2E | 🔧 | [09 §12](09-internal-features.md#n-12-開発ツール) |

## AI 向け利用ガイド

利用者の制作要求を Editor 操作に落とし込むときは次の順で参照してください。

1. 要求を [10. 機能横断フロー](10-workflow.md) の段階 (Project → Data 構造 → Data 値 → 振る舞い (Function) → 表示 (Renderer) → Preview → Build → Deploy) に分解する。
2. 段階ごとに上の機能一覧から機能 ID を選び、該当文書の「操作手順」をそのまま案内する。ボタン名・Quick Pick のタイトル・メッセージは実機の英語表示 (`--locale=en`) をそのまま記載している (【設計】と付けた記述は実機ではなく設計資料・実装から書いたもの)。
3. 索引の確認状況が ⚠️ の機能は、本文の「確認状況」欄で確認済の範囲を確かめる。「操作上の制約」と [11. 未確認一覧](11-findings.md#2-未確認項目) も必ず確認する。未確認の操作や【設計】の記述は確定手順として案内せず、未確認であることを利用者に伝える。
4. 特に次の制約は要求の実現可否に直結する。
   - Table / Column の name は小文字 snake_case で、Table の name は重複できない。同名に見せたい場合は label を使う ([名前の規則](02-registry.md#名前-name-と表示名-label-の規則))。
   - **新しい Function (function_registry) は GUI から作らない。** `functions/**/*.function.json` の Declaration を置くと Function Scan が登録し、Function Binding の候補になる ([C-02](12-application-code.md#c-02-function-definition-declaration)、[R-09](02-registry.md#r-09-function-定義-function_registry))。
   - Application 固有の処理・画面・外部 package・認証は、Working Directory の Application コードと宣言ファイルで作り、Build が統合する。生成ファイル (`build/` 配下) は編集しない ([12](12-application-code.md))。
   - 多数の Table / Enum / Relation をまとめて作る場合は、Working Directory の JSON file に書いて Registry JSON Import で一括追加できる。Import は追加だけ (既存定義の更新・置換は不可) で、1 件でも不正なら何も登録されない。JSON は入力であり、登録後の正本は Registry ([R-10](02-registry.md#r-10-registry-json-import))。
   - Raw Data のセル値は Data Grid 上で直接編集しない。行を選択して Inspector で編集する ([D-03](04-data.md#d-03-行の値編集))。
   - Debug Viewer の直接操作は Runtime Memory のみを変え、Raw Data / SQLite へ保存しない ([V-04](07-debug-viewer-runtime.md#v-04-entity-選択と直接操作))。
   - Editor は生成物 (docker compose / setup script / 生成アプリ) を実行しない。実行は利用者自身が行う ([B-10](08-build-deploy.md#b-10-生成物の実行-editor-外))。生成 API は既定で認証なしで応答するため、公開する場合は保護を登録する ([C-05](12-application-code.md#c-05-生成-endpoint-の保護-認証認可--cors))。
5. 共通の操作モデルは **Select → Inspect → Edit → Save / Delete** ([03](03-inspector.md))。構造 (列・値・join・inputs) の追加・削除・並べ替えは Editor Area の Tab、1 件の Property 値は Inspector で編集する。
