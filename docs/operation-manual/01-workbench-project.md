# 1. Workbench と Project

[← 索引](README.md)

PAE は Code OSS (VS Code) の Workbench 上に App Editor の View / Tab / Panel を追加した Editor です。本章は画面構成と、Project (Working Directory) の作成・Open・切替を扱います。

略記: 設計資料 `docs/primitive-app-editor/` を **DOC**、実装 `src/vs/workbench/contrib/primitiveAppEditor/` を **SRC** と書きます。

---

## W-01 Workbench 画面構成

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | App Editor の編集面を Workbench の決まった領域に配置する。各領域の責務は固定されている (DOC `Editor UI.md` §3 Workbench Placement / §15 UI Responsibility Boundary)。 |
| UI配置 | 画面全体 |
| 操作前提条件 | PAE を起動し、Project フォルダを開いていること。 |
| 確認状況 | 一部未確認。確認済: 各領域の配置と表示。【設計】Tab / Inspector の Property 編集境界 (操作した範囲では整合) |

![Workbench 初期画面](images/workbench-initial.png)

| 領域 | 配置 | 内容 |
| --- | --- | --- |
| Activity Bar | 左端 | Code OSS 標準 (Explorer / Search / Source Control / Run and Debug / Extensions) の下に、App Editor の **App Explorer / Registry / Data / Assets / Functions / Renderer / App Debug / Build** の 8 項目。 |
| Primary Side Bar | 左 | Activity Bar で選んだ項目の Tree View。ノードのクリックで選択し、対応する Tab を Editor Area に開く。 |
| Editor Area | 中央 | Tab: Code Editor / Registry Editor / Data Grid (Data Editor) / Function Graph / Renderer Editor / Asset Editor / Debug Viewer / Build / Export Configuration / Deploy Template Editor。 |
| Secondary Side Bar | 右 | **Inspector** (選択した 1 件の Property 編集)。起動直後は Code OSS 標準の Chat が表示され、最初に何かを選択すると Inspector タブが追加・表示される。 |
| Bottom Panel | 下 | **App Editor** コンテナ (Console / Build Log / Runtime State / Event Log / Function Output / Diagnostics)。 |
| Status Bar | 最下段左 | `Project: …` / `Runtime: …` / `Build: …` の 3 項目。 |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | なし (表示のみ)。Activity Bar 項目のクリックで Side Bar の View が切り替わる。**同じ項目をもう一度クリックすると Side Bar が閉じる** (Code OSS 標準動作)。 |
| 操作結果・状態変化 | 起動直後は Editor Area に Tab が無く、Inspector は未登録。 |
| 他機能との関係 | 全機能の土台。 |
| 操作上の制約 | 【設計】各 Property の編集は Inspector に一元化され、Tab 側に同じ編集 Control を置かない (DOC `App Editer.md` §39 Tab / Inspector Property Boundary)。実機で操作した範囲の Tab にも Property の編集 Control は無かった。 |
| 設計資料 | DOC `Editor UI.md` §3, §9, §10, §15, §19 / `App Editer.md` §39 UI |
| 実装 | SRC `common/workbenchViews.ts` (Activity Bar 項目・Side Bar Tree・Bottom Panel 定義), `browser/primitiveAppEditorViews.contribution.ts`, `browser/primitiveAppEditorViews.ts`, `browser/primitiveAppEditor.contribution.ts` |

---

## W-02 Project の新規作成 (空フォルダを開く)

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 空のフォルダを Project Working Directory として初期化する。 |
| UI配置 | メニュー File > Open Folder... / Command Palette `File: Open Folder...` |
| 操作前提条件 | 空のフォルダが存在すること。 |
| 確認状況 | 一部未確認。確認済: `project.sqlite` とフォルダ構成の作成、`Project: Ready`、空の Registry。【設計】Editor DDL の適用 (内部処理) |

