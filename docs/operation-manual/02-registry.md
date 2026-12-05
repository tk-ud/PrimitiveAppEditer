# 2. Registry

[← 索引](README.md)

Registry はアプリケーションのデータ構造と振る舞い・表示の定義 (Table / Column / Relation / Enum / Function / Renderer) を `project.sqlite` に保持する定義層です。定義の同一性は UUID で、表示名 (name / label) は重複してもかまいません。

本章は定義の **作成・構造編集・削除** を扱います。1 件の Property (name / label / kind / not_null など) の編集は [3. Inspector](03-inspector.md) で行います。

略記: 設計資料 `docs/primitive-app-editor/` = **DOC**、実装 `src/vs/workbench/contrib/primitiveAppEditor/` = **SRC**。

---

## R-01 Registry View と定義の選択

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Registry 定義を一覧し、選択した定義を Inspector に表示、Registry Editor Tab で開く。 |
| UI配置 | Activity Bar `Registry` → Side Bar。Tab: Registry Editor。Inspector。 |
| 操作前提条件 | `Project: Ready` |
| 確認状況 | 確認済 |

![Table を選択](images/registry-table-selected.png)

![Column を選択](images/registry-column-selected.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Activity Bar `Registry`。2. `Table` / `Column` / `Relation` / `Enum` / `Function` / `Renderer` グループの下のノードをクリック。 |
| 操作結果・状態変化 | Table / Relation / Enum / Renderer は Registry Editor Tab が開き、Inspector に Property が表示される。Column は Column の Property (Name / Label / Kind / Enum / Not null / Writable / Searchable) が Inspector に表示される。Function ノードの動作は [R-09](#r-09-function-定義-function_registry) 参照。 |
| 他機能との関係 | [I-01](03-inspector.md#i-01-inspector-の表示) |
| 設計資料 | DOC `Editor UI.md` §2 Core Interaction Model, §9 / `App Editer.md` §6 Registry Service, §39 Registry Editor Tab |
| 実装 | SRC `common/workbenchViews.ts`, `browser/primitiveAppEditorRegistryEditor.ts`, `common/registryEditor.ts` |

---

## R-02 Table の新規作成

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 新しい Table 定義 (と対応する Physical Table) を作る。 |
| UI配置 | Side Bar `Registry` > `Table` グループ行にホバーすると出る `+` (`New Table`) |
| 操作前提条件 | `Project: Ready` |
| 確認状況 | 確認済 |

![New ボタン (ホバー時のみ表示)](images/registry-new-hover.png)

![作成直後の Table](images/registry-new-table.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `Table` グループ行にマウスを乗せる。2. 表示された `+` (`New Table`) をクリック。 |
| 入力項目 | なし (作成後に Inspector の Name / Label で名前を付ける) |
| 操作結果・状態変化 | `table_1` のような名前で即時作成・保存され、選択状態になり、Registry Editor Tab (`Schema: items`) が開く。Inspector には `Name` / `Label` が表示される。 |
| 他機能との関係 | 作成した Table は Data View の Physical Table / Raw Data に現れる ([D-01](04-data.md#d-01-physical-table-の表示))。 |
| 操作上の制約 | Inspector で Name を変更しても、**開いている Tab の見出し・ウィンドウタイトルは旧名のまま** (Tab 本文は新名) ([11 §1 #2](11-findings.md#1-不具合仕様不整合))。 |
| 設計資料 | DOC `App Editer.md` §8 table_registry, §9 Physical Table Expansion / `Editor UI.md` §9 |
| 実装 | SRC `browser/primitiveAppEditorService.ts` (`createRegistryDefinition`), `common/registryService.ts`, `common/tableRegistry.ts` |

---

## R-03 Column の追加・並べ替え・削除

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Table の列構成を編集する。 |
| UI配置 | Registry Editor Tab (Table) の `Add Column` ボタンと、各列の `Move <列> up` / `Move <列> down` / `Remove <列>` ボタン |
| 操作前提条件 | Table の Registry Editor Tab が開いていること。 |
| 確認状況 | 確認済 |

![Add Column: select the kind](images/registry-add-column-quickpick.png)

![Add Column: select the enum](images/registry-add-column-enum-quickpick.png)

![列を追加した Table](images/registry-columns-added.png)

![並べ替え・削除後](images/registry-columns-edited.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 (追加) | 1. `Add Column` をクリック。2. Quick Pick `Add Column: select the kind` で kind を選ぶ。3. `enum` を選んだ場合は続けて `Add Column: select the enum` で Enum を選ぶ。 |
| 操作手順 (並べ替え・削除) | 列の行の `Move … up` / `Move … down` / `Remove …` をクリック。 |
| 入力項目・選択肢 | kind: `uuid` / `text` / `int` / `double` / `bool` / `date` / `timestamp` / `enum` / `json` |
| 操作結果・状態変化 | `column_1` のような名前で列が追加され、選択されて Inspector に Property が表示される。並べ替え・削除は即時保存。Physical Table も更新される。 |
| 他機能との関係 | 列の Property は [I-02](03-inspector.md#i-02-property-の編集と-save)。Raw Data の入力 Control は kind で決まる ([I-05](03-inspector.md#i-05-kind-別の入力-control))。 |
| 操作上の制約 | 列の行表示は label と kind が区切り無く連結されて見える (例 `Levelint`。[11 §1 #5](11-findings.md#1-不具合仕様不整合))。 |
| 設計資料 | DOC `App Editer.md` §8, §9, §39 Registry Editor Tab / `Editor UI.md` §10 |
| 実装 | SRC `browser/primitiveAppEditorRegistryEditor.ts`, `common/registryEditor.ts` |

---

## R-04 Enum の新規作成と値の追加

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 列挙値 (Enum) を定義する。enum 列の選択肢になる。 |
| UI配置 | Side Bar `Enum` グループの `+` (`New Enum`)。Registry Editor Tab の `Add Value`。 |
| 確認状況 | 確認済 |

![Enum](images/registry-enum.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `Enum` グループの `New Enum`。2. 開いた Tab で `Add Value` を必要な数だけクリック。3. 値の名前と表示ラベルは Inspector の `Value N` / `Value N label` で編集し Save。 |
| 操作結果・状態変化 | `enum_1` が作成され、値 `value_1`, `value_2` … が追加される。 |
| 他機能との関係 | Column の kind `enum` ([R-03](#r-03-column-の追加並べ替え削除))。Raw Data では select で選ぶ ([I-05](03-inspector.md#i-05-kind-別の入力-control))。 |
| 設計資料 | DOC `App Editer.md` §11 enum_registry |
| 実装 | SRC `common/enumRegistry.ts`, `browser/primitiveAppEditorRegistryEditor.ts` |

---

## R-05 Relation の新規作成と Join の追加

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Table 間の関係 (join) を定義する。 |
| UI配置 | Side Bar `Relation` グループの `+` (`New Relation`)。Registry Editor Tab の `Add Join` と各 join の `Move join … up/down` / `Remove join …`。 |
| 操作前提条件 | join できる列を持つ Table が 2 つ以上あること (無い場合 `A join needs a column of the main table and a table with columns to join.`)。 |
| 確認状況 | 確認済 |

![New Relation: select the main table](images/registry-new-relation-quickpick.png)

![Add Join: select the join table](images/registry-relation-join-quickpick.png)

![Add Join: select the relation type](images/registry-relation-type-quickpick.png)

![Relation](images/registry-relation.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `New Relation` をクリック。2. Quick Pick `New Relation: select the main table` で主 Table を選ぶ。3. Tab の `Add Join`。4. `Add Join: select the join table` → `Add Join: select the main table column` → join 先の列 → `Add Join: select the relation type` の順に選ぶ。 |
| 選択肢 | relation type: `inner` / `left` / `right` / `full` |
| 操作結果・状態変化 | join が `Enemy > HP = Team > Team ID (inner)` の形式で一覧される。 |
| 他機能との関係 | uuid 列の参照表示 (Raw Data で uuid 列が関連 Table の行ラベルの select になる)。 |
| 設計資料 | DOC `App Editer.md` §10 relation_registry |
| 実装 | SRC `common/relationRegistry.ts`, `browser/primitiveAppEditorRegistryEditor.ts`, `browser/primitiveAppEditorService.ts` |

---

## R-06 Renderer の新規作成

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Primitive Renderer Catalog の executor を使う表示定義を作る。 |
| UI配置 | Side Bar `Renderer` グループの `+` (`New Renderer`) |
| 確認状況 | 確認済 |

![New Renderer: select the Primitive Renderer Catalog executor](images/registry-new-renderer-quickpick.png)

![作成直後の Renderer](images/registry-new-renderer.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `New Renderer`。2. Quick Pick で executor を選ぶ。 |
| 選択肢 | executor と既定の inputs: `Gauge` (value: double) / `Sprite` (position_x, position_y, scale: double, visible: bool, asset: asset) / `Text` (value: text) |
| 操作結果・状態変化 | `text_1` / `sprite_1` のような名前で作成され、Registry Editor Tab に `Executor` と `Input` 一覧が表示される。 |
| 他機能との関係 | inputs の編集は [A-01](06-renderer-asset.md#a-01-renderer-editor)、Binding は [A-02](06-renderer-asset.md#a-02-renderer-binding)。 |
| 設計資料 | DOC `App Editer.md` §27 Renderer, §28 renderer_registry |
| 実装 | SRC `common/rendererPrimitive.ts`, `common/rendererRegistry.ts`, `browser/primitiveAppEditorService.ts` |

---

## R-07 Registry 定義の削除

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 定義を Project から削除する。 |
| UI配置 | Side Bar の定義ノードにホバーすると出る Delete (`Delete <Kind> <name>`) |
| 確認状況 | 確認済 |

![削除確認](images/registry-delete-confirm.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. ノードにマウスを乗せ、Delete アイコンをクリック。2. 確認ダイアログで `Delete`。 |
| 操作結果・状態変化 | ダイアログ文言: `Delete the Renderer 'text_1'?` / `The Registry definition is deleted from the project. A Table's physical table and Raw Data are dropped; a definition still referenced is not deleted.` 削除後、開いていた Tab は閉じずに `The definition no longer exists in the Registry.` を表示する。 |
| 操作上の制約 | **Table を削除すると Physical Table と Raw Data も削除される。** 参照されている定義は削除されない。 |
| 設計資料 | DOC `App Editer.md` §6 Registry Service / `Editor UI.md` §2 |
| 実装 | SRC `browser/primitiveAppEditorService.ts`, `common/registryService.ts` |

---

## R-08 同名定義の識別

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 表示名が同じ定義を UUID で区別して扱う。 |
| 確認状況 | 確認済 (fixture `registry-duplicate-name`: label がともに `Enemy` の 2 Table) |

![同名 Table の 2 つ目を選択](images/registry-duplicate-name.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 同名ノードのいずれかをクリック。 |
| 操作結果・状態変化 | クリックした方の定義 (列構成が異なる) が Tab と Inspector に表示される。 |
| 操作上の制約 | 表示上は区別できないため、列構成などで判別する。 |
| 設計資料 | DOC `App Editer.md` §7 UUID Identity / `Editor UI.md` §19 (Item Identity) |
| 実装 | SRC `common/registryIdentity.ts` |

---

## R-09 Function 定義 (function_registry)

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Function (executor を持つ振る舞い定義) を表示・選択する。 |
| UI配置 | Side Bar `Registry` > `Function`、`Functions` > `Function Registry` |
| 確認状況 | 一部未確認 |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | `Functions` > `Function Registry` のノードをクリックすると Function Graph Tab が開き、Inspector にその Function の Bindings が表示される (確認済)。`Registry` > `Function` ノードのクリック結果は未確認。 |
| 操作上の制約 | `Function` グループには `New` ボタンが無い。設計上 function_registry の登録 Authority は Function Scan だが (DOC `App Editer.md` §30)、実装の Function Scan は検証のみで登録しない。**GUI からも Project Open 時にも function_registry は作られない** ため、新規 Project では Function Binding を作れない。確認できた登録経路は開発ツールの fixture generator のみ ([11 §1 #4](11-findings.md#1-不具合仕様不整合))。 |
| 未確認 | 利用者が新規 Project に Function を登録する正規の手順 (AI / Repository 操作経由を含む)。 |
| 設計資料 | DOC `App Editer.md` §13–§17, §30 |
| 実装 | SRC `common/functionRegistry.ts`, `common/functionProgramScan.ts` |
