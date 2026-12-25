# 5. Function / Binding / Function Graph

[← 索引](README.md)

振る舞いは **Function** (function_registry の executor) を Raw Data の値に結び付ける **Function Binding** で定義します。Binding 同士の値の受け渡しは **Function Dependency** (Function Graph の Edge) で表します。

| 用語 | 意味 (実機の表示に対応) |
| --- | --- |
| Target | Function の出力を書き込む先 (Table > 行 > writable 列) |
| Execution | 実行契機: `tick` (毎フレーム) / `event` / `input` |
| Merge | Target への反映方法: `overwrite` / `overlay` |
| Inputs / Parameters | Function の引数。各引数に source を指定 |
| source | `constant` / `state` / `input` / `time` / `progress` / `event` / `function_output` |
| key | source が `input` / `event` のときの Application 定義の入力名・イベント名 |
| Dependency | `function_output` を使う引数と、出力元 Binding を結ぶ Edge |

略記: **DOC** = `docs/primitive-app-editor/`、**SRC** = `src/vs/workbench/contrib/primitiveAppEditor/`。

---

## F-01 Binding Section

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 選択中の対象 (Raw Data 行 / Function / Renderer / Asset) に関係する Binding を一覧し、追加・削除する。 |
| UI配置 | Inspector の `Bindings` セクション (`+` ボタン、Binding ごとのゴミ箱ボタン) |
| 操作前提条件 | Binding を持てる対象を選択していること。 |
| 確認状況 | 一部未確認。確認済: Binding の一覧、`+` と候補の select、Function / Renderer Binding の追加。未確認: ゴミ箱アイコンによる Binding 削除の実行 |