![空フォルダを開いた直後](images/project-new-empty-folder.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `File: Open Folder...` を実行する。2. 空のフォルダを選んで開く。3. Status Bar が `Project: Ready` になるまで待つ。 |
| 入力項目 | フォルダのパス |
| 操作結果・状態変化 | フォルダ直下に `project.sqlite` と Working Directory の標準フォルダ構成が作成される (確認済)。【設計】このとき Editor DDL (Registry 用の管理表) が適用される。Registry View には空の Table / Column / Relation / Enum / Function / Renderer グループが表示される。 |
| 他機能との関係 | 以降の Registry / Data / Build 等すべての前提。初期化処理の詳細は [N-01](09-internal-features.md#n-01-project-open-steps)。 |
| 操作上の制約 | **新規 Project には function_registry の項目が無く、GUI から Function を登録する手段も無い** ため、そのままでは Function Binding を作れない ([R-09](02-registry.md#r-09-function-定義-function_registry))。 |
| 設計資料 | DOC `App Editer.md` §3 Project Working Directory, §4 SQLite, §5 Editor DDL |
| 実装 | SRC `common/projectDirectory.ts`, `common/projectOpenSession.ts`, `common/editorDdl.ts` |

---

## W-03 Project の Open / 切替

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 既存 Project を開く、または別の Project に切り替える。 |
| UI配置 | Command Palette `File: Open Folder...` |
| 操作前提条件 | `project.sqlite` を持つ Working Directory。 |
| 確認状況 | 一部未確認。確認済: simple dialog 設定 (`files.simpleDialog.enable: true`) での切替。未確認: OS ネイティブダイアログでの操作 |

![Open Folder (simple dialog)](images/project-open-folder-dialog.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `Ctrl+Shift+P` → `File: Open Folder...`。2. パスを入力 (末尾 `/`) して Enter、続けて OK / Enter。3. ウィンドウが再読込され、Status Bar が `Project: Ready` になる。 |
| 入力項目 | フォルダのパス |
| 操作結果・状態変化 | Bottom Panel の Console に `Project ready: <フォルダ名>` が出る (確認済)。【設計】前 Project の Selection / Tab は持ち越さない (DOC `App Editer.md` §39 Views State Consistency)。 |
| 他機能との関係 | Open Steps ([N-01](09-internal-features.md#n-01-project-open-steps))。 |
| 操作上の制約 | 開けるのは 1 ウィンドウ 1 Project。 |
| 設計資料 | DOC `App Editer.md` §3 Open, §39 Views State Consistency |
| 実装 | SRC `common/projectOpenSession.ts`, `common/projectStatusEntry.ts` |

---

## W-04 Project Open 失敗の表示

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | `project.sqlite` が壊れている等で Open できないことを利用者に示す。 |
| UI配置 | Status Bar `Project: Failed` と、そのツールチップ。Side Bar の各 View。 |
| 操作前提条件 | 開いたフォルダの `project.sqlite` が SQLite として読めない状態。 |
| 確認状況 | 確認済 |

![Project: Failed](images/project-failed.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | Status Bar の `Project: Failed` にマウスを乗せると原因がツールチップに表示される。 |
| 操作結果・状態変化 | 例: `project.sqlite is not a SQLite database: … (SQLITE_NOTADB: file is not a database)`。Side Bar の View は `The project failed to open.` を表示する。 |
| 操作上の制約 | Editor から `project.sqlite` を修復する機能は無い。 |
| 設計資料 | DOC `App Editer.md` §3 Open |
| 実装 | SRC `common/projectStatusEntry.ts`, `common/projectDirectory.ts` |

---

## W-05 Status Bar

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Project / Runtime / Build の状態を常時表示する。 |
| UI配置 | Status Bar 左 (`status.primitiveAppEditor.project` ほか) |
| 確認状況 | 一部未確認 (下表) |

| Entry | 値 | 遷移の契機 | 確認 |
| --- | --- | --- | --- |
| Project | `Opening` / `Ready` / `Incomplete` / `Failed` | Open 処理の結果 | Ready・Failed は確認済。`Opening` (遷移途中) と `Incomplete` は未確認 |
| Runtime | `Stopped` / `Running` / `Paused` | Debug Viewer の Preview Step 後に `Paused` | Stopped・Paused は確認済。`Running` は未確認 |
| Build | `Not Built` / `Invalid` / `Exported` / `Failed` | Build Validation の結果、Export の成否 | Not Built・Invalid・Exported は確認済。`Failed` は未確認 |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 表示のみ。マウスを乗せると詳細がツールチップに表示される。 |
| 他機能との関係 | Runtime は [V-02](07-debug-viewer-runtime.md#v-02-preview-step)、Build は [B-04](08-build-deploy.md#b-04-build-validation) / [B-05](08-build-deploy.md#b-05-export)。 |
| 設計資料 | DOC `App Editer.md` §39 Structure (Status Bar) / `Editor UI.md` §3 Status Bar Status |
| 実装 | SRC `common/projectStatusEntry.ts`, `common/runtimeBuildStatus.ts` |

---

## W-06 Bottom Panel (App Editor)

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 各機能の出力を表示する。表示専用で、Views 自身は出力元を持たない。 |
| UI配置 | Panel の `App Editor` タブ |
| 確認状況 | 確認済 |

![Bottom Panel](images/panel-app-editor.png)

| View | 表示内容 (実機で確認した例) |
| --- | --- |
| Console | `Project ready: s1` |
| Build Log | Export 時の書き込みファイル一覧 (`Build / Export: writing 21 files` / `Scaffold: …` / `Output: …`) と `The Editor does not run the generated files.` |
| Runtime State | Preview 実行中の Runtime State |
| Event Log | フレームごとの入力・イベント (`Frame 1: no input or event`) |
| Function Output | フレームごとの Function 出力 (`Frame 2: linear -> 0.7`) |
| Diagnostics | 拒否された操作の理由 (例: `renderer 'gauge' input 'value' is bound by a renderer_binding and cannot be removed`) や作成通知 (`Renderer definition was created.`) |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | Code OSS 標準の操作で Panel を開き、`App Editor` タブを選ぶ。 |
| 設計資料 | DOC `Editor UI.md` §14 Debug Viewer and Bottom Panel / `App Editer.md` §39 Bottom Panel |
| 実装 | SRC `common/runtimeOutput.ts`, `browser/primitiveAppEditorViews.ts` |

---

## W-07 App Explorer と Code Editor

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Working Directory の `functions/` 配下の Program を一覧し、Code Editor で開く。 |
| UI配置 | Activity Bar `App Explorer` → Side Bar。Editor Area の Code Editor Tab。 |
| 操作前提条件 | `functions/` に Program ファイルがあること。 |
| 確認状況 | 一部未確認。確認済: Program の一覧と Code Editor での表示。未確認: Code Editor での編集・保存 |

![App Explorer と Code Editor](images/app-explorer-code-editor.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Activity Bar `App Explorer` を選ぶ。2. Program (例 `linear.ts`) をクリックする。 |
| 操作結果・状態変化 | Code OSS 標準の Code Editor で `functions/<path>` が開く (確認済)。編集・保存は Code OSS 標準の Code Editor 操作で、本調査では実行していない (未確認)。 |
| 他機能との関係 | Program は Function Scan で executor と対応付けられる ([N-06](09-internal-features.md#n-06-function-scan--function-primitive))。 |
| 操作上の制約 | App Explorer の Tree は `functions/` の Program のみを表示する。Assets / Scripts / Config などは Code OSS 標準の Explorer で扱う。 |
| 設計資料 | DOC `Editor UI.md` §9 / `App Editer.md` §39 Editor Tabs (Code Editor) |
| 実装 | SRC `common/workbenchViews.ts` (`ActivityBarItem.Explorer`) |

---

## W-08 Side Bar 各 View

| Activity | Tree の構成 (seeded-project で確認) | スクリーンショット |
| --- | --- | --- |
| App Explorer | `<Project 名>` > Program ファイル | [sidebar-app-explorer](images/sidebar-app-explorer.png) |
| Registry | `Table` / `Column` (Table ごとに列) / `Relation` / `Enum` / `Function` / `Renderer`。Table / Relation / Enum / Renderer グループにはホバー時に `New …` ボタンが出る | [sidebar-registry](images/sidebar-registry.png) |
| Data | `Physical Table` (Table ごとに列数) / `Raw Data` (Table) | [sidebar-data](images/sidebar-data.png) |
| Assets | `Asset Tree` > `assets` > カテゴリ > Asset (kind 表示) | [sidebar-assets](images/sidebar-assets.png) |
| Functions | `Function Registry` / `Function Binding` (Function ごと) / `Input` (input binding の key) / `Dependency Graph` | [sidebar-functions](images/sidebar-functions.png) |
| Renderer | `Renderer Registry` (Renderer) / `Renderer Binding` | [sidebar-renderer](images/sidebar-renderer.png) |
| App Debug | `Debug Viewer` | [sidebar-app-debug](images/sidebar-app-debug.png) |
| Build | `Build / Export Configuration` / `Deploy Templates` (Built-in / User / Invalid) / `New Deploy Template` / `Build Log` | [sidebar-build](images/sidebar-build.png) |

| 項目 | 内容 |
| --- | --- |
| 操作上の制約 | Side Bar の `+` (New) / 行アクション (Duplicate / Delete) は **マウスを乗せるかフォーカスしたときだけ表示される**。 |
| 設計資料 | DOC `Editor UI.md` §9 Primary Side Bar Regulation |
| 実装 | SRC `common/workbenchViews.ts` (`createSideBarTree`), `browser/media/primitiveAppEditor.css` |
| 確認状況 | 確認済 |
