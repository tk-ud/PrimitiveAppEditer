# Editor UI Regulation

## 1. Scope

この資料はApp Editor UIの操作、配置、編集規約を定義する。

```text
App Editer.md
  = Architecture / Authority / Boundary

Editor UI.md
  = Interaction / Placement / Editing Regulation
```

UIは第二のApplication Authorityにならない。

```text
Registry / Raw Data / Binding
  = Authoring Authority

Editor UI
  = Selection / Presentation / Mutation Interface
```

---

## 2. Core Interaction Model

主要なAuthoring Flowは選択と明示的な保存を基本とする。

```text
Select
  -> Inspect
  -> Save or Delete
```

既存値の編集は以下を基本とする。

```text
Select
  -> Component
  -> Edit
  -> Save
```

Primary UI Actionは小さく、明示的で、決定的な操作を基本とする。

Property EditorはBlender等の高密度なProperty Surfaceに近いcompactな構成を基本とする。ただし、表示密度はField / ActionのSemanticsへの説明経路を省略する理由にならない。

---

## 3. Workbench Placement

App Editorは独自Desktop Layoutを再実装せず、VS Code / Code - OSS既存Workbench領域を利用する。

```text
Main Window
├─ Activity Bar
├─ Primary Side Bar
├─ Editor Area
├─ Secondary Side Bar
├─ Bottom Panel
└─ Status Bar
```

標準配置：

```text
Activity Bar
  = App EditorのTop-level Navigation

Primary Side Bar
  = Tree / List / Registry / Data / Asset / Function Navigation

Editor Area
  = Code Editor / Data Grid / Function Graph / Renderer Editor /
    Asset Editor / Component Editor / Debug Viewer

Secondary Side Bar
  = Registry Driven Inspector

Bottom Panel
  = Console / Build Log / Runtime State / Event Log /
    Function Output / Diagnostics

Status Bar
  = Project / Runtime / Build Status
```

各Surfaceは責務に応じて配置する。

```text
Navigate / Select
  -> Primary Side Bar

Inspect / Compose
  -> Secondary Side Bar

Edit Structure / Detailed Content
  -> Editor Area

Observe Logs / Diagnostics
  -> Bottom Panel
```

Registry Driven Inspectorは画面幅が許す場合、Active Editor Areaの右側に表示し、Workbench標準のresize / collapse挙動を利用する。

### Status Bar Status

Status BarのProject / Runtime / Build Statusは、それぞれ独立したStatus Bar entryとして以下の状態を表示する。

```text
Project = Opening / Ready / Incomplete / Failed  (既存。workbench.integration)
Runtime = Stopped / Running / Paused             (Debug Viewer PreviewのRuntime Loop状態)
Build   = Not Built / Invalid / Exported / Failed (Build Validation / Build / Export Action結果)
```

Status Bar entryは状態表示のみとし、Authoring Controlを持たない。表示状態はRuntime / Build結果のprojectionであり、Runtime / Build Authorityではない。

### Workbench Interaction Convention

App Editor固有挙動が不要な場合は、既存Workbenchの一般的なInteraction Conventionを再利用する。

---

## 4. Registry Driven Inspector

Inspector概念は1つだけとする。

```text
Registry Driven Inspector
  = Inspector
```

`Binding Inspector`を別Surfaceまたは第二Inspector実装として作らない。

Binding AuthoringはRegistry Driven Inspectorの責務の一部とする。

```text
Selection
    |
    v
UUID Resolve
    |
    v
Registry Resolve
    |
    v
Kind / Selection Dispatch
    |
    v
Registry Driven Inspector
    |
    +--> Properties Section
    +--> Binding Section
    +--> Navigation / Open Action
```

Inspectorは選択対象の主要Composition Surfaceとする。

```text
Inspector
  = Selection / Binding / Property Presentation / Navigation

Registry
  = Definition Authority

Binding
  = Concrete Composition Data
```

InspectorはUUID Identityを人間が読める`name / label`へ解決して表示する。

```text
Storage
  = UUID

Primary UI
  = name / label
```

UUIDをPrimary Human-facing Controlとして扱わない。

### Empty Selection

有効なSelectionが存在しない場合、Inspectorはempty / neutral stateを表示し、stale UI stateからMutation Targetを推測しない。

```text
No Selection
  -> No Mutation Target
```

---

## 5. Binding Section

Bindingの作成と削除はRegistry Driven Inspector内のBinding Sectionで行う。

基本操作：

```text
Select Candidate
   |
   v
Save
   |
   v
INSERT Binding
```

```text
Existing Binding
   |
   v
Delete
   |
   v
DELETE Binding
```

Binding Authoringの主要責務：

```text
SELECT
INSERT
DELETE
```

例：

```text
Function Binding
Renderer Binding
```

利用可能なBinding Kindは`App Editer.md`で定義済みのPersistent Modelから決定する。Raw DataはPhysical Table Rowとして編集し、Relationは`relation_registry`のLogical Definitionとして編集する。それらを未定義のBinding Kindとして扱わない。

Binding Controlを別Panel、別Tab、別Inspectorとして重複実装しない。

---

## 6. Component Editing Regulation

### Component Dispatch

詳細値は選択されたDefinition / Binding Kindに対応するComponentで編集する。

```text
Existing Binding / Data
        |
        v
Registry Resolve
        |
        v
Kind Dispatch
        |
        v
Editor Component
        |
        v
Edit Value
        |
        v
Save
        |
        v
UPDATE
```

Componentの主要責務：

```text
SELECT
UPDATE
```

例：

```text
text
  -> text field

number
  -> number field

bool
  -> checkbox

enum
  -> select

json
  -> json editor

array
  -> array editor (要素の追加・削除・並べ替え、要素ごとに element_kind のComponent)

date
  -> date picker (YYYY-MM-DD、タイムゾーン変換なし)

timestamp
  -> datetime picker (§6 Date / Timestamp Input)

relation / uuid
  -> resolved select   (列を main_column とする Relation あり。選択肢は関連行の name / label)
  -> uuid field        (Relation なし。UUID形式の直接入力)
```

`uuid`列のComponentはRelationの定義状態から動的に決定する (App Editer.md §25 Kind Dispatch)。Relationの追加・削除後に再描画したInspector / Data Gridは新しい定義状態のComponent / 表示を使う。行自身のRow Identity (App Editer.md §7 Row Identity) は自動生成し、入力Controlを表示しない。

