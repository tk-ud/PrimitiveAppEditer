# 11. 不具合・仕様不整合・未確認一覧

[← 索引](README.md)

本マニュアル作成のための実機確認 (commit `4d439818d378bd978b4a7d2c70e53a4803429b61`) で見つかった事項です。**本作業では実装・設計資料・roadmap.yaml・GUI Map・Tools を一切修正していません。** 対応要否の判断は Owner に委ねます。

## 1. 不具合・仕様不整合

| # | 区分 | 事象 | 再現手順 | 期待 (根拠) | 実装上の原因 (推定箇所) | 証跡 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 不具合 | Data Grid の json 列のセルが `[object Object]` と表示される | seeded-project を開く → Data > Raw Data > Player | セル値は Kind Dispatch の表示 label (`Editor UI.md` §6 Structural / Property Responsibility) | `browser/primitiveAppEditorDataGrid.ts` のセル表示が object 値に対し `String(cell.value)` に落ちている | [data-grid](images/data-grid.png) |
| 2 | 不具合 | Inspector で Registry 定義の Name / Label を変更して保存しても、開いている Editor Tab の見出しとウィンドウタイトルが旧名のまま (Tab 本文・Side Bar は新名) | New Table → Inspector で Name を `enemy`、Label を `Enemy` に変更して Save → Tab 見出しは `table_1`、ウィンドウタイトル `table_1 - s1 - …` | 表示は Registry の現在の name / label を反映する (`App Editer.md` §39 Views State Consistency: 古い状態を表示し続けない) | Editor Input の名前が開いた時点の値で固定されている (未調査) | [registry-renamed-tab](images/registry-renamed-tab.png) |
| 3 | 仕様不整合の可能性 | 人向けの表示に UUID がそのまま出る: (a) Build Validation の `Runtime Address Validate` メッセージ (binding / row / table が UUID のみ)、(b) Debug Viewer の `Runtime Load rejected` メッセージ (binding が UUID)、(c) Debug Viewer の Runtime State で uuid 列の値が関連行のラベル (例 `Red`) ではなく UUID | (a) seeded-project で Build の Raw Data rows の Player Row 2 を Exclude。(b) seeded-project-pending-dependency で Debug Viewer を開く。(c) seeded-project で Debug Viewer を開く | UUID を Primary Human-facing UI にしない (`Editor UI.md` §4, §17 Non-Goals, §19)。ただし診断メッセージが Primary UI に当たるかは設計判断 | `common/buildValidation.ts`、`common/functionDependency.ts`、`browser/primitiveAppEditorDebugViewer.ts` | [build-invalid-runtime-address](images/build-invalid-runtime-address.png), [debug-viewer-load-rejected](images/debug-viewer-load-rejected.png), [debug-viewer](images/debug-viewer.png) |
| 4 | 仕様不整合 | 新規 Project に function_registry を登録する経路が無い。Function Scan は executor の検証のみで登録せず、GUI にも Function の New が無い。結果として新規 Project では Function Binding を作れない (Binding の候補に Function が出ない) | 空フォルダを開く → Registry > Function / Functions > Function Registry が空、`functions/` に Program を置いても登録されない | function_registry の登録 Authority は Function Scan (`App Editer.md` §30)。Editor GUI は新規作成しない (同 §30)。AI / Repository 経由の運用 (`App Editer.md` §39) で登録する想定かは要確認 | `common/functionProgramScan.ts` (`scanFunctions` は検証のみ)。登録できるのは開発ツール `tools/primitive-app-editor/gui-fixtures` の `getFunctionRegistryInsert` 経由のみ | [project-new-empty-folder](images/project-new-empty-folder.png) |
| 5a | 軽微 (UI) | 詳細説明を持たない Property (Label / Writable / Searchable) でも Help (ⓘ) ボタンが表示され、開くと空の領域になる | Column を選択 → Label の ⓘ | Help は説明がある場合に表示 (`Editor UI.md` §16) | `browser/primitiveAppEditorInspectorProperties.ts` | [inspector-help](images/inspector-help.png) |
| 5b | 軽微 (UI) | Registry Editor の列一覧で label と kind が区切り無く連結されて見える (例 `Levelint`、`hp_labeltext`) | Table の Registry Editor Tab を開く | 読み取れる表示 | `browser/primitiveAppEditorRegistryEditor.ts` / CSS | [registry-columns-added](images/registry-columns-added.png) |
| 5c | 軽微 (UI) | Side Bar の `+` (New) ボタンが Code OSS の既定ボタン外観で表示される | Registry の Table グループ行にホバー | Icon Button Regulation (`Editor UI.md` §8) | `browser/media/primitiveAppEditor.css` | [registry-new-hover](images/registry-new-hover.png) |
| 5d | 軽微 (UI) | 定義を削除した後も Registry Editor Tab が開いたまま `The definition no longer exists in the Registry.` を表示する | Renderer を削除 | 仕様上の規定は確認できず (閉じる / 再描画のどちらも許容の可能性)。報告のみ | `browser/primitiveAppEditorRegistryEditor.ts` | [registry-delete-confirm](images/registry-delete-confirm.png) |
| 5e | 軽微 (UI) | Debug Viewer の Canvas (Gauge) と Runtime State 出力で浮動小数点値が丸められずに表示される (例 `0.7999999999999999`) | seeded-project で Preview Step を 3 回 | 報告のみ (表示形式の規定は確認できず) | `browser/primitiveAppEditorDebugViewer.ts` | [debug-viewer-stepped](images/debug-viewer-stepped.png) |

