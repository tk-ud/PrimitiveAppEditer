# 3. Inspector (Registry Driven Inspector)

[← 索引](README.md)

Inspector は選択中の 1 件 (Registry 定義 / Column / Raw Data の行 / Binding / Asset / Deploy Template など) の Property を表示・編集する共通の編集面です。PAE の基本操作モデルは **Select → Inspect → Edit → Save / Delete** です。

略記: **DOC** = `docs/primitive-app-editor/`、**SRC** = `src/vs/workbench/contrib/primitiveAppEditor/`。

---

## I-01 Inspector の表示

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 選択した 1 件の Property を Registry の定義に基づいて表示する。 |
| UI配置 | Secondary Side Bar の `Inspector` タブ |
| 操作前提条件 | Side Bar / Tab / Data Grid / Debug Viewer で何かを選択していること。 |
| 確認状況 | 一部未確認。確認済: 選択による表示、最初の選択での Inspector 登録、未選択時の表示、`Open <名前>` ボタンの表示。未確認: `Open <名前>` ボタンのクリック結果、選択を素早く切り替えたときの挙動 |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | Side Bar のノード、Data Grid の行、Function Graph の Node / Edge、Debug Viewer の Entity などをクリックする。 |
| 操作結果・状態変化 | 起動後最初の選択で Inspector タブが Secondary Side Bar に追加され表示される。何も選ばれていないときは `Select an item to inspect it.` を表示する。見出しの下に Property、`Bindings` セクション (対象が Binding を持てる場合)、末尾に `Open <名前>` ボタンが並ぶ (【設計】対応する Tab を開く。クリックは未確認)。 |
| 他機能との関係 | 全編集機能の共通面。Binding の扱いは [F-01](05-function-binding-graph.md#f-01-binding-section)。 |
| 操作上の制約 | 一度に 1 件のみ。【設計】選択を素早く切り替えても、最新の選択に対応する内容だけを表示する (DOC `App Editer.md` §39 Views State Consistency)。 |
| 設計資料 | DOC `Editor UI.md` §2, §4 Registry Driven Inspector, §7 Inspector Layout |
| 実装 | SRC `browser/primitiveAppEditorInspectorSession.ts`, `browser/primitiveAppEditorInspectorProperties.ts`, `common/inspector.ts`, `common/inspectorProperty.ts`, `common/dynamicResolve.ts` |

---

## I-02 Property の編集と Save

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Property を変更し保存する。 |
| UI配置 | Inspector の各入力欄と、セクション下部の Save アイコン (`Save`) |
| 確認状況 | 一部未確認。確認済: Column の `Label` / `Name`、Table の `Name` / `Label` の変更と保存、Save の有効・無効。未確認: Kind の変更 (Raw Data の移行と拒否)、Enum の値の編集 |

![変更済み (Save が有効)](images/inspector-dirty.png)

![保存後](images/inspector-saved.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. 対象を選択。2. 入力欄を変更する (例: Column の `Label` を `Level (Lv)` に)。3. Save アイコンをクリック。 |
| 入力項目 | 対象により異なる。Table: `Name` / `Label`。Column: `Name` / `Label` / `Kind` (select) / `Enum` / `Not null` / `Writable` / `Searchable`。Enum: `Name` / `Label` / `Value N` / `Value N label`。Raw Data 行は [D-03](04-data.md#d-03-行の値編集)。 |
| 操作結果・状態変化 | 未保存の変更があると Save が有効になる (変更前と同じ値では有効にならない)。保存すると Side Bar / Tab の表示が更新され (例 `Level (Lv)`)、Save は無効に戻る。 |
| 操作上の制約 | 【設計】Column の Kind を変えると保存済み Raw Data を移行し、移行できない値があると変更は拒否される (Kind の Help 文言。実行は未確認)。Name は小文字 snake_case で、Table の name は他 Table と重複不可 ([名前の規則](02-registry.md#名前-name-と表示名-label-の規則))。Name 変更は同一性 (UUID) を保つ。Tab 見出しは更新されない ([11 §1 #2](11-findings.md#1-不具合仕様不整合))。 |
| 設計資料 | DOC `Editor UI.md` §4, §6 Component Editing Regulation, §8 Icon Button Regulation |
| 実装 | SRC `browser/primitiveAppEditorInspectorProperties.ts`, `common/registryDefinitionProperty.ts` |

---

## I-03 入力検証

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 不正な値を保存させない。 |
| 確認状況 | 一部未確認。確認済: 必須の Name を空にしたとき、int 列に `1.5` を入れたときの表示と Save 無効。未確認: not_null でない列を空にしたときの正規化 |

![Invalid](images/inspector-invalid.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 入力欄を不正な値にする (例: 必須の Name を空にする)。 |
| 操作結果・状態変化 | 欄の下に理由 (`A value is required.`、int 列に小数を入れた場合 `Not a valid int value.` など) が表示され、Save が無効になる。Save のツールチップは `Save (correct the invalid value first)`。 |
| 保存の拒否 (既存の Raw Data) | Column の `Not null` / `Kind` / `Unique` / `Enum` や Enum の `Value N` の変更は、保存済みの値が新しい定義に合わないと保存時に拒否される。欄の下に原因の Table · 行 · Column と値、満たさない条件が表示され (例 `Not saved: Employees · Aoi · Kana: null does not satisfy 'Not null'. The edited value is kept as an unsaved draft.`)、入力値は未保存の下書きとして残る。行は最初の空でない text 列の値で示し、それで区別できない場合は Data Grid での位置を `(row 3)` のように補う。`Unique` の拒否は行を特定せず、Column・重複値・件数を示す (例 `Employees · Name cannot be unique: "Sato" is held by 2 rows.`)。自動テストで確認済、実際の Workbench の画面では未確認。 |
| 操作上の制約 | 【設計】空入力は `not_null` に従って正規化される (DOC `Editor UI.md` §6)。not_null の列を空にすると拒否されることは確認済。 |
| 設計資料 | DOC `Editor UI.md` §6 |
| 実装 | SRC `common/editorControls.ts`, `common/registrySaveRejection.ts`, `browser/primitiveAppEditorInspectorProperties.ts` |

---

## I-04 Help / Tooltip

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Property の意味と制約を Editor 内で説明する。 |
| UI配置 | Property ラベル横の ⓘ ボタン、ラベルのツールチップ |
| 確認状況 | 確認済 |

![Help](images/inspector-help.png)

| 項目 | 内容 |
| --- | --- |
| 操作手順 | ⓘ をクリックすると詳細説明が開閉する。ラベルにマウスを乗せるとツールチップが出る。 |
| 表示例 | Name: ツールチップ `Human Identifier of the column.`、詳細 `The name may be shared by other definitions; the definition keeps its identity on rename.` / Label: `Human Display of the column; the name is shown when it is empty.` / Kind: `Semantic Type of the column.`、詳細 `Changing the kind migrates the stored Raw Data; a value that cannot be migrated rejects the change.` |
| 操作上の制約 | 詳細説明を持たない Property (Label / Writable / Searchable) でも ⓘ が表示され、開くと空の領域になる ([11 §1 #5](11-findings.md#1-不具合仕様不整合))。 |
| 設計資料 | DOC `Editor UI.md` §16 Explanation / Help |
| 実装 | SRC `common/registryDefinitionProperty.ts`, `browser/primitiveAppEditorInspectorProperties.ts` |

---

## I-05 Kind 別の入力 Control

Raw Data の行を選択したとき、列の kind ごとに次の Control が使われます (seeded-project の Player 行で確認)。

| kind | Control |
| --- | --- |
| text | テキスト入力 |
| int / double | 数値入力 |
| bool | チェックボックス。値が未入力の間は未確定 (indeterminate) の表示になり、下に `Not set` と `Set <列名> to false` ボタンが表示される。ボタンを1回押すと `false`、チェックボックスを操作すると `true` になる。表示しただけでは `false` は保存されない (Bundle `editor.bool-unset-state`。GUI 実機では未確認) |
| date | 日付入力 |
| timestamp | 日時入力 (datetime-local) |
| json | テキストエリア |
| enum | select (Enum 値のラベル、例 `Warrior` / `Mage`) |
| uuid (Relation 参照) | select (関連 Table の行ラベル、例 `Red` / `Blue`) |
| writable=false の列 | kind と同じ Control (入力・保存できる)。Tooltip と ⓘ の説明に `read-only at runtime` (Runtime では変更できない) が表示される (Bundle `editor.raw-data-runtime-readonly-authoring`。GUI 実機では未確認) |

| 項目 | 内容 |
| --- | --- |
| 設計資料 | DOC `Editor UI.md` §6 (Kind Dispatch) |
| 実装 | SRC `common/editorControls.ts`, `browser/primitiveAppEditorInspectorProperties.ts` |
| 確認状況 | 確認済 |