小さなscalar propertyはRegistry-driven ComponentとしてInspector内で直接編集してよい。

詳細、構造、Graph、Grid、Code、Canvas等、広いSurfaceを必要とする編集はEditor Areaへ開く。

```text
Inspector
  = Compact Property / Binding Editing

Editor Area
  = Detailed / Structural Component Editing
```

Registry-driven dispatchで表現可能な値をTable固有Hardcoded Formとして重複実装しない。

### Edit Value Commit

InspectorのProperties Section (Raw Data行 / Registry定義のproperty Component、array editorの要素Componentを含む) は、Controlへの入力ごとにEdit Valueを確定する。Controlからfocusを外す操作 (blur / Tab) をSaveの前提にしない。

```text
Control input (DOM input event)  -> Edit Value -> Validation (§6 Inline Validation) -> Save enabled / disabled
Control change (DOM change event) -> Edit Value (同じ処理。入力ごとに確定済みの値と同一)

focus中のControlに入力
  -> 入力直後にSaveの有効 / 無効が確定する
  -> Controlへfocusを保持したまま、Save Icon Button (§8) を1回pointer clickすると、その時点の入力値を保存する
  != Save disabledのままclickを受け付けない (Step 6 F-15)
```

- 入力途中の値 (int列の `-` 等) も既存Validationで判定し、invalidならInline MessageとSave disabledで示す。Validation規則は追加しない。
- 入力ごとの確定はProperties Sectionを再描画しない (Controlのfocus・caret位置を維持する)。
- Function Binding component (§11) / Binding Section (§5) は編集ごとにInspectorを再描画するため対象外とし、Control changeでEdit Valueを確定する (既存)。

### Empty Value

Edit Valueの空入力の意味はRegistry Columnの `not_null` で決める。Componentごとに独自に決めない。

```text
not_null = false
  空入力 -> absent (null)
  text field の空文字も absent (null) とし、'' を保存値にしない

not_null = true
  text field の空文字 -> '' (値)
  text field 以外の空入力 -> absent (null) -> Validationで "A value is required."
```

- dirty判定は、空入力をこの規則で正規化した値と保存値を比較して行う。nullable text列で保存値が `null` のとき、一度編集してから空に戻しても dirty にならず、Save対象にもならない。
- nullable text列の値を空にする操作は、値の削除 (absent) である。Inspectorから `''` は保存しない。help Icon Buttonの説明 "The value may be cleared (absent)." はこの規則と一致させる。
- 保存済みRaw Dataに `''` があってもRegistry Validationでは有効な値とし、表示だけでは変更しない。
- この規則は、部品単位だけでなく、Inspector viewの配線を通しても検証する。対象は次のとおり。
  - Control input / change -> Edit Value (§6 Edit Value Commit)
  - open project database単位でのInspector保持
  - 再描画後もdraftが維持されること
  - Selection変更でdraftが破棄され、再描画されること

### Unset Bool

bool列のCheckboxは、値が未入力 (absent / null) の状態と明示的な`false`を区別する。Raw Data行 / Row Draftのbool列に適用する (`not_null`に関わらない)。

```text
未入力 (absent / null)
  = Checkbox は indeterminate (未確定) で表示し、近傍に未入力であることを text で示す
  = 未入力の間だけ、Checkbox の近傍に「false に設定する」Icon Button (§8) を表示する
      実行 -> Edit Value = false を明示値として確定する (1回の操作)
  = Checkbox を操作 -> Edit Value = true
  = 表示だけで false を保存しない。false を自動補完しない

false / true
  = 通常の unchecked / checked。未入力の表示と Icon Button は表示しない

Validation / Save
  = 規則は変更しない。not_null の列は未入力なら "A value is required." で Save disabled、false は有効な値
  = 確定後も Properties Section を再描画せず、keyboard の操作を続けられる (Icon Button が消える場合は Checkbox へ focus を移す)
```

- 状態は`data-pae-state` (`unset` / `true` / `false`) で表す (§19)。
- array editorの要素 (App Editer.md §8 Array。要素のnullを持たない)、Registry定義のproperty、Function Bindingのconstructor値 (§11。absentは既定値を表示する) は対象外とし、変更しない。

### Inline Validation

Inspectorの値検証結果は、対象Controlの近傍に表示する。Validationの規則はRegistry / Registry Service / Raw Data Validationが既に定義する規則を使い、UIは独自の規則・Authorityを持たない。

```text
入力 (Edit Value)
   |
   v
既存Validation (Kind / not_null / Enum / UUID形式 / unique / Registry name規則 / Physical名の衝突 等)
   |
   +-- invalid -> 対象Controlに Inline Message + invalid state、Save disabled
   |
   +-- valid   -> Save可能
```

- Registry定義 (Table / Column / Enum / Relation / Renderer) のname等、Registry ServiceのSave時Validationでrejectされる規則は、Save前に同じ規則で検証して対象ControlへInline Messageを表示する。Save前に判定できない規則でSaveがrejectされた場合も、reject理由を対象Control近傍に利用者向けの文言で表示する。
- rejectされた入力値はdraftとして表示を維持するか破棄するかを明示し、永続状態と異なる値を保存済みのように表示しない。
- unique列 (App Editer.md §8 Unique) の重複値は、Save前にInline Messageを表示しSaveをdisabledにする。

### Registry Save Rejection Target

Raw Dataの既存値が原因でRegistry定義 (Column / Enum等) のSaveがrejectされた場合 (App Editer.md §6 Transaction の Invalid existing data -> migration reject)、対象ControlのInline Messageは原因のTable・行・列を表示名で示す。