| 項目 | 内容 |
| --- | --- |
| 操作手順 (追加) | 1. `Bindings` の `+` をクリック。2. `Binding` の select で候補を選ぶ。候補は `Function Binding` (Function 名、例 `linear`) と `Renderer Binding` (Renderer 名、例 `gauge`) のグループに分かれる。3. 表示されたフォームを入力して保存 ([F-02](#f-02-function-binding-の作成) / [A-02](06-renderer-asset.md#a-02-renderer-binding))。 |
| 操作手順 (削除) | Binding 行のゴミ箱アイコン (表示は確認済。Inspector からの Binding 削除の実行は未確認)。 |
| 操作結果・状態変化 | Binding は `linear → Player > Fatigue` (Function Binding) / `gauge` (Renderer Binding) の形式で一覧される。 |
| 設計資料 | DOC `Editor UI.md` §5 Binding Section |
| 実装 | SRC `browser/primitiveAppEditorInspectorBinding.ts`, `common/inspector.ts` |

---

## F-02 Function Binding の作成

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Raw Data の行に Function を結び付ける。 |
| UI配置 | Raw Data の行を選択 → Inspector `Bindings` の `+` |
| 操作前提条件 | function_registry に Function が登録済みであること ([R-09](02-registry.md#r-09-function-定義-function_registry))。 |
| 確認状況 | 確認済 (seeded-project の Function `linear` で確認) |

![Function Binding のフォーム](images/binding-function-form.png)

![入力済みフォーム](images/binding-function-form-filled.png)

![作成後](images/binding-function-inserted.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Data Grid で行を選択。2. `Bindings` の `+`。3. `Binding` で Function (例 `linear`) を選ぶ。4. `Target` (その Table の writable 列)、`Execution`、`Merge` を選ぶ。5. 引数ごとに source と値を指定する (例 `x` = `input`, `x key` = `boost` / `a` = `constant`, `a value` = `1` / `b` = `constant`, `b value` = `0`)。6. 保存アイコン (`Save Binding`) をクリック。 |
| 入力項目・選択肢 | Target: writable 列。Execution: `tick` / `event` / `input`。Execution Context: `frontend` / `backend` の複数選択 (初期状態は未指定。自動テストで確認。実機では未再確認で、上の画像は追加前のもの)。Merge: `overwrite` / `overlay`。引数ごとの source と、source に応じた値欄 (確認できたもの: `constant` → `<引数> value`、`state` → `<引数> column`、`input` → `<引数> key`)。 |
| 操作結果・状態変化 | Binding が保存され、一覧に `linear → Player > Level (Lv)` のように追加される。`input` source の key は Functions View の `Input` に現れる ([F-04](#f-04-functions-view-と-input-discovery))。 |
| 他機能との関係 | Function Graph の Node になる ([F-05](#f-05-function-graph))。Debug Viewer の Runtime Load 対象 ([V-01](07-debug-viewer-runtime.md#v-01-debug-viewer-を開く))。 |
| 操作上の制約 | `function_output` を source にした引数は、Dependency を保存するまで Load / Build で拒否される ([F-05](#f-05-function-graph))。Execution Context が未指定のままでも保存でき Preview で実行できるが、Build では拒否される (フォーム内に説明を表示)。既定値は設定されない。 |
| 設計資料 | DOC `App Editer.md` §19 Function Binding, §21 Target Merge / `Editor UI.md` §5, §11 |
| 実装 | SRC `browser/primitiveAppEditorInspectorBinding.ts`, `common/functionBinding.ts` |

---

## F-03 Function Binding Component の編集

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 既存の Function Binding の設定を変更する。 |
| UI配置 | Functions View `Function Binding` のノード、または Function Graph の Node / Edge を選択 → Inspector |
| 確認状況 | 確認済 |

![Function Binding を選択](images/function-binding-selected.png)

![key が空で Invalid](images/function-binding-invalid-key.png)

![変更済み](images/function-binding-dirty.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Binding を選択。2. Inspector の `Execution` / `Inputs` / `Parameters` / `Target` / `Merge` を変更。3. Save。 |
| 入力項目 | Execution、Inputs (引数ごとの source と値。`function_output` の場合は `<引数> producer` で出力元 Binding を選ぶ)、Parameters、Target、Merge |
| 操作結果・状態変化 | 保存すると Functions View の表示 (Input の key など) も更新される。 |
| 操作上の制約 | source `input` で key が空だと `inputs 'x': source input requires a key (the Application-defined input name)` が表示され Save 不可。 |
| 設計資料 | DOC `Editor UI.md` §6, §11 Function Binding and Function Graph Boundary |
| 実装 | SRC `browser/primitiveAppEditorInspectorProperties.ts`, `common/inspectorProperty.ts`, `common/functionBinding.ts` |

---

## F-04 Functions View と Input Discovery

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Function / Binding / 入力キー / Dependency Graph への入口をまとめる。 |
| UI配置 | Activity Bar `Functions` |
| 確認状況 | 確認済 |

![Functions View (Input Discovery)](images/functions-input-discovery.png)

| Tree | 内容 |
| --- | --- |
| `Function Registry` | Function (例 `linear`)。クリックで Function Graph Tab と、Inspector にその Function の Bindings |
| `Function Binding` | Binding (`linear  Player / Fatigue` の形式)。クリックで Inspector に Function Binding Component |
| `Input` | Binding が使う `input` / `event` の key (例 `boost`)。その下に key を使う Binding |
| `Dependency Graph` | クリックで Function Graph Tab |

| 項目 | 内容 |
| --- | --- |
| 設計資料 | DOC `Editor UI.md` §9, §11 / `Function Graph.md` §2 Placement |
| 実装 | SRC `common/workbenchViews.ts` (`ActivityBarItem.Functions`) |

---

## F-05 Function Graph

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Function Binding (Node) と Dependency (Edge) を可視化し、Dependency を作成・削除する。 |
| UI配置 | Functions View `Dependency Graph` / `Function Registry` → Function Graph Tab |
| 確認状況 | 一部未確認。確認済 (seeded-project / seeded-project-pending-dependency): 表示、Connect、Delete、Edge の選択。未確認: Node のクリック |

![Not executable (未保存の Dependency あり)](images/function-graph-pending.png)

![Connect 後 (Executable)](images/function-graph-connected.png)

![Dependency を削除](images/function-graph-edge-deleted.png)

![Edge を選択](images/function-graph-edge-selected.png)

| 項目 | 内容 |
| --- | --- |
| 表示 | 先頭に実行可否 (`Executable` / `Not executable: N unsaved Dependency(s) (Load / Build rejects)`)。Node ごとに `Input` (`x: double ← state`、`← output of linear`、未保存なら `(unsaved Dependency)`)、`Parameter`、`Output`、`Binding State` (`tick · → Player / Fatigue · overwrite`)。`Dependencies` (保存済み Edge とゴミ箱)、`Unsaved Dependencies` (未保存の Edge 候補とプラグアイコン)。 |
| 操作手順 (作成) | `Unsaved Dependencies` の Edge 候補のプラグアイコン (`Connect …`) をクリック。 |
| 操作手順 (削除) | `Dependencies` の Edge のゴミ箱 (`Delete Dependency linear → linear.x`) をクリック。 |
| 操作手順 (選択) | Edge をクリックすると Inspector に入力側の Function Binding が表示される (確認済)。Node のクリックは未確認。 |
| 操作結果・状態変化 | Connect で Dependency が保存され `Executable` に戻る。Delete で `Unsaved Dependencies` に戻り `Not executable` になる。 |
| 他機能との関係 | `Not executable` の間は Debug Viewer の Runtime Load ([V-05](07-debug-viewer-runtime.md#v-05-runtime-load-拒否)) と Build Validation が拒否される。 |
| 操作上の制約 | Edge の候補は Binding の `function_output` 引数から決まる。Graph 上で Node を追加・削除する操作は無い (Binding の追加・削除は Inspector)。Parameter の値は Inspector で編集する (DOC `Function Graph.md` §7)。Node は一覧形式で表示される。 |
| 設計資料 | DOC `Function Graph.md` 全体 / `App Editer.md` §20 Function Dependency / `Editor UI.md` §11 |
| 実装 | SRC `browser/primitiveAppEditorFunctionGraph.ts`, `common/functionGraph.ts`, `common/functionDependency.ts` |