## 2. 未確認項目

推測で手順を書かないため、次は手順として扱っていません。各機能の確認済の範囲は、各文書の「確認状況」欄にあります (索引で ⚠️ の機能)。

| 対象 | 内容 | 理由 |
| --- | --- | --- |
| Status Bar | `Project: Opening` / `Project: Incomplete`、`Runtime: Running`、`Build: Failed` | 遷移途中で観測できなかった / 発生条件を作れなかった |
| Project Open | OS ネイティブの Open Folder ダイアログでの操作 | 検証では simple dialog を使用 |
| Function 登録 | 新規 Project で Function (function_registry) を登録する正規手順 | GUI / Open 時に経路が無い (§1 #4) |
| Function 種類 | `Linear` 以外の executor (`Save` / `Load`) を使う Binding と Persistence | fixture に登録が無く GUI から作れない |
| Registry | `Registry` > `Function` ノードのクリック結果 | 操作していない |
| Registry | name 規則 (小文字 snake_case、Table name の重複拒否) に反する入力をしたときの GUI 表示 (規則自体は設計資料・実装による) | 操作していない |
| Registry | Enum の Value / label の編集・保存、join の並べ替え・削除、Table / Enum / Relation 定義の削除の実行、参照中の定義の削除拒否 | 操作していない |
| Inspector | `Open <名前>` ボタンのクリック、選択を素早く切り替えたときの挙動、Kind 変更 (Raw Data 移行・拒否)、not_null でない列を空にしたときの正規化 | 操作していない |
| Code Editor | App Explorer から開いた Program の編集・保存 | 操作していない (Code OSS 標準機能) |
| Binding | Inspector からの Binding 削除の実行、Function Graph の Node クリック | 操作していない |
| Renderer | `kind differs from the Catalog` / `not read by the executor` 表示 | 発生条件を作っていない |
| Data | `Unresolved value` 表示 | 発生条件を作っていない |
| Asset | ファイル追加後に Asset Tree へ反映されるタイミング、Asset Editor からの追加・削除 (UI は無い) | 操作していない |
| Debug Viewer | `Reset Camera` / `Pan Left` / `Pan Up` / `Pan Down` / `Zoom Out` の実行、入力 (input key) / イベントを Preview に与える操作、Dependency を Connect した後の再 Preview、新しく作った Renderer Binding の Canvas 表示 | 操作していない / UI を確認できず |
| Build | Output Path の変更、複数 Build Target の選択 (現状 1 種のみ)、`supported_hosts` 外のホスト選択、Template 未選択時の Validation 文言の画面表示 (状態のみ記録) | 操作していない / 対象が無い / 記録していない |
| Deploy Template | New Deploy Template を保存するまでの一連、Side Bar 行アクション `Duplicate` の実行、Editor Tab の `Delete` の実行、Invalid Template の削除の実行 | 下書き表示まで / 表示のみ確認 |
| Deploy | docker compose / setup script の実行、生成アプリの動作 | Editor の機能外。本調査では実行していない |
| AI | AI coding extension を使った実作業 | 実行していない |
| 開発ツール | GUI Debug Tool、roadmap MCP、Deploy E2E の実行 | 実行していない (gui-fixtures のみ実行) |

## 3. スクリーンショット網羅状況

全 85 枚。すべて commit `4d439818d37` の実機から取得 (Windows 10、`--locale=en`、1440×900)。

| 文書 | 機能 | 枚数 | 画像 |
| --- | --- | --- | --- |
| 01 | Workbench / Project / Side Bar / Panel / Code Editor | 13 | workbench-initial, project-new-empty-folder, project-open-folder-dialog, project-failed, panel-app-editor, app-explorer-code-editor, sidebar-app-explorer, sidebar-registry, sidebar-data, sidebar-assets, sidebar-functions, sidebar-renderer, sidebar-app-debug |
| 02 | Registry | 15 | registry-table-selected, registry-column-selected, registry-new-hover, registry-new-table, registry-add-column-quickpick, registry-add-column-enum-quickpick, registry-columns-added, registry-columns-edited, registry-enum, registry-new-relation-quickpick, registry-relation-join-quickpick, registry-relation-type-quickpick, registry-relation, registry-new-renderer-quickpick, registry-new-renderer |
| 02 | Registry (削除 / 同名 / Rename) | 3 | registry-delete-confirm, registry-duplicate-name, registry-renamed-tab |
| 03 | Inspector | 4 | inspector-dirty, inspector-saved, inspector-invalid, inspector-help |
| 04 | Data | 8 | data-physical-table, data-grid, data-row-selected, data-row-dirty, data-row-invalid, data-add-row-draft, data-row-inserted, data-delete-row-confirm |
| 05 | Binding / Function Graph | 11 | binding-function-form, binding-function-form-filled, binding-function-inserted, function-binding-selected, function-binding-invalid-key, function-binding-dirty, functions-input-discovery, function-graph-pending, function-graph-connected, function-graph-edge-deleted, function-graph-edge-selected |
| 06 | Renderer / Asset | 6 | renderer-editor, renderer-add-input-quickpick, renderer-editor-sprite, binding-renderer-form, renderer-binding-selected, asset-editor |
| 07 | Debug Viewer | 5 | debug-viewer, debug-viewer-stepped, debug-viewer-entity-selected, debug-viewer-manipulated, debug-viewer-load-rejected |
| 08 | Build / Deploy | 20 | sidebar-build, build-modified-export-configuration, build-modified-export-configuration-full, build-modified-template-selected, build-row-excluded, build-seed-off, build-invalid-diagnostics, build-invalid-runtime-address, build-exported, build-user-template-setup-script, build-template-unresolved, deploy-template-builtin, deploy-template-duplicate-input, deploy-template-user, deploy-template-invalid, deploy-template-saved, deploy-template-new, deploy-template-delete-confirm, deploy-template-invalid-profile, sidebar-deploy-template-actions |
| 09 | 内部機能 | 0 | GUI なし |

スクリーンショットの無い確認済み操作: Column の Property 一覧の文言、Status Bar ツールチップ (Failed 以外)、Camera の Pan / Zoom の数値、Deploy Environment のホスト切替 (`windows_wsl2` / `macos`)。これらは本文に実機の表示文字列を記載しています。
