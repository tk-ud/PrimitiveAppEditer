# 2. Registry

[← 索引](README.md)

Registry はアプリケーションのデータ構造と振る舞い・表示の定義 (Table / Column / Relation / Enum / Function / Renderer) を `project.sqlite` に保持する定義層です。定義の同一性は UUID です。

### 名前 (name) と表示名 (label) の規則

| 対象 | label (Human Display) | name (Human Identifier) |
| --- | --- | --- |
| 共通 | 重複可。UI の表示に使われ、空なら name が表示される | Rename しても UUID (同一性) は変わらない |
| Table | 重複可 | 【設計】Physical Table 名の元になる。小文字 snake_case (`^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$`) に限られ、同じ Physical Table に解決される name (= 他 Table と同じ name) は RegistryService が拒否する。**同名に見える Table は label で表す** (例: fixture `registry-duplicate-name` は name `enemy` / `enemy_2`、label はともに `Enemy`) |
| Column | 重複可 | 【設計】Physical Column 名になる。小文字 snake_case に限られ、同じ Table 内での重複と行識別列名は拒否される |
| Enum / Relation / Renderer | 重複可 | 【設計】registry の契約上 name の一意性は要求されていない (Enum の値 `value` は Enum 内で一意) |

根拠: DOC `App Editer.md` §6 Registry Service, §7 UUID Identity, §9 Physical Table Expansion / `GUI Debug Tool.md` §17 (registry-duplicate-name) / SRC `common/projectSqlite.ts` (identifier pattern), `common/registryPhysicalExpansion.ts` (Schema / Column Validate), `common/tableRegistry.ts` / `common/enumRegistry.ts` (name uniqueness は契約外)。