```text
表示
  = 原因の Table · Row · Column を表示名で示す (§14 Diagnostic Target Display の Target と同じ表示規則)
      Table / Column -> name / label (App Editer.md §7)
      Row            -> Bottom Panel Output と同じ行の表示規則
                        (最初の空でない text 列の値。無い場合は Table の表示名)
  = 行の表示名が同じ Table の他の行と重なる場合、または行に text の値が無い場合
      -> Data Grid の表示順での位置 (1 始まり) を補足する。位置は表示時の補助情報であり、Identity として保存・参照しない
  = 参照している Enum も name / label で示す
  = 原因の値と、満たさない条件 (kind / not null / Enum の値) を示す
  = unique の重複は reject が行を特定しない。Table・Column・重複値・件数を示し、行を推測しない
  = Physical名 (items__<name>) と UUID を表示しない

解決
  = reject の対象の uuid (Table / Row / Column / Enum) から、表示時の Registry / Raw Data で解決する
    文言中の name や値から対象を推測しない
  = rollback 後の保存済み Raw Data を読む。未保存の draft の値で行を表さない
  = 実在する対象を "unresolved" と表示しない
  = 解決できない対象だけを、従来どおり UUID を出さずに未解決と示す。別の対象の名称で代替しない
  = 対象の表示名を読み取れない場合も、reject 自体の表示と draft の保持を妨げない

変更しない
  = Registry Service の validation / reject の判定・error の種別と文言、migration、ROLLBACK
    (reject が対象の uuid を付加情報として持つことは妨げない)
  = reject された入力値を未保存の draft として維持する規則 (§6 Inline Validation)
  = Raw Data、物理Schema、§14 Diagnostic Target Display (Preview / Build Validation は UUID を保持して表示名を併記する)
```

Registry Editor TabのEnum値の操作 (値の追加・削除・並べ替え) がRegistry Serviceにrejectされた場合は、Tabの値一覧を対象Controlとする (§9 Enum)。

```text
表示先
  = 値一覧の近傍の Inline Message。変更が保存されなかったことと理由を示す
  = Bottom Panel Diagnostics への出力は残してよいが、唯一の表示手段にしない
    残す場合も Inline Message と同じ利用者向けの文言とし、Physical名・UUID を含む元の文言を出さない

文言
  = Raw Data の既存値が原因の reject -> 上記「表示」「解決」の規則をそのまま適用する (値の削除では原因の Table · Row · Column・値・Enum を示す)
  = それ以外の reject -> 利用者向けの理由を示す (§6 Inline Validation、§19 により UUID を表示しない)

状態
  = 構造編集は draft を持たない。reject 後の値一覧は保存済みの Enum のままとし、「未保存の draft を保持した」と表示しない
  = 表示名の読み取り中も reject を表示する。読み取り後の文言で、その後の操作の結果を上書きしない
  = 次の値の操作の成功、または Registry / Raw Data の変更による Tab の再描画で、前回の理由を消す
```

### Date / Timestamp Input

timestampはServer Side / Storageで UTC (App Editer.md §8 Date / Timestamp) とし、Editor UIが入力時・表示時のタイムゾーン変換を担当する。

```text
表示タイムゾーン
  = Workbench設定 (既定: OSのローカルタイムゾーン。IANA timezone名を指定可能)

timestamp 入力 (datetime picker)
  = 入力されたローカル日時を表示タイムゾーンで解釈し UTC へ変換して保存する

timestamp 表示 (Inspector / Data Grid)
  = 保存されたUTC値を表示タイムゾーンへ変換し、タイムゾーンが分かる形で表示する

date
  = YYYY-MM-DD をそのまま入力・保存・表示する (変換なし)
```

### Read-only at Runtime Column

`writable: false`の列 (App Editer.md §8 Writable) は、Raw Dataの制作では他の列と同じComponentで編集できる。

```text
Raw Data行 / Row Draft の writable: false 列
  = Control は enabled。入力 -> Edit Value -> Validation -> Save は他の列と同じ (§6 Edit Value Commit / Inline Validation)
  = Tooltip / Accessible Label / 説明で "read-only at runtime" を示す (Runtime では変更できず、Editor では初期値を編集できること)
  = array editor も要素の追加・削除・並べ替えを他の列と同じに扱う
Function Binding の書込target候補 / Debug Viewer の Direct Manipulation
  = writable: false の列を対象にしない (既存。変更しない)
```

### Structural / Property Responsibility

Editor AreaのGrid / Registry Editor / Graphは構造的編集、Registry Driven Inspectorは選択した1件の個別Property編集を担当し、同じ値の編集Controlを両方に置かない。

```text
Data Grid
  = Raw Data行の追加 (Add Row) / 削除 (Delete Row)
  = セル値は表示専用 (Kind Dispatchの表示label)
  = json値はJSON text の要約表示 ([object Object] 等の既定文字列変換をしない)
  = array値は要素の表示labelのList要約
  = json / array の編集は Inspector (json editor / array editor) が担当する

Registry Editor
  = Tableの列 / Enumの値 / Relationのjoinの追加・削除・並べ替え

Function Graph
  = Function Dependencyの作成・削除 (§11)

Registry Driven Inspector
  = 選択した行 / 定義 / Bindingの個別Property値の編集とSave
```

### Data Grid Row Draft

Data GridのAdd RowはRaw Data行を即時INSERTしない。Add RowはRegistry Driven Inspectorに未保存の行ドラフト (新しいRow identity、全Columnの空値) を開き、Inspector上の値入力とValidation通過後のSaveでINSERTする。not_null等のValidationを迂回する既定値の自動補完は行わない。ドラフトはSave前にSelectionを変更すると破棄する。

```text
Grid Add Row
   |
   v
Inspector: 未保存Row Draft (Selection)
   |
   v
Edit Values -> Validate
   |
   v
Save
   |
   v
INSERT Raw Data Row
```

Delete Rowは対象行のItem Identityで行い、Destructive Actionとして確認を経てDELETEする。

---

## 7. Inspector Layout

Registry Driven Inspectorは一般的な縦型Inspector Layoutを使用する。

```text
Inspector
├─ Header
│  ├─ Selection Label
│  └─ Context Actions
├─ Property Sections
├─ Binding Sections
└─ Open / Navigation Actions
```

内容量が多いSectionはcollapse可能としてよい。

Headerには選択対象の`name / label`を表示し、Machine UUIDをPrimary Header Valueとしない。

通常のProperty Editingで固定幅の広いPanelを要求する横方向Layoutを避ける。

---

## 8. Icon Button Regulation

Inspector Actionは原則Icon Buttonを使用する。

代表的なAction：

```text
Select / Add
Save
Delete
Open / Navigate
```

安定したIconで意味を表せる操作ではText Buttonを標準としない。

各Icon ButtonはTooltipまたは同等のAccessible Labelで人間が読める意味を提供する。

```text
Icon
  +
Tooltip / Accessible Label
```

Icon自体をAction SemanticsのAuthorityとせず、ControlへBindingされたCommandをSemanticsとする。

