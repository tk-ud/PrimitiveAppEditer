# 4. Data (Physical Table / Raw Data)

[← 索引](README.md)

Data View は Table 定義から展開された Physical Table の構造と、その Raw Data (行の値) を扱います。Raw Data は `project.sqlite` に保存される Authoring Data で、Build の Seed Data の元になります。

略記: **DOC** = `docs/primitive-app-editor/`、**SRC** = `src/vs/workbench/contrib/primitiveAppEditor/`。

---

## D-01 Physical Table の表示

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Table 定義が展開された物理表の列構成を読み取り専用で示す。 |
| UI配置 | Activity Bar `Data` > `Physical Table` > Table (列数表示) |
| 確認状況 | 確認済 |

![Physical Table](images/data-physical-table.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | `Physical Table` の Table ノードをクリック。 |
| 操作結果・状態変化 | Tab に `Schema: items` と各列の label / kind / 制約 (`text · not null`、`text · read only` など) が表示される。Inspector には Table の Name / Label。 |
| 操作上の制約 | 表示のみ。構造の変更は Registry Editor で行う ([R-03](02-registry.md#r-03-column-の追加並べ替え削除))。 |
| 設計資料 | DOC `App Editer.md` §9 Physical Table Expansion |
| 実装 | SRC `common/registryPhysicalExpansion.ts`, `common/dataEditor.ts` |

---

## D-02 Raw Data の Data Grid

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Table の Raw Data を一覧し、行の選択・追加・削除の起点にする。 |
| UI配置 | Activity Bar `Data` > `Raw Data` > Table → Data Grid Tab |
| 確認状況 | 一部未確認。確認済: 一覧表示、enum / uuid 参照のラベル表示、`Add Row` と行削除アイコン。未確認: `Unresolved value` 表示 |

![Data Grid](images/data-grid.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | `Raw Data` の Table ノードをクリック。 |
| 操作結果・状態変化 | 列見出し (label) と行が表示される。enum は値のラベル (`Warrior`)、uuid 参照は関連行のラベル (`Red`) で表示される。参照先が解決できない値は `Unresolved value` と表示される実装がある (実機では未確認)。Grid の上に `Add Row`、各行に行アクション (削除) がある。 |
| 操作上の制約 | **セル値は表示専用** で、Grid 上で直接編集しない ([D-03](#d-03-行の値編集))。**json 列が `[object Object]` と表示される** 不具合がある ([11 §1 #1](11-findings.md#1-不具合仕様不整合))。 |
| 設計資料 | DOC `App Editer.md` §12 Raw Data, §39 Data Editor Tab / `Editor UI.md` §6, §10 |
| 実装 | SRC `browser/primitiveAppEditorDataGrid.ts`, `common/dataEditor.ts`, `common/rawData.ts` |

---

## D-03 行の値編集

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 1 行の値を変更し保存する。 |
| UI配置 | Data Grid の行をクリック → Inspector |
| 確認状況 | 確認済 |

![行を選択](images/data-row-selected.png)

![変更済み](images/data-row-dirty.png)

![不正な値](images/data-row-invalid.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Data Grid の行をクリック。2. Inspector で値を変更 (Control は [I-05](03-inspector.md#i-05-kind-別の入力-control))。3. Save。 |
| 操作結果・状態変化 | 保存すると Data Grid に反映される (例 Alice の Level が 1 → 13)。Inspector 下部にはその行の `Bindings` (例 `linear → Player > Fatigue`、`gauge`) が表示される。 |
| 操作上の制約 | 不正値 (例 int 列に `1.5`) は `Not a valid int value.` で Save 不可。writable=false の列も入力・保存できる (Runtime では変更できない列であることを Tooltip と ⓘ の説明に表示。Bundle `editor.raw-data-runtime-readonly-authoring`。GUI 実機では未確認)。 |
| 設計資料 | DOC `Editor UI.md` §4, §6 |
| 実装 | SRC `common/rawData.ts`, `browser/primitiveAppEditorInspectorProperties.ts` |

---

## D-04 行の追加

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Raw Data に行を追加する。 |
| UI配置 | Data Grid の `Add Row` → Inspector の `Save Row` |
| 確認状況 | 確認済 |

![未保存の新規行](images/data-add-row-draft.png)

![追加後](images/data-row-inserted.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. `Add Row` をクリック。2. Inspector に `New <Table> row` / `Unsaved: Save adds the row` が表示されるので値を入力。3. `Save Row`。 |
| 操作結果・状態変化 | **`Add Row` だけでは行は作られない (未保存の下書き)。** `Save Row` で初めて INSERT され Data Grid に行が増え、その行が選択される。 |
| 操作上の制約 | not_null の列が空の間は `A value is required.` で `Save Row` が無効 (`Save Row (correct the invalid value first)`)。 |
| 設計資料 | DOC `Editor UI.md` §6 / `App Editer.md` §12 |
| 実装 | SRC `browser/primitiveAppEditorDataGrid.ts`, `common/dataEditor.ts` |

---

## D-05 行の削除

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Raw Data の行を削除する。 |
| UI配置 | Data Grid の行アクション (`Delete Row N`) |
| 確認状況 | 確認済 |

![行削除の確認](images/data-delete-row-confirm.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. 行の削除アイコンをクリック。2. 確認ダイアログで `Delete`。 |
| 操作結果・状態変化 | 文言: `Delete the row 'Row 4' of 'Player'?` / `The Raw Data row is deleted from the project. The table definition is not changed.` 削除後 Grid から消える。 |
| 操作上の制約 | Table 定義は変わらない。 |
| 設計資料 | DOC `App Editer.md` §12 |
| 実装 | SRC `browser/primitiveAppEditorDataGrid.ts` |