実機で確認した範囲: 小文字 snake_case の name (`enemy`, `hp`, `hp_label`, `level`) への変更が保存できること、空の name が `A value is required.` で拒否されること、label が同じ Table を UUID で区別して選べること ([R-08](#r-08-同名定義の識別))。規則に反する name (大文字・重複) を入力したときの GUI 上の表示は **未確認**。

本章は定義の **作成・構造編集・削除** を扱います。1 件の Property (name / label / kind / not_null など) の編集は [3. Inspector](03-inspector.md) で行います。

略記: 設計資料 `docs/primitive-app-editor/` = **DOC**、実装 `src/vs/workbench/contrib/primitiveAppEditor/` = **SRC**。

---

## R-01 Registry View と定義の選択

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Registry 定義を一覧し、選択した定義を Inspector に表示、Registry Editor Tab で開く。 |
| UI配置 | Activity Bar `Registry` → Side Bar。Tab: Registry Editor。Inspector。 |
| 操作前提条件 | `Project: Ready` |
| 確認状況 | 一部未確認。確認済: Table / Column / Relation / Enum / Renderer ノードの選択と表示。未確認: `Registry` > `Function` ノードのクリック結果 |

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
| 確認状況 | 一部未確認。確認済: 作成、Inspector での name `enemy` / label `Enemy` への変更と保存。未確認: name 規則に反する入力時の表示 |

![New ボタン (ホバー時のみ表示)](images/registry-new-hover.png)

![作成直後の Table](images/registry-new-table.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `Table` グループ行にマウスを乗せる。2. 表示された `+` (`New Table`) をクリック。 |
| 入力項目 | なし。作成後に Inspector の `Name` (小文字 snake_case、他 Table と重複不可) と `Label` (自由、重複可) で名前を付ける ([名前の規則](#名前-name-と表示名-label-の規則))。 |
| 操作結果・状態変化 | `table_1` のような名前で即時作成・保存され、選択状態になり、Registry Editor Tab (`Schema: items`) が開く。Inspector には `Name` / `Label` が表示される。 |
| 他機能との関係 | 作成した Table は Data View の Physical Table / Raw Data に現れる ([D-01](04-data.md#d-01-physical-table-の表示))。 |
| 操作上の制約 | 他 Table と同じ見た目の名前にしたい場合は label を使う (name は重複不可)。Inspector で Name / Label を変更しても、**開いている Tab の見出し・ウィンドウタイトルは旧名のまま** (Tab 本文は新名) ([11 §1 #2](11-findings.md#1-不具合仕様不整合))。 |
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
| 列の行表示 | 表示名と、kind・属性 (`not null` / `unique` / `read only`) を間隔を空けて別々に表示する (例 `Level` と `int`。Bundle `editor.registry-editor-column-display`。GUI 実機では未確認。上の画像は変更前の表示)。 |
| 設計資料 | DOC `App Editer.md` §8, §9, §39 Registry Editor Tab / `Editor UI.md` §10 |
| 実装 | SRC `browser/primitiveAppEditorRegistryEditor.ts`, `common/registryEditor.ts` |

---

## R-04 Enum の新規作成と値の追加

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 列挙値 (Enum) を定義する。enum 列の選択肢になる。 |
| UI配置 | Side Bar `Enum` グループの `+` (`New Enum`)。Registry Editor Tab の `Add Value`。 |
| 確認状況 | 一部未確認。確認済: New Enum、Add Value、Inspector に `Value N` / `Value N label` が表示されること。未確認: Value / label を編集して保存する操作 |

![Enum](images/registry-enum.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `Enum` グループの `New Enum`。2. 開いた Tab で `Add Value` を必要な数だけクリック。3. 値の名前と表示ラベルは Inspector の `Value N` / `Value N label` 欄に表示される (編集・保存は未確認)。 |
| 操作結果・状態変化 | `enum_1` が作成され、値 `value_1`, `value_2` … が追加される。 |
| 値の操作の拒否 | 値の追加・削除・並べ替えが拒否されると、値一覧のすぐ下に理由が表示され、値一覧は保存済みのまま変わらない。使用中の値の削除では原因の Table · 行 · Column と値を示す (例 `The change was not saved: Employees · Aoi · Grade: "junior" (enum) is not a value of enum 'Rank'.`)。同じ文言が Bottom Panel の Diagnostics にも出る。次の値の操作が成功すると消える。自動テストで確認済、実際の Workbench の画面では未確認。 |
| 他機能との関係 | Column の kind `enum` ([R-03](#r-03-column-の追加並べ替え削除))。Raw Data では select で選ぶ ([I-05](03-inspector.md#i-05-kind-別の入力-control))。 |
| 設計資料 | DOC `App Editer.md` §11 enum_registry |
| 実装 | SRC `common/enumRegistry.ts`, `browser/primitiveAppEditorRegistryEditor.ts` |

---

## R-05 Relation の新規作成と Join の追加

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Table 間の関係 (join) を定義する。 |
| UI配置 | Side Bar `Relation` グループの `+` (`New Relation`)。Registry Editor Tab の `Add Join` と各 join の `Move join … up/down` / `Remove join …`。 |
| 操作前提条件 | join できる列を持つ Table が 2 つ以上あること。【設計】満たさない場合のメッセージは `A join needs a column of the main table and a table with columns to join.` (実装の文字列)。 |
| 確認状況 | 一部未確認。確認済: New Relation、Add Join (4 段階の Quick Pick) と一覧表示。未確認: join の `Move join … up/down` / `Remove join …` の実行、前提条件を満たさないときのメッセージ表示 |

![New Relation: select the main table](images/registry-new-relation-quickpick.png)

![Add Join: select the join table](images/registry-relation-join-quickpick.png)

![Add Join: select the relation type](images/registry-relation-type-quickpick.png)

![Relation](images/registry-relation.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `New Relation` をクリック。2. Quick Pick `New Relation: select the main table` で主 Table を選ぶ。3. Tab の `Add Join`。4. `Add Join: select the join table` → `Add Join: select the main table column` → join 先の列 → `Add Join: select the relation type` の順に選ぶ。 |
| 選択肢 | relation type: `inner` / `left` / `right` / `full` |
| 操作結果・状態変化 | join が `Enemy > HP = Team > Team ID (inner)` の形式で一覧される。 |
| 他機能との関係 | seeded-project (relation player → team を持つ) では、Player の uuid 列 Team が Team の行ラベル (`Red` / `Blue`) の select として表示された ([I-05](03-inspector.md#i-05-kind-別の入力-control))。Relation の追加・変更がこの表示にどう反映されるかは未確認。 |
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
| 確認状況 | 一部未確認。確認済: Renderer `text_1` の削除 (確認ダイアログ → 削除 → Tab の表示)。未確認: Table / Enum / Relation 定義の削除の実行、参照中の定義の削除拒否 |

![削除確認](images/registry-delete-confirm.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. ノードにマウスを乗せ、Delete アイコンをクリック。2. 確認ダイアログで `Delete`。 |
| 操作結果・状態変化 | ダイアログ文言: `Delete the Renderer 'text_1'?` / `The Registry definition is deleted from the project. A Table's physical table and Raw Data are dropped; a definition still referenced is not deleted.` 削除後、開いていた Tab は閉じずに `The definition no longer exists in the Registry.` を表示する。 |
| 操作上の制約 | 確認ダイアログの文言どおり、**Table を削除すると Physical Table と Raw Data も削除され**、参照されている定義は削除されない (いずれも実行は未確認)。 |
| 設計資料 | DOC `App Editer.md` §6 Registry Service / `Editor UI.md` §2 |
| 実装 | SRC `browser/primitiveAppEditorService.ts`, `common/registryService.ts` |

---

## R-08 同名定義の識別

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 表示名 (label) が同じ定義を UUID で区別して扱う。 |
| 確認状況 | 一部未確認。確認済: fixture `registry-duplicate-name` (label がともに `Enemy`、name は `enemy` / `enemy_2` の 2 Table) で、選択した方の定義が Tab / Inspector に表示されること。【設計】name の重複拒否 (GUI 上の表示は未確認) |

![同名 Table の 2 つ目を選択](images/registry-duplicate-name.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 同名ノードのいずれかをクリック。 |
| 操作結果・状態変化 | クリックした方の定義 (列構成が異なる) が Tab と Inspector に表示される。 |
| 操作上の制約 | 同名に見える定義は label の重複で作る。Table の name は重複できない ([名前の規則](#名前-name-と表示名-label-の規則))。Side Bar 上は区別できないため、列構成などで判別する。 |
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
| 操作上の制約 | `Function` グループには `New` ボタンが無い (GUI では作成しない)。function_registry の登録 Authority は Function Scan で、`functions/**/*.function.json` の Function Definition Declaration を Project Open 時と Declaration の変更検知時に登録する。手順は [C-02](12-application-code.md#c-02-function-definition-declaration) (【契約テスト】。以前の「登録経路が無い」不具合は解決済み: [11 §1 #4](11-findings.md#1-不具合仕様不整合))。 |
| 未確認 | Declaration で登録した Function が Side Bar に表示されるまでの実機 GUI 操作。 |
| 設計資料 | DOC `App Editer.md` §13–§17, §30 |
| 実装 | SRC `common/functionRegistry.ts`, `common/functionProgramScan.ts` |

---

## R-10 Registry JSON Import

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Working Directory の JSON file に書いた Registry 定義 (enum_registry / table_registry / relation_registry の entry) を一括で追加登録する。手入力 ([R-02](#r-02-table-の新規作成)〜[R-05](#r-05-relation-の新規作成と-join-の追加)) と並ぶ入口で、手入力の経路はそのまま使える。 |
| UI配置 | Explorer (Code OSS 標準) で `.json` file を右クリックした Context Menu `Import into Registry` (`.json` 以外の file・フォルダには表示されない)。Command Palette `Primitive App Editor: Import Registry JSON` (Explorer で選択中の `.json` file、無ければ Active Editor の `.json` file が対象。対象が無いと表示されない)。OS の file dialog は使わない。 |
| 操作前提条件 | `Project: Ready`。Project 未 Open / Ready 前は両方の入口が disabled。対象 file は Project Working Directory 内の `.json` file に限る。 |
| 確認状況 | 🧪【契約テスト】。入口の表示条件・確認 Dialog・成功 / 拒否・全件 ROLLBACK・同じ file の再 Import 拒否・通知文言は自動テストで確認済。実機 GUI では操作していない (スクリーンショットなし)。 |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Working Directory に Import 用の `.json` file を作る (書式は下記)。2. Explorer でその file を右クリック → `Import into Registry`。または file を選択 / Editor で開いた状態で Command Palette `Primitive App Editor: Import Registry JSON`。3. 確認 Dialog `Import <相対 path> into the Registry?` (詳細 `Tables: N, Enums: N, Relations: N. …`) で `Import`。Cancel すると何も変更されない。 |
| 入力項目 | JSON file (下記の書式)。Dialog 以外の入力は無い。 |
| 操作結果・状態変化 (成功) | 1 つの Registry Service transaction で enum → table → relation の順に登録し、Table の Physical Table を作る (Raw Data は空)。Notification `Imported <相対 path> into the Registry: N Tables (name, …), N Enums (…), N Relations (…).` が出て、同じ文言が Bottom Panel の Diagnostics にも出る。登録した定義は Side Bar `Registry` に表示され、最初の Table が選択される。index は既存の末尾から file 内の順に採番、created_at は登録時刻。 |
| 操作結果・状態変化 (拒否) | **全件か無しか。** 1 つでも不正があれば ROLLBACK し、Registry・Physical Table・Raw Data を一切変更しない (部分登録しない)。Error Notification `Registry JSON Import of <相対 path> was rejected; the Registry was not changed. <位置>: <理由> / …` に、file 内の位置 (例 `table_registry[1].columns[2].kind`) と理由を先頭から最大 10 件表示する (11 件目以降は `(+N more)`)。全件は Diagnostics に出る。理由・結果の文言に UUID は出ない (参照先は name で表示)。 |
| 他機能との関係 | 登録後の定義は手入力と同じ: 構造編集は [R-03](#r-03-column-の追加並べ替え削除)〜[R-05](#r-05-relation-の新規作成と-join-の追加)、Property は [I-02](03-inspector.md#i-02-property-の編集と-save)、Raw Data の入力は [D-01](04-data.md#d-01-physical-table-の表示)。Function / Renderer は対象外 (Function は [C-02](12-application-code.md#c-02-function-definition-declaration)、Renderer は [R-06](#r-06-renderer-の新規作成))。 |
| 操作上の制約 | **JSON は入力であって正本 (Authority) ではない。** 登録後の正本は Registry (`project.sqlite`) で、Import した file は参照も同期もされない (file を編集・削除しても Registry は変わらない。変更は Registry Editor / Inspector で行う)。**Import は追加だけ**: 既存定義の更新・置換はしない。同じ file をもう一度 Import すると uuid が既存 Registry と重なるため拒否される (uuid を書いていない entry は Physical Table 名の衝突などで Registry Validate が拒否する)。 |
| 設計資料 | DOC `App Editer.md` §6 Registry JSON Import, §7 UUID Identity, §8 table_registry, §10 relation_registry, §11 enum_registry / `Editor UI.md` §9 Registry JSON Import, §19 UI Marker Regulation |
| 実装 | SRC `common/registryJsonImport.ts` (書式・UUID・参照の検査、通知文言), `browser/primitiveAppEditorRegistryImport.ts` (Context Menu / Command Palette), `browser/primitiveAppEditorService.ts` (`importRegistryJson`: 確認 Dialog・Selection), `common/registryService.ts` (`importRegistry`: transaction) |
| 自動テスト | SRC `test/common/registryJsonImport.test.ts` (書式・参照・UUID・通知文言・対象 file), `test/node/registryJsonImport.test.ts` (project.sqlite での登録・ROLLBACK・再 Import 拒否・Registry Validate の理由・確認 Dialog), `test/browser/primitiveAppEditorRegistryImport.test.ts` (入口の表示条件と Project Ready 前の disabled) |

### 書式 (format `primitive-app-editor.registry`、version 1)

| 規則 | 内容 |
| --- | --- |
| 全体 | UTF-8 の JSON object。`format` (`"primitive-app-editor.registry"`) と `version` (`1`) は必須。 |
| 配列 | `enum_registry` / `table_registry` / `relation_registry` は省略可 (省略 = 空)。3 つとも空なら拒否 (登録対象なし)。 |
| entry の field | `App Editer.md` §11 (enum)、§8 (table / column)、§10 (relation) と同じ field 名と型。enum: `uuid` `name` `label` `values` (`value` / `label`) `group_tags`。table: `uuid` `schema` `name` `label` `columns`。column: `uuid` `name` `label` `kind` `not_null` `unique` `writable` `searchable` `enum` `element_kind`。relation: `uuid` `name` `label` `main_table` `relations` (`join_table` / `main_column` / `join_column` (`column_uuid` または `row_identity`) / `relation_type`)。 |
| 指定できない key | `index` / `created_at` (登録時に決まる)。未知の key、型違い、同じ object 内の重複 key。`function_registry` / `renderer_registry` / Binding / Raw Data の key。いずれも拒否。 |
| uuid | 各 entry / column の `uuid` は省略可 (省略すると Registry が生成、書けばその値を保持)。file 内で重複する uuid、既存 Registry と同じ uuid は拒否。 |
| 参照 | column の `enum`、relation の `main_table` / `join_table` / `column_uuid` は **uuid で書く**。参照される entry / column には uuid を書く。参照先は同じ file 内または既存 Registry の entry。解決できない参照は拒否。 |
| 検証 | name 規則 ([名前の規則](#名前-name-と表示名-label-の規則))、Physical Table 名の衝突、kind / enum / Relation の規則は手入力と同じ Registry Validate で、既存 Registry と合わせて検証する (Import 専用の規則は無い)。 |

最小の例 (Enum 1 件、Table 2 件 (order は Enum を使う列を持つ)、order の `customer_id` 列と customer の行識別列を結ぶ Relation 1 件)。uuid は参照される entry / column にだけ書いている。

```json
{
  "format": "primitive-app-editor.registry",
  "version": 1,
  "enum_registry": [
    { "uuid": "00000000-0000-4000-8000-0000000000e1", "name": "status", "label": "Status", "values": [ { "value": "open", "label": "Open" }, { "value": "closed" } ] }
  ],
  "table_registry": [
    { "uuid": "00000000-0000-4000-8000-0000000000a1", "schema": "items", "name": "order", "label": "Order", "columns": [
      { "uuid": "00000000-0000-4000-8000-0000000000c1", "name": "customer_id", "kind": "uuid", "not_null": false, "writable": true, "searchable": false },
      { "name": "status", "kind": "enum", "enum": "00000000-0000-4000-8000-0000000000e1", "not_null": true, "writable": true, "searchable": false }
    ] },
    { "uuid": "00000000-0000-4000-8000-0000000000a2", "schema": "items", "name": "customer", "columns": [
      { "name": "code", "kind": "text", "unique": true, "not_null": false, "writable": true, "searchable": true }
    ] }
  ],
  "relation_registry": [
    { "name": "order_customer", "main_table": "00000000-0000-4000-8000-0000000000a1", "relations": [
      { "join_table": "00000000-0000-4000-8000-0000000000a2", "main_column": { "column_uuid": "00000000-0000-4000-8000-0000000000c1" }, "join_column": { "row_identity": true }, "relation_type": "left" }
    ] }
  ]
}
```

この file を Import すると Notification は `Imported <path> into the Registry: 2 Tables (order, customer), 1 Enum (status), 1 Relation (order_customer).` となる。続けて同じ file を Import すると `enum_registry[0].uuid` / `table_registry[0].uuid` などが「既に Registry で使われている uuid」として拒否され、Registry は変わらない。