Context Actionは無関係なGlobal Toolbarへ集約せず、操作対象のSection / Item付近へ配置する。

Destructive ActionはWorkbench / Component既存Conventionを用いて、通常のSelect / Save Actionと視覚的・空間的に区別する。

---

## 9. Primary Side Bar Regulation

Primary Side BarはDiscovery / Navigation / Selectionに使用する。

想定View：

```text
Explorer
Registry
Data
Assets
Functions
Renderer
Debug
Build
```

Tree / List EntryはRegistry Driven Inspector用Selection Contextを設定し、必要に応じて対応するEditor Area Contentを開く。

```text
Tree / List Select
       |
       +--> Registry Driven Inspector Update
       |
       +--> Optional Editor Area Open
```

Side Barを第二の詳細Property Editorにしない。

### Registry Definition Creation

Registry定義の新規作成は、Primary Side Bar / RegistryのGroup (Table / Relation / Enum / Renderer) 付近のContext Action (§8) を入口とする。Context Actionは新しい定義をRegistry Service経由で作成し、作成した定義をSelectionしてRegistry EditorのEditor Area Tabで開く。名前等の個別Propertyの編集はRegistry Driven Inspectorで行い、Side Bar上でProperty入力Controlを持たない。

```text
Side Bar / Registry Group
   |
   v
Context Action: New
   |
   v
Registry Service (create)
   |
   +--> Selection
   |
   +--> Registry Editor Tab (構造編集)
   |
   v
Registry Driven Inspector (name / label等)
```

```text
Table / Relation / Enum
  = GUIから新規作成できる

Table
  = Inspector Property: name / label / schema (items | logs、App Editer.md §4 Logical Namespace)
  = 新規作成時のschema既定値は items。作成後のschema変更は Registry Service (App Editer.md §6 Table)

Column (Registry Editor の Add Column / Inspector)
  = kind (array の場合は element_kind、enum / enum要素の場合は enum)
  = not_null / unique / writable / searchable
  = Registry Editor の列一覧: 列の表示名と、kind・属性 (not null / unique / read only) を区別できる表示にする
      (表示名と kind を連結した1語に見せない。視覚的な間隔と、text として取得したときの区切りの両方を持つ)

Relation
  = Inspector Property: name / label (App Editer.md §10 Human Identity)
  = Registry Editor の join: main_column / join_column の候補に Registry Column と Row Identity (表示名 "Row Identity") を含める (App Editer.md §10 Row Identity Join)
  = join の追加・変更にも §6 Inline Validation を適用する (Registry Editor Tab の join 一覧を対象Controlとする)
      候補選択時に Registry Service の Relation Validate (App Editer.md §10) と同じ規則で評価する
      規則を満たさない候補は、選択前に理由を表示し、選択しても保存しない
      Save前に判定できない規則で reject された場合は、reject理由を join 一覧の近傍に利用者向けの文言で表示する
      理由の表示に UUID を使わない (§19)。Diagnostics への出力は残してよいが、唯一の表示手段にしない

Enum
  = Inspector Property: name / label / values / group_tags
  = Registry Editor の値一覧: 各値の label と value を区別できる表示にする (label と value を連結した1語に見せない)
      value は label と異なる場合のみ表示する
  = 値の追加・削除・並べ替えが Registry Service に reject された場合は、理由を値一覧の近傍に Inline Message で表示する
      (Registry Editor Tab の値一覧を対象Controlとする。表示・文言・状態は §6 Registry Save Rejection Target)

Renderer
  = Primitive Renderer Catalog (App Editer.md §27) のexecutorを選択して新規作成できる

Function
  = GUIから新規作成しない (function_registryの登録AuthorityはFunction Scan、App Editer.md §30)

Column
  = Registry EditorのTable構造編集で追加する
```

registry.identity (`App Editer.md` §7) により同名の定義を作成してよい。作成後の識別はItem Identity (§19) で行う。

### Registry JSON Import

Registry JSON Import (App Editer.md §6 Registry JSON Import) の入口。JSON file は Project Working Directory 内の file に限る。

```text
入口
  = Explorer の file の Context Menu "Import into Registry" (拡張子 .json の file のみ表示)
  = Command Palette "Primitive App Editor: Import Registry JSON" (Explorer で選択中、または Active Editor の .json file を対象とする。対象が無い場合は disabled)
  = Code OSS の既存 extension point (command 登録、MenuId.ExplorerContext / CommandPalette) を使う。OS の file dialog を必須にしない

確認
  = 実行前に確認 Dialog (対象 file の Working Directory 相対 path、登録する Table / Enum / Relation の件数)。Cancel -> 何もしない

結果
  = 成功 -> Notification (登録件数と name)。登録した定義は Primary Side Bar / Registry に表示され、最初の Table を Selection する
  = 失敗 -> Error Notification (file 内の位置と理由、複数の場合は先頭から最大 10 件)。Registry は変更されない
  = 理由・結果に UUID を表示しない (§19)

Project 未 Open / Ready 前 -> 入口は disabled
```

---

## 10. Editor Area Regulation

Editor Areaは、横幅、Persistent Tab、Direct Manipulation、Structural Visualizationを必要とするContentに使用する。

```text
Code Editor
Data Grid
Function Graph
Renderer Editor
Asset Editor
Component Editor
Debug Viewer
Build / Export Configuration
```

詳細Contentを開く際、同じTargetの対応Editor Tabが存在する場合は可能な範囲で再利用し、理由なくDuplicate Tabを増殖させない。

Editor Area内部のSelectionもSide Bar Selectionと同じRegistry Driven Inspectorを更新する。

```text
Side Bar Selection
        \
         +--> Shared Selection Context --> Registry Driven Inspector
        /
Editor Selection
```

---

## 11. Function Binding and Function Graph Boundary

### Binding Section Authoring

新規Function Bindingの作成は、Registry Driven InspectorのBinding Sectionから行う。SelectionはAuthoring Contextであり、Asset / EntityがFunction Bindingを所有することを意味しない。

```text
Target Select
        |
        v
Registry Driven Inspector
        |
        v
Binding Section
        |
        v
Function Select / Initial Binding Definition
        |
        v
Save
        |
        v
INSERT function_binding
```

保存できるのは`App Editer.md §19 Function Binding`に存在するfieldとUUID Addressのみとする。`target.address`はFunction Outputの書込先であり、Asset / EntityとFunction Bindingのowner / subject relationshipとして解釈しない。Selectionから新しい所有関係を推測せず、現行Schemaで表現できない割当は保存しない。

