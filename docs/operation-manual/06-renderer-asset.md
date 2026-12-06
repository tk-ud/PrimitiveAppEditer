# 6. Renderer / Asset

[← 索引](README.md)

Renderer は Primitive Renderer Catalog の executor (`Gauge` / `Sprite` / `Text`) で Runtime State を表示する定義です。表示に使う値は **Renderer Binding** で Raw Data の列や Asset に結び付けます。Asset は Working Directory の `assets/` 配下のファイルで、Asset Scan が登録します。

略記: **DOC** = `docs/primitive-app-editor/`、**SRC** = `src/vs/workbench/contrib/primitiveAppEditor/`。

---

## A-01 Renderer Editor

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Renderer の inputs 構成を表示・編集する。 |
| UI配置 | Activity Bar `Renderer` > `Renderer Registry` のノード → Renderer Editor Tab (確認済)。Registry View `Renderer` から開く操作は R-06 の作成直後の表示のみ確認 |
| 操作前提条件 | Renderer が存在すること ([R-06](02-registry.md#r-06-renderer-の新規作成))。 |
| 確認状況 | 一部未確認。確認済: 表示、Add Input (Quick Pick)、Move、Remove、Add Input の無効化、使用中 input の削除拒否。未確認: `kind differs from the Catalog` / `not read by the executor` の表示 |

![Renderer Editor (Gauge)](images/renderer-editor.png)

![Add Input: select an input of Sprite](images/renderer-add-input-quickpick.png)

![Renderer Editor (Sprite)](images/renderer-editor-sprite.png)

| 項目 | 内容 |
| --- | --- |
| 表示 | `Executor: <名前>` と inputs の一覧 (`value  double · bound by 2` のように kind と Binding 数)。Catalog と食い違う input には `kind differs from the Catalog` / `not read by the executor` が付く (実装上の表示。実機では未確認)。 |
| 操作手順 (追加) | `Add Input` → Quick Pick `Add Input: select an input of <executor>` で Catalog の input を選ぶ。 |
| 操作手順 (並べ替え・削除) | input 行の `Move … up` / `Move … down` / `Remove …`。 |
| 選択肢 | executor の Catalog に定義され、まだ inputs に無いもの (Sprite: `position_x` / `position_y` / `scale` / `visible` / `asset`) |
| 操作結果・状態変化 | 即時保存され一覧が更新される。 |
| 操作上の制約 | Catalog の input が全て揃っていると `Add Input` は無効。**Renderer Binding が使っている input は削除できず**、拒否理由が Diagnostics に出る (`renderer 'gauge' input 'value' is bound by a renderer_binding and cannot be removed`)。 |
| 設計資料 | DOC `App Editer.md` §27 Renderer, §28 renderer_registry, §39 Renderer Editor Tab / `Editor UI.md` §12 |
| 実装 | SRC `browser/primitiveAppEditorRendererAssetEditor.ts`, `common/rendererEditor.ts`, `common/rendererPrimitive.ts` |

---

## A-02 Renderer Binding

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Raw Data の行と Renderer を結び付け、Renderer の各 input に表示する値 (列 / Asset) を割り当てる。 |
| UI配置 | Raw Data の行を選択 → Inspector `Bindings` の `+` → `Renderer Binding` の候補。既存の Binding は Activity Bar `Renderer` > `Renderer Binding`。 |
| 確認状況 | 一部未確認。確認済: Raw Data 行での Renderer Binding の作成フォームと保存、`Renderer Binding` ノードの選択。未確認: 新しく作った Renderer Binding が Debug Viewer の Canvas に現れること (Canvas は既存の `gauge` Binding で確認) |

![Renderer Binding のフォーム](images/binding-renderer-form.png)

![Renderer Binding を選択](images/renderer-binding-selected.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Data Grid で行を選択。2. `Bindings` の `+`。3. `Binding` で Renderer (例 `gauge`) を選ぶ。4. input ごと (例 `value`) に割り当てを選ぶ。5. 保存アイコン。 |
| 選択肢 | input ごとに `Not bound` / `Column: <列>` / `Asset: <Asset>` |
| 操作結果・状態変化 | Binding 一覧に Renderer 名 (例 `gauge`) で追加される。【設計】Debug Viewer の Canvas に描画対象として現れる (新規作成分は未確認)。 |
| 他機能との関係 | [V-03](07-debug-viewer-runtime.md#v-03-canvas--camera)、[A-03](#a-03-assets-view-と-asset-editor) |
| 設計資料 | DOC `Editor UI.md` §5, §12 Renderer and Asset Binding / `App Editer.md` §28 |
| 実装 | SRC `browser/primitiveAppEditorInspectorBinding.ts`, `common/rendererRegistry.ts` |

---

## A-03 Assets View と Asset Editor

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Asset Scan で登録された Asset を一覧し、kind / source / metadata とプレビューを表示する。 |
| UI配置 | Activity Bar `Assets` > `Asset Tree` → Asset Editor Tab |
| 操作前提条件 | `assets/<カテゴリ>/` にファイルがあり、Project Open 時に Asset Scan で登録されていること。 |
| 確認状況 | 一部未確認。確認済 (`assets/image/goblin.png`): Asset Tree、Asset Editor の表示とプレビュー。未確認: ファイル追加後に Asset Tree へ反映されるタイミング |

![Asset Editor](images/asset-editor.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | Asset ノード (例 `goblin.png  image`) をクリック。 |
| 操作結果・状態変化 | Tab に `Kind` (`image`)、`Source` (`assets/image/goblin.png`)、metadata (`extension`, `size`) と画像プレビュー (`image/png · 70 B`)。Inspector にはその Asset を使う Binding。 |
| 操作上の制約 | Asset の実体は Working Directory のファイル。Editor 内に Asset を追加・削除する UI は無い (ファイルの配置は Code OSS の Explorer 等で行い、Asset Scan が登録する)。ファイル追加後に Asset Tree へ反映されるタイミング (再 Open が必要か) は未確認。 |
| 設計資料 | DOC `App Editer.md` §29 Asset, §39 Asset Editor Tab / `Editor UI.md` §12 |
| 実装 | SRC `browser/primitiveAppEditorRendererAssetEditor.ts`, `common/assetEditor.ts`, `common/assetRegistry.ts` |
