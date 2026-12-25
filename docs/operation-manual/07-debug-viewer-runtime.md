# 7. Debug Viewer / Runtime Preview

[← 索引](README.md)

Debug Viewer は Editor 内で Runtime (Function Binding と Renderer) を実行し、Canvas と Runtime State を確認する Preview 面です。Debug Viewer は Authority ではなく、Preview 中の値の変更は Raw Data / `project.sqlite` に保存されません。

略記: **DOC** = `docs/primitive-app-editor/`、**SRC** = `src/vs/workbench/contrib/primitiveAppEditor/`。

---

## V-01 Debug Viewer を開く

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Runtime Load (Function Registry + Binding + Dependency の検証、Execution Plan の作成、Runtime State の初期化) を行い、Preview を表示する。 |
| UI配置 | Activity Bar `App Debug` > `Debug Viewer` → Debug Viewer Tab |
| 操作前提条件 | `Project: Ready`。Function Graph が `Executable` であること (そうでない場合 [V-05](#v-05-runtime-load-拒否))。 |
| 確認状況 | 確認済 |

![Debug Viewer](images/debug-viewer.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | `Debug Viewer` ノードをクリック。 |
| 操作結果・状態変化 | Tab 上部にツールバー (`Preview Step`、`Pan Left` / `Pan Right` / `Pan Up` / `Pan Down`、`Zoom In` / `Zoom Out`、`Reset Camera`)、フレーム表示 `Frame 0 · time 0 · progress 0`、Canvas (Renderer Binding の描画、例: Gauge の値)、`Runtime State` (Table · 行ごとの列値) が表示される。Status Bar は `Runtime: Stopped` のまま。 |
| 他機能との関係 | Function Binding ([F-02](05-function-binding-graph.md#f-02-function-binding-の作成))、Renderer Binding ([A-02](06-renderer-asset.md#a-02-renderer-binding))、Raw Data ([D-02](04-data.md#d-02-raw-data-の-data-grid)) が入力。 |
| 操作上の制約 | Runtime State の uuid 列は関連行のラベルではなく生の UUID で表示される ([11 §1 #3](11-findings.md#1-不具合仕様不整合))。 |
| 設計資料 | DOC `App Editer.md` §22 Function Runtime (Load), §24 Runtime State, §39 Debug Viewer Tab / `Editor UI.md` §14 |
| 実装 | SRC `browser/primitiveAppEditorDebugViewer.ts`, `common/debugViewer.ts`, `common/runtimeExecutionPlan.ts`, `common/runtimeState.ts` |

---

## V-02 Preview Step

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Runtime Loop を 1 フレーム進める。 |
| UI配置 | Debug Viewer ツールバーの `Preview Step` |
| 確認状況 | 一部未確認。確認済: Preview Step によるフレーム進行、値・Canvas の更新、`Runtime: Paused`、Bottom Panel 出力。未確認: `Runtime: Running` |

![3 ステップ後](images/debug-viewer-stepped.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | `Preview Step` をクリック (クリックごとに 1 フレーム)。 |
| 操作結果・状態変化 | フレーム表示が `Frame N · time N · progress 0` に進み、`tick` の Function Binding が評価されて Target の値と Canvas が更新される (例: seeded-project の Gauge が 0.5 → 0.8 系列)。Status Bar が `Runtime: Paused` になる。Bottom Panel の Runtime State / Event Log / Function Output に出力される ([V-06](#v-06-runtime-出力))。 |
| 操作上の制約 | 連続実行 (Play) ボタンは無く、`Runtime: Running` 状態は確認できていない (未確認)。Canvas の Gauge は浮動小数点値をそのまま表示する (例 `0.7999999999999999`)。 |
| 設計資料 | DOC `App Editer.md` §22 (Execute / Loop), §21 Target Merge |
| 実装 | SRC `common/runtimeLoop.ts`, `common/functionDispatcher.ts`, `common/targetMerge.ts`, `common/runtimeBuildStatus.ts` |

---

## V-03 Canvas / Camera

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Canvas の表示範囲を移動・拡大縮小する。 |
| UI配置 | ツールバーの `Pan Left` / `Pan Right` / `Pan Up` / `Pan Down` / `Zoom In` / `Zoom Out` / `Reset Camera` |
| 確認状況 | 一部未確認。確認済: `Zoom In` / `Pan Right`。未確認: `Pan Left` / `Pan Up` / `Pan Down` / `Zoom Out` / `Reset Camera` の実行 (ボタンの存在のみ確認) |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 各ボタンをクリック (`Zoom In` / `Pan Right` で確認)。 |
| 操作結果・状態変化 | Camera の位置・倍率が変わる (例 `Pan Right` 後 `x=32 y=0`、`Zoom In` 後 `zoom=1.25`)。Runtime State には影響しない。`Reset Camera` はボタンの存在のみ確認 (実行結果は未確認)。 |
| 設計資料 | DOC `App Editer.md` §39 Debug Viewer / `Editor UI.md` §14 |
| 実装 | SRC `browser/primitiveAppEditorDebugViewer.ts`, `common/debugViewer.ts` |

---

## V-04 Entity 選択と直接操作

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Canvas / Runtime State から Entity (Renderer Binding / 行) を選び Inspector に表示する。Runtime State の値を Preview 中だけ書き換える。 |
| UI配置 | Canvas の描画要素、Tab 下部の `Runtime State` の値欄 |
| 確認状況 | 確認済 |

![Entity を選択](images/debug-viewer-entity-selected.png)

![直接操作](images/debug-viewer-manipulated.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 (選択) | Canvas の要素をクリックすると Inspector に Renderer Binding、Runtime State の行見出し (`Player · Alice`) をクリックすると行の Raw Data が表示される。 |
| 操作手順 (直接操作) | `Runtime State` の値欄 (例 `Level (Lv)`) を書き換える。 |
| 操作結果・状態変化 | Runtime Memory の値だけが変わり、Bottom Panel の Runtime State に `Direct Manipulation: Player · Alice · Level (Lv) = 2` と出る。**Raw Data (Inspector に表示される保存値) は変わらない。** |
| 操作上の制約 | 直接操作は保存されない。値を恒久的に変えるには Raw Data を編集する ([D-03](04-data.md#d-03-行の値編集))。 |
| 設計資料 | DOC `App Editer.md` §33 Runtime Authority, §39 Debug Viewer Runtime Output Ownership |
| 実装 | SRC `browser/primitiveAppEditorDebugViewer.ts`, `common/debugViewer.ts` |

---

## V-05 Runtime Load 拒否

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Load できない定義のとき Preview を実行させず理由を示す。 |
| 確認状況 | 一部未確認。確認済 (fixture `seeded-project-pending-dependency`): 拒否メッセージと `Preview Step` の無効化。未確認: Connect 後に Debug Viewer を開き直して Preview が使えるようになること |

![Runtime Load rejected](images/debug-viewer-load-rejected.png)

| 項目 | 内容 |
| --- | --- |
| 発生条件 | 例: `function_output` を使う引数に Dependency が保存されていない。 |
| 操作結果・状態変化 | Tab 先頭に `Runtime Load rejected; Preview is unavailable: Primitive App Editor function_dependency: binding '<UUID>': input 'x' is 'function_output' without a function_dependency` が表示され、`Preview Step` が無効になる。 |
| 解消手順 | Function Graph で Dependency を Connect すると Graph は `Executable` になる (確認済、[F-05](05-function-binding-graph.md#f-05-function-graph))。その後 Debug Viewer で Preview できるようになることは未確認。 |
| 操作上の制約 | メッセージは UUID を保持し、末尾に対象の表示名を `(<UUID の先頭>: <表示名>)` の形で併記する (Binding は束縛先 Function の名称、Target は `Table · Row · Column`)。解決できない UUID には併記しない。Load / frame / Renderer のエラーと Bottom Panel Diagnostics の frame reject に共通 (`common/diagnosticTargets.ts`、自動テストで確認。実機では未再確認で、上の画像は併記前のもの)。 |
| 設計資料 | DOC `App Editer.md` §20, §22 Load |
| 実装 | SRC `common/functionDependency.ts`, `common/runtimeExecutionPlan.ts` |

---

## V-06 Runtime 出力

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Preview の実行結果を Bottom Panel に出す。 |
| UI配置 | Bottom Panel `App Editor` の Runtime State / Event Log / Function Output |
| 確認状況 | 一部未確認。確認済: 3 View への出力例。未確認: 入力・イベントを与える操作と、そのときの Event Log。【設計】出力元の所有・切断規則 |

| View | 出力例 |
| --- | --- |
| Runtime State | `Frame 3: time 3, progress 0, 2 target(s) written` / `Player · Alice · Fatigue = 0.7999999999999999` / `Direct Manipulation: …` |
| Event Log | `Frame 1: no input or event` |
| Function Output | `Frame 2: linear -> 0.7` |

| 項目 | 内容 |
| --- | --- |
| 操作上の制約 | 【設計】出力するのは最新の Debug Viewer 描画のみで、Project 切替・Close で出力元は切断される (DOC `App Editer.md` §39 Debug Viewer Runtime Output Ownership)。 |
| 設計資料 | DOC `App Editer.md` §39 Debug Viewer Runtime Output Ownership / `Editor UI.md` §14 |
| 実装 | SRC `common/runtimeOutput.ts` |
| 未確認 | 入力 (`input` source の key) やイベントを Preview に与える GUI 操作。Event Log が `no input or event` 以外を出す状況。 |