Binding Sectionの主要Mutationは`INSERT / DELETE`とする。既存Function Bindingのconstructor / execution / input / parameter / target / merge等の詳細値は対応するRegistry-driven Componentで編集する。

既存Function Bindingのconstructor値は、以下の規則で編集する。Primitiveの意味論、function_registryのconstructor定義、Constructor Bindの規則（`App Editer.md` §14 / §15 Registry Conformance / §16 / §17 Catalog Primitive Rules / §22 Load）は変更しない。

```text
Constructor値の編集
  対象
    = 束縛先 function_registry entry の constructor 定義 (App Editer.md §14) の各要素。1要素 = 1 Control
    = Control は kind で dispatch する (§6 Component Dispatch)
      text の選択値 (op / phase 等) は Code Primitive が列挙した値だけを持つ select (App Editer.md §17 Catalog Primitive Rules)
  保存値と表示
    function_binding.constructor に key がある -> 保存値 (明示値) を表示する。state = explicit
    key が無い (absent) -> 有効値を表示する。state = default。表示だけで保存しない
      有効値 = function_registry の default、未指定なら Code Primitive の default (App Editer.md §15 Registry Conformance)
  値の編集
    = Control で選んだ・入力した値を明示値として key に保存する
    = 既定値と同じ値 (例: bool の既定値 false と同じ false) も明示値として保存し、absent へ正規化しない
  既定値に戻す (Reset to Default)
    = 要素ごとの操作。function_binding.constructor から当該 key を削除する (absent)。他の key は変更しない
    = 全 key を削除した結果は空 object {} (constructor は object、App Editer.md §19)
    = absent と明示値は、有効値が同じ (既定値 false と明示値 false) でも別の状態として保存・表示する
    = disabled になる場合
        当該要素が absent (戻す明示値が無い)
        有効値が無い (function_registry にも Code Primitive にも default が無い要素。absent は Validate reject となるため)
  Validation (§6 Inline Validation)
    = constructor 定義に無い name、kind に合わない値、列挙に無い text の選択値 -> Inline Message、Save disabled
  Save
    = UPDATE function_binding.constructor のみ (execution / inputs / parameters / target / merge は変更しない)
  Runtime / Build
    = absent の要素は Constructor Bind で既存規則どおり有効値になり、明示値はその値になる
```

```text
Function Binding Selection
        |
        v
Registry Resolve
        |
        v
Registry-driven Component
        |
        v
Edit -> Save
        |
        v
UPDATE function_binding
```

### Execution Context

既存Function Bindingの`execution.contexts` (`App Editer.md` §19 Execution Context) は、Registry-driven InspectorのFunction Binding表示で編集する。Execution Contextの意味論・Build Targetによる言語解決 (`App Editer.md` §17 Primitive Library Registry / §31 Primitive Library Integration) は変更しない。

```text
Execution Contextの編集
  対象
    = function_binding.execution.contexts
    = Control = 選択肢 frontend / backend の複数選択 (§6 Component Dispatch)。選択肢はこの2つのみ
  保存値と表示
    contexts あり -> 保存値を表示する
    contexts なし (Issue #286 以前の Binding) -> 「未指定」と表示し、Build では reject されることを Inline Message で示す
      表示だけで保存しない (自動 migration で書き込まない)
  Validation (§6 Inline Validation)
    = 空集合 / 選択肢外の値 / 重複 -> Inline Message、Save disabled
    = 一度指定した contexts を「未指定」へ戻す操作は持たない (空集合は保存できない)
  Save
    = UPDATE function_binding.execution.contexts のみ (execution.kind / constructor / inputs / parameters / target / merge は変更しない)
    = 物理保存先は binding__function_binding.execution_contexts (App Editer.md §19 Execution Context 永続化・互換性)
  新規作成 (Binding Section Authoring)
    = Initial Binding Definition の form に、本節と同じ選択肢 (frontend / backend の複数選択) の Control を表示する。初期状態は未指定
    = 未指定の間、Build では reject されることを form 内の Inline Message で示す (Save の前に認識できる)
    = 選択あり -> 同じ INSERT で execution.contexts を保存する
      選択なし -> 従来どおり未指定のまま作成する。既定値を暗黙に設定しない (未指定の Binding は Preview で実行でき、Build では reject される)
    = 既存の作成フロー・Save条件は変更しない (contexts の未指定は Save を妨げない)
    = 作成後の編集は本節の Control で行う。作成 form で選択をすべて外した状態は未指定であり、空集合を保存しない
  Preview
    = contexts は Debug Viewer Preview の実行対象・順序・結果を変更しない
  Layout (新規作成 form / 既存 Binding の編集で共通)
    = 各選択肢の checkbox と label を一体の項目として表示し、項目の途中で改行しない
    = 幅が不足する場合は項目単位で折り返す (checkbox だけ、label だけが別の行に分かれない)
    = 選択・未指定・Inline Message・Save 条件、label の click による選択、keyboard 操作、UI Marker / Item Identity (§19) は変更しない
  言語・実装参照
    = Inspector は Primitive Library Registry を編集しない。実装 language / path の表示は任意 (read-only)
```

### Function Graph Edge Authoring

Function GraphはEditor Areaに配置し、Function Binding間のRelationship / Dependency構造を扱う。

```text
Node
  = Function Binding

Edge
  = Function Dependency / function_output
```

Graph Edgeの作成・削除はDependency Persistenceへ対応する。

```text
Create Edge
  -> Function Dependency INSERT

Delete Edge
  -> Function Dependency DELETE
```

Function Bindingの作成・選択・詳細編集にFunction Graphを必須としない。

Graph Node / Edge Selectionも同じRegistry Driven Inspectorを更新し、Graph固有Inspectorを作らない。

### Function Runtime / Persistence Binding

Application Definition側がFunction GraphおよびRuntime Stateに対してRuntime / Persistenceの配線を任意にAuthoringできるUIを提供する。対象は少なくとも以下とする。

```text
initial value source
current value reference
current value update target
explicit load
explicit save
input / event trigger binding
```

各対象は既存のFunction / Function Bindingで表現し、Function Bindingへtrigger / operation専用fieldを追加しない (`App Editer.md` §17 Persistence系 / §19 Source)。

```text
initial value source          = Loadを実行するFunction Binding (Load primitive -> target)
current value reference       = source: state (Persistent Address)
current value update target   = target.address + merge
explicit load                 = Load primitive の Function Binding
explicit save                 = Save primitive の Function Binding
input / event trigger binding = execution.kind: input | event + source: input | event の key
```

Function実行に関するControlは、既存Definitionから解決した以下の値を明示的に選択・確認できるものとする。

```text
execution.kind
  = tick | event | input

source
  = constant | state | input | time | progress | event | function_output
```

TriggerとOperation / TargetのBindingは、Application Definition側が以下の流れを具象化できるUIとする。

```text
Input / Event
  (Key / Button / Timer / Event / Action)
        |
        v
Function / Operation
  (Load / Save / Update / Function Execute)
        |
        v
Runtime State / Persistent Target
```

EditorはこのBindingの選択、編集、Validation、明示的な保存経路のみを提供する。Save / Load / UpdateのタイミングやApplication固有Semanticsを決定せず、Save / Load専用Application LogicをEditorへHardcodeしない。

```text
Runtime Memory
  = 実行中State

Runtime State Persistence
  = explicit only

Every Frame Persistence
  = prohibited

Editor
  != Application Persistence Policy Authority
```

compactなSource / Target / Runtime / Persistence設定はRegistry Driven InspectorのBinding SectionとRegistry-driven Componentで扱う。既存Bindingの詳細は`UPDATE function_binding`とし、広いSurfaceや詳細構造が必要な場合のみ同じSelection ContextからEditor AreaのRegistry-driven Componentを開く。

Function GraphはDependency / Structureの作成と可視化に留まる。Source / Target / Runtime / Persistenceの詳細編集、Save / Load専用Inspector、Graph専用の第二InspectorをGraphへ追加しない。

---

## 12. Renderer and Asset Binding

Renderer / Asset Assignmentも同じInspector Binding Interaction Modelを使用する。

```text
Target Select
   |
   v
Registry Driven Inspector
   |
   v
Renderer / Asset Binding Section
   |
   v
Select
   |
   v
Save
```

Renderer固有の詳細値はInspectorをRenderer専用Hardcoded Formへ拡張せず、対応Componentで編集する。

広いSurfaceを必要とするRenderer / Asset EditingはEditor Areaへ配置する。

---

## 13. Export / Build Configuration

Build / Exportは専用のEditor Area Tab / SurfaceでAuthoringする。Primary Side BarのBuild ViewはDiscovery / Navigation / Selectionに留め、Bottom PanelをBuild ConfigurationのAuthoring Surfaceとしない。

```text
Primary Side Bar / Build
  = Discover / Select / Open

Editor Area / Build / Export Configuration
  = Configure / Validate / Build / Export

Bottom Panel
  = Build Log / Validation / Diagnostics
```

Build / Export Configuration Surfaceは、`App Editer.md`で定義済みのBuild Projection / Build Target Filter / Application Outputを人間が設定・確認するUIとする。少なくとも以下を扱えるものとする。

```text
Build Target
Runtime / Storage Target
Seed Data inclusion
Raw Data inclusion / exclusion
Assets
Functions
Scripts
Config
Output Path
Build Validation
Build / Export Action
```

Seed Data / Raw Data / Assets / Functions / Scripts / Config等の対象はcheckbox list、select等の明示的Controlでinclusion / exclusionを選択できるものとする。

選択の保持と新しく現れた項目は`App Editer.md` §31 Build Configuration Persistenceに従う。

```text
Surface
  = Service が保持する Build Configuration を表示・変更する (描画・再Open・Working Directory変更で選択を初期化しない)
  = build.configuration.json が無い (未保存) 間は初期Build Configuration (全項目 Included) を表示し、既定値の項目の区別表示をしない
    最初の選択変更で file が作られる。それまでに新しく現れた Raw Data table も Included で表示する
  = 保存済みの状態で新しく現れた項目は既定値 (Raw Data table = Excluded、その他 = Included) で表示し、
    default_items に記録された項目を、利用者がまだ選択していない既定値の項目として区別して表示する (state属性とTooltip等)
    区別表示は Included / Excluded の値から推測せず default_items だけで決め、再Open・再描画・Reconcile 後も維持する
  = 利用者が選択を変更すると、その項目は区別表示の対象から外れる (既定値と同じ値へ戻しても区別表示に戻らない)
  = Row は既定値の項目として区別表示しない
  = build.configuration.json が不正な場合は、理由を Build Validation に表示し、選択Controlと Build / Export Action を disabled にする
```

Build Validationの結果には、Application Dependency Declaration (`App Editer.md` §31) の統合結果を一覧で表示する。

```text
Dependency一覧 (Validation結果の一部、読み取り専用)
  = ecosystem (nuget / npm) / section (npm: dependencies / devDependencies) / 名前 / version / 由来 (生成 / 宣言)
  = 宣言が include.config で選択されていない場合は「宣言は未選択」を表示する
  = 宣言の誤り・競合は file path と key を含む Validation error として表示する
```

Editor / Preview用途のDataは独立したData分類として判別せず、Build ConfigurationでSeedへ選択しない、またはRow単位で明示的に除外する（`App Editer.md` §31 Build Configuration / Build Target Filter）。Build UIは選択されていない / 除外されたDataを`Excluded`等の状態で表示し、Tooltip / Popover等からProduction Application SeedへExportされないことを説明できるものとする。

TargetとRuntime / Storage Targetの選択に応じて利用可能な項目は、Build Target（`App Editer.md` §31 Build Configuration）とRegistryから解決する。不定な組み合わせ、未解決のOutput Path、欠落したAsset / Function / Script / Config、Dependency / Runtime Address等はBuild Validationで明示する。Build / Export ActionはValidation結果と対象Selectionを人間が確認できる状態で実行する。

Build Target / Runtime / Storage Targetの表示と選択は、解決可能なTargetの数で扱いを分ける。

```text
解決可能なTargetが1件
  = 選択Controlを必須としない
  = 解決済みTargetを読み取り専用で表示する（暗黙の既定値として黙って選ばず、Target識別子を表示する）

解決可能なTargetが2件以上
  = selectなど明示的Controlで選択できる
  = 選択は Build Configuration の build_target / Runtime / Storage Target に反映する
  = 選択肢はBuild Target（App Editer.md §31 Build Configuration）とRegistryから解決し、UI側で固定列挙しない
```

Build / Export Surface内のList / Checklistは、Raw Dataのtable単位など項目ごとにUI Markerを生成しない（§19）。Markerは種別固定（例: `build.export.rows`）とし、項目の識別は`data-pae-item`等のMarkerとは別属性で行う。

個々のControl配置やField集合を固定UI Schemaとせず、本SectionはUI Responsibility / Interaction Regulationとする。Registry-driven kind dispatchと既存Componentを優先し、Build TargetごとのApplication固有Hardcoded Formを増殖させない。

Build Boundaryは以下を維持する。

```text
Authoring Data
      |
      v
Build Configuration
      |
      v
Build Target Filter
      |
      v
Application Output

Raw Data
  = Application Data

Build Configuration
  = Build / Export Selection

Build
  = Derived Output

Authoring Authority
  != Build Package Format
```

Build ConfigurationはRaw Data / Registryそのものを書き換えず、Application固有Export PolicyのAuthorityをRaw Data / Registryへ埋め込まない。Build UIはRegistryを再定義せず、Authoring AuthorityとBuild Package Formatを同一視しない。

### Schema Migration Plan

PostgreSQL Web Application OutputのBuild / Export Surfaceは、最新Schema Releaseと現在のRegistryの差分（App Editer.md §31 PostgreSQL Schema Migration）をMigration Planとして表示する。

```text
表示
  = 操作ごとに 分類 (Safe / Conditional / Destructive / Rejected)・対象 Table / Column の name / label・変更内容
  = 同名の Remove / Add、更新で適用されない Seed 選択の警告
  -X-> uuid を表示しない (§7。Table / Column は name / label で示す)
Decision
  = Conditional は操作ごとに accept、Destructive は対象名の入力確認つき drop を明示選択する
  = Decision 未選択・Rejected を含む間は Record Schema Release と Build を disabled とし、理由を表示する
Record Schema Release
  = 利用者の明示操作で Registry Service Transaction により記録する (記録後の Release は編集・削除しない)
  = 書込失敗時は Plan / Decision を保持し Build Log へ error
```

Migrationの実行（`migrate --plan` / `--apply`）はEditorから行わない。Surfaceは採用したCompose YAML名を使った更新手順（Deploy Configuration.md §5 Update Deploy）を表示する。

---

## 14. Debug Viewer and Bottom Panel

Debug ViewerはEditor Area Surfaceとする。

```text
Debug Viewer
  = Application Canvas / Preview / Direct Inspection
```

Debug ViewerでEntityを選択した場合もShared Selection Contextを更新し、同じRegistry Driven Inspectorへ接続する。

### Bottom Panel Output

Bottom PanelはTransient Diagnostic / Execution Output専用とする。

```text
Bottom Panel
├─ Console
├─ Build Log
├─ Runtime State
├─ Event Log
├─ Function Output
└─ Diagnostics
```

Runtime情報が表示されるという理由だけでPersistent Authoring ControlをBottom Panelへ移さない。

### Diagnostic Target Display

PreviewとBuild Validationの診断は、UUIDを保持したまま、対象の表示名を併記する。

```text
対象の診断
  = Debug Viewer に表示する Load / frame / Renderer のエラー
  = Bottom Panel Diagnostics の frame reject
  = Build Validation の失敗 (Build / Export Surface と Build Log)

表示
  = 診断の元の文言 (UUID を含む) を保持し、文言中の UUID が指す対象の表示名を補足する
      Target / Runtime Address -> Table · Row · Column (Row は Bottom Panel Output と同じ表示規則)
      Table / Column / Enum / Relation / Renderer / Asset -> name / label
      Function Binding -> 束縛先 Function の name / label
  = 名称は表示時の Registry / Raw Data から UUID で解決する。文言中の name から推測しない
  = 解決できない UUID は補足しない (元の文言のまま。別の対象の名称で代替しない)

変更しない
  = エラーの文言・種別・stage、reject の判定、Runtime Contract (App Editer.md §22)、生成 Application の出力
  = 診断以外の UI で UUID を表示しない規則 (App Editer.md §7、§19 Item Identity)
```

診断のUUIDは対象を一意に示すための補助情報であり、Primary UIの表示名としては扱わない。§9のRegistry JSON Import等、UUIDを表示しないと定める理由表示は従来の規則に従う。

---

## 15. UI Responsibility Boundary

```text
Tree / List
  = Discovery / Navigation / Selection

Registry Driven Inspector
  = Selection Inspection / Composition / Compact Property Editing

Editor Component
  = Detailed Value Editing

Graph / Grid / Canvas / Code
  = Structural / Space-intensive Editing

Runtime Viewer
  = Inspection / Preview

Bottom Panel
  = Logs / Diagnostics / Transient Runtime Output

Build / Export Configuration
  = Editor AreaでのBuild / Export Selection
```

UIは既存Authority Modelを維持する。

```text
UI
  -X-> Registryを再定義

UI
  -X-> Runtime Authority化

UI
  -X-> Display LabelからPersistent Identityを推測
```

---

## 16. Explanation / Help and General Workbench Rules

compactなUIでも、各Field / Setting / Actionの意味と影響を人間が確認できる説明経路を必ず提供する。

```text
Tooltip
  = 短いAction / Field説明

Popover / Popper
  = 詳細説明
  = Runtime / Persistentへの影響
  = Setting Semantics
  = 注意点

Inline Message
  = Validation Error
  = Dangerous / Invalid State
```

省略した説明はTooltip / Popover / Popper等から常に到達可能とする。Icon-only ControlにはTooltipとAccessible Labelを付与し、IconだけからApplication Semanticsを推測させない。Dangerous / Invalid Stateはhoverしなければ見えない説明だけに依存せず、対象Controlの近くにInline Messageとして表示する。

```text
Compact UI
  != Explanation Removal
```

Primary Actionは可能な限りIcon Buttonとし、scalar値にはslider / number field / select / checkbox / toggle等の既存のRegistry-driven kind dispatchを優先する。説明を追加するためにApplication固有Component体系を新設しない。

App Editor固有でない挙動は、独自Interaction Modelを発明せず、VS Code / Code - OSS Workbenchおよび採用UI Component Libraryの一般則を使用する。

対象例：

```text
Resize
Collapse / Expand
Focus
Keyboard Navigation
Tab Activation
Tooltip
Accessible Label
Scroll
Selection Highlight
Context Menu
```

`App Editer.md`または本資料にApp Editor固有規約が定義されている場合のみ、その規約を優先する。

---

## 17. Non-Goals

```text
複数の競合するInspector実装

Registry Driven Inspectorとは別SurfaceとしてのBinding Inspector

Universal Hardcoded FormとしてのInspector

Table固有UI Modelの増殖

詳細Property EditorとしてのSide Bar

Persistent Authoring UIとしてのBottom Panel

単純Binding Assignmentに必須となるGraph Editor

Primary Human-facing UIとしてのUUID

Icon Choiceだけに埋め込まれた暗黙Application Semantics

Application固有Save / Load LogicのEditor Hardcode

Runtime Stateの自動Persistence Policy / Every Frame Persistence

Function Graph専用の第二Inspector / Save / Load専用の重複Inspector

Build設定のRaw Data Authority化 / Build UIによるRegistry再定義

説明のないIcon-only UI

Application固有Hardcoded Formの増殖

App Editor固有要件なしでの標準Workbench挙動の再実装
```

---

## 18. Core Definition

```text
Primary Interaction
  = Select -> Save or Delete

Inspector
  = Registry Driven Inspector

Binding Authoring
  = Registry Driven Inspector / Binding Section
  = Select / INSERT / DELETE

Component
  = Select / UPDATE

Inspector Action Control
  = Icon Button by default

Primary Side Bar
  = Discovery / Navigation / Selection

Secondary Side Bar
  = Registry Driven Inspector

Editor Area
  = Detailed / Structural Editing

Bottom Panel
  = Logs / Diagnostics / Runtime Output

Detailed Editing
  = Registry-driven Component

Function Binding Authoring
  = Registry Driven Inspector / Registry-driven Component

Function Dependency
  = Function Graph

Runtime / Persistence Semantics
  = Application Definition Binding

Editor Runtime / Persistence Role
  = Binding UI only

Build / Export Configuration
  = Dedicated Editor Area Surface

Build Configuration
  = Build / Export Selection
  != Raw Data / Registry Authority

Build Log / Validation / Diagnostics
  = Bottom Panel Output

Compact UI
  = Registry-driven Controls + Reachable Explanation

Shared Selection Context
  = Side Bar / Editor Area / Debug Viewer -> same Inspector
```

---

## 19. UI Marker Regulation

UI MarkerはGUI自動検証 (GUI Debug Tool) がGUI操作対象を安定して識別するための識別子とする。

```text
UI Marker
  = GUI操作対象の安定識別子

UI Marker
  != Application Authority
  != Persistent Identity
  != Action Semantics
  != Accessible Label / Tooltipの代替
```

既存の識別子を優先使用し、不足している場合のみPrimitive App Editor UI Markerを追加する。

```text
1. Code OSS既存識別子
   = Workbench Part DOM id (workbench.parts.*)
   = View Container / View / Panel由来DOM id
   = Status Bar item id

2. Primitive App Editor UI Marker
   = data-pae-marker="<surface>.<element>[.<part>]"
   = 既存識別子で識別できない場合のみ追加
```

Marker値は以下を満たす。

```text
- locale / Display Labelに依存しない固定文字列
- UUID / Raw Data値 / Project固有値を含まない
- DOM位置 / 表示順序に依存しない
- 同一Surface内で一意 (List / Tree / Grid Itemは項目ごとではなく種別Markerとする)
```

UI Markerを追加してもLayout、Interaction、Accessible Label、Tooltipを変更しない。Icon-only ControlのTooltip / Accessible Label (§16) はMarkerと独立に維持する。

GUI自動検証は画像認識・固定座標への依存を原則避ける。

```text
UI Marker / 既存識別子
  = GUI操作対象の識別手段

画像認識 / 固定座標
  = 原則使用しない
```

UI MarkerはPrimitive App Editor所有のUI codeに付与し、UI Marker付与を目的としたCode OSS本体の改変を行わない。

Markerの解決方法とGUI Mapでの利用は`GUI Debug Tool.md`が定義する。

### Item Identity

registry.identity (`App Editer.md` §7) はname重複を許容するため、表示name / labelだけでは同名項目を識別できない。Registry / Raw Data / Binding等を表す項目要素はItem Identityを持つ。

```text
Item Identity
  = data-pae-item="<項目が表すUUID>"
  = AuthorityのUUIDを読み取り専用で反映する
  = 項目要素 (List / Tree / Grid Row / Select候補等) に付与する

data-pae-marker
  = 固定のUI要素 / Item種別識別子
  = UUIDを含まない

data-pae-item
  = 項目単位の識別子
  = Markerとは別属性とする
```

Item Identityは以下を満たす。

```text
- UUIDをPrimary UIに表示しない
  (表示text / Tooltip / Accessible Label / Inspector Header Valueに含めない)
- UUIDを生成 / 変更せず、Registry等のUUID Identity Authorityを再定義しない
- name / labelからUUIDを推測しない (§15 UI Responsibility Boundary)
- DOM位置 / 表示順序に依存しない
```

同名項目の識別はItem Identityで行う。表示name / labelによる項目特定は、候補内で一意な場合に限る。

項目ごとに操作Control (checkbox / button / select等) を持つList / Tree / Grid Rowでは、操作Control自身が種別Markerと、その項目のItem Identityを持つ。項目要素だけにItem Identityを付与し子Controlを種別Markerのみとする構成にしない (GUI自動検証は項目単位で子Controlを特定できないため)。

```text
<li data-pae-marker="build.export.rows.item" data-pae-item="<row uuid>">
  <input type="checkbox" data-pae-marker="build.export.rows.toggle" data-pae-item="<row uuid>">
  <span data-pae-marker="build.export.rows.state" data-pae-item="<row uuid>" data-pae-state="Excluded">
</li>
```

項目やSurfaceの状態 (valid / invalid、Included / Excluded、executable等) をGUI自動検証が判定する場合は`data-pae-state`属性で表す。`data-pae-state`は表示状態の読み取り専用の反映であり、状態のAuthorityではない。Item IdentityがUUIDを持たない項目 (Function Bindingのinput名等) は表示name / labelが候補内で一意な場合に限り表示textで特定する。

Item Identityの解決方法とGUI Mapでの指定は`GUI Debug Tool.md`が定義する。
