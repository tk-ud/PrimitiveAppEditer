## 1. Authority

```text
Code
  = 抽象処理実装

Registry
  = 抽象Schema / Relation / Function / Renderer定義

Physical Table
  = Registry展開結果

Raw Data
  = Application固有の具象Data

Project Directory
  = Authoring保存単位

SQLite
  = Registry / Raw Data / BindingのPersistent Storage

Runtime Memory
  = 実行中State

Renderer
  = Runtime StateのProjection

Editor
  = Registry / Raw Data / Binding / Asset Authoring

Build
  = Application出力
```

```text
Definition
├─ Code
├─ Registry
├─ Relation
├─ Function Definition
└─ Renderer Definition

Persistent Authoring
├─ project.sqlite
├─ Raw Data
├─ Function Binding
├─ Renderer Binding
├─ Assets
├─ Functions
├─ Scripts
└─ Config

Transient Runtime
├─ Runtime State
├─ Function Instance
├─ Function Output
├─ Input
├─ Timer
├─ Progress
├─ Event State
└─ Frame State
```

```text
Registry
  = Abstract

Physical Table Schema
  = Registry Projection

Row
  = Concrete
```

---

## 2. Overall Structure

```text
Project Working Directory
          |
          v
     Private Editor
          |
          +-----------------------+
          |                       |
          v                       v
      Registry                 Raw Data
          |                       ^
          | expand                |
          v                       |
   Physical Tables --------------+
          |
          +-----------------------+
          |                       |
          v                       v
 Function Binding         Renderer Binding
          |                       |
          +-----------+-----------+
                      |
                      v
                    Build
                      |
                      v
              Application Output
                      |
                      v
                 Runtime Load
                      |
                      v
               In-Memory State
                      |
              +-------+-------+
              |               |
              v               v
       Function Runtime    Renderer
              |               |
              +-------+-------+
                      |
                      v
                 Application
```

```text
Game
  = Application type

Editor
  != Distribution

Runtime
  != Editor
```

---

## 3. Project Working Directory

```text
<Project>/
├─ project.sqlite
├─ functions/
├─ assets/
│  ├─ image/
│  ├─ audio/
│  ├─ font/
│  ├─ shader/
│  └─ other/
├─ scripts/
├─ config/
├─ build/
└─ build.configuration.json
```

```text
Project
  = Working Directory

Structured Data
  = project.sqlite

Program
  = functions/
  = scripts/

Binary Asset
  = assets/

Output
  = build/

Build / Export Selection
  = build.configuration.json (§31 Build Configuration Persistence)
```

`.github/` はApplication Repositoryのfileであり、Function Scan / Asset Scan / Build / Exportの対象外、Authoring Persistent (§32) にも含めない。Editorが書くのはGitHub Actions Template.md §6 Workflow Scaffoldの明示操作による`.github/workflows/<file>`の新規作成のみとする (既存fileを上書きしない)。

### Open

```text
Working Directory Select
        |
        v
Directory Scan
        |
        v
project.sqlite exists?
   |            |
  no           yes
   |            |
   v            v
Create        Open
   \            /
    +----------+
         |
         v
Editor DDL Scan
         |
         v
Schema Version Resolve
         |
         v
Migration Apply
         |
         v
Registry Load
         |
         +----------------+
         |                |
         v                v
Function Scan         Asset Scan
         |                |
         +--------+-------+
                  |
                  v
             Editor Ready
```

---

## 4. SQLite

```text
project.sqlite
├─ Editor Internal Schema
├─ Registry
├─ Physical Tables
├─ Raw Data
├─ Function Binding
├─ Function Dependency
├─ Renderer Binding
└─ Project Metadata
```

```text
SQLite
  = Authoring Storage

SQLite
  != Runtime Loop Storage
```

`Project Metadata`は`project.sqlite`が保持するcontent areaの分類であり、Coreは固定schemaを要求しない。Project Metadata専用のRegistry / Application Tableは定義しない。

```text
Project Metadata
  = project.sqlite content area
  != Core固定schema
  != Registry / Application Table
```

### Logical Namespace

SQLite Schema機能には依存しない。

```yaml
table_registry:
  schema: "items | logs"
```

```text
items
  = existence space

logs
  = time-series space

schema
  = logical namespace
  != SQLite schema
```

Physical Table名はRegistry Serviceでresolveする。

---

## 5. Editor DDL

```text
Editor Built-in DDL
  = Editor固定Schema

Registry DDL
  = Application Physical Schema
```

### Built-in DDL

```text
Editor
  |
  v
DDL Resource Scan
  |
  v
Schema Version Compare
  |
  v
Unapplied Migration
  |
  v
SQLite Transaction
  |
  v
Apply
```

例：

```text
ddl/
├─ 001_project.sql
├─ 002_registry.sql
├─ 003_function.sql
├─ 004_renderer.sql
└─ ...
```

### Registry DDL

```text
Registry Mutation
      |
      v
App Editor Registry Service
      |
      +--> UUID Complete
      |
      +--> OLD / NEW Diff
      |
      +--> Validate
      |
      +--> DDL Generate
      |
      v
SQLite Physical Schema
```

DB Triggerは使用しない。

---

## 6. Registry Service

```text
Authority
  = Registry

Mutation Executor
  = App Editor Registry Service

Physical Schema
  = Registry Projection
```

### Table

```text
INSERT
  -> CREATE TABLE

UPDATE
  -> OLD / NEW diff
  -> ALTER / Migration

SCHEMA CHANGE (items <-> logs)
  -> Physical Table名のresolve結果を変更 (§4 Logical Namespace)
  -> Physical Table rename (Raw Dataを保持)

DELETE
  -> DROP TABLE
  -> Logical dependency cleanup
```

`table_registry.schema` (§4 Logical Namespace / §8) はTable作成時に選択でき、作成後も変更できる。schemaの変更はTable UUID・Column・Raw Data・Relation / Bindingの参照 (UUID) を変更しない。変更後のPhysical Table名が既存Physical Tableと衝突する場合はmigration rejectとする。

### Column

```text
ADD
  -> ADD COLUMN

RENAME
  -> RENAME COLUMN

DELETE
  -> DROP COLUMN

KIND CHANGE
  -> Type migration

NOT NULL CHANGE
  -> Constraint migration

UNIQUE CHANGE
  -> Unique Index migration
  -> 既存Raw Dataに重複値がある場合 -> migration reject
```

### Transaction

```text
BEGIN

Registry Validate
      |
      v
Registry Mutation
      |
      v
DDL Migration
      |
      v
Physical Schema Validate
      |
      v
COMMIT
```

```text
Failure
  -> ROLLBACK

Invalid existing data
  -> migration reject

Physical Schema
  -> Registryへ逆生成しない
```

### Registry Validate

Registry Service (§6 Transaction の Registry Validate) が既に適用している名前・Identity・参照の規則を明記する。本節は既存実装・既存テストの記述であり、規則を追加・変更しない (PR #264 Owner決定 G-3)。

```text
名前 (Physical名の規則、project.sqlite の Physical名 resolver)
  schema           = items | logs (§4 Logical Namespace)
  table name       = ^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$
  column name      = ^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$
  column name uuid = 予約 (Row Identity の Physical column、§7 Row Identity)。Registry Column にしない
  label            = 制約なし (Human Display)

Physical Table
  = <schema>__<name>
  = 同じ Physical Table名に resolve する Table を2つ持たない (同名でも schema が異なれば別Table)
  = project.sqlite に同名の Physical object (Registry system / Core storage の table を含む) が有る -> reject
  = rename / schema変更後の Physical Table名が既存と衝突する -> migration reject (§6 Table)

Column
  = 同じTable内で同じ Physical column名に resolve する Column を2つ持たない
  = kind / element_kind / enum / unique の組合せは §8 kind / Array / Unique、§11 の規則

Identity
  = table_registry / enum_registry / relation_registry の uuid は各 Registry 内で一意
  = 同じTable内の column uuid は一意
  = name は一意でなくてよい (registry.identity、§7)。Physical名の衝突だけを拒否する

enum_registry
  = values[].value は空でない text で、同じEnum内で一意
  = values[].label は text
  = group_tags は text の List
  = Table Column (enum / array of enum) から参照されている Enum は削除できない
  = Raw Data に保存されている値を values から除くと、その値を持つ行の検証で migration reject (§6 Transaction)

relation_registry
  = §10 Validate
```

根拠となる既存テスト: `test/common/registryPhysicalExpansion.test.ts` (Schema Validate / Column Validate)、`test/common/registryService.test.ts` (Registry Validate: unique physical table / column names, valid column names, reserved row identity)、`test/common/projectSqlite.test.ts` (physical table names reject ambiguous or unsafe identifiers)、`test/common/tableRegistry.test.ts`、`test/common/enumRegistry.test.ts`・`test/node/enumRegistry.test.ts` (duplicate value / non-empty value / referenced enum delete)、`test/node/registryEditor.test.ts` (保存済みの値の削除拒否)、`test/common/relationRegistry.test.ts` (いずれも `src/vs/workbench/contrib/primitiveAppEditor/` 配下)。

実装と本節の差異が見つかり、規則の変更が必要な場合は Owner 判断とする (本節を実装に合わせて黙って変更しない)。

### Registry JSON Import

Registry定義 (table_registry / enum_registry / relation_registry の entry) を JSON file から一括登録する Core 汎用機能 (PR #264 Owner決定 G-1)。JSON は入力であり正本ではない。登録後の正本は Registry (project.sqlite) であり、Import した file を参照・同期しない。Editor UI での手入力の経路 (Editor UI.md §9 Registry Definition Creation) は維持する。

```json
{
  "format": "primitive-app-editor.registry",
  "version": 1,
  "enum_registry": [ { "uuid": "...", "name": "...", "label": "...", "values": [ { "value": "...", "label": "..." } ], "group_tags": [] } ],
  "table_registry": [ { "uuid": "...", "schema": "items", "name": "...", "label": "...", "columns": [ { "uuid": "...", "name": "...", "label": "...", "kind": "text", "not_null": false, "unique": false, "writable": true, "searchable": false, "enum": null, "element_kind": null } ] } ],
  "relation_registry": [ { "uuid": "...", "name": "...", "label": "...", "main_table": "...", "relations": [ { "join_table": "...", "main_column": { "column_uuid": "..." }, "join_column": { "row_identity": true }, "relation_type": "inner" } ] } ]
}
```

```text
形式
  = UTF-8 JSON object。format / version は必須 (version 1 のみ)
  = 3つの配列は省略可 (省略 = 空)。全て空 -> reject (登録対象なし)
  = entry の field は §8 / §10 / §11 の field 名と型。index / created_at は指定しない (指定 -> reject)
      index      = 既存の末尾から file 内の順に採番する
      created_at = 登録時刻
  = 未知の key / 型違い / 重複した JSON key -> reject
  = function_registry / renderer_registry / Binding / Raw Data は対象外 (key が有れば reject)

UUID
  = 各 entry / column の uuid は省略可。省略 -> §7 Generate。指定 -> そのまま保持 (§7 Generate Keep)
  = file 内の参照 (column の enum、relation の main_table / join_table / column_uuid) は uuid で書く。
    参照される entry / column は uuid を指定する。参照先は同じ file 内または既存 Registry の entry
  = file 内の uuid の重複 / 既存 Registry の uuid と同じ uuid -> reject (Import は追加だけを行い、既存定義を更新・置換しない)

Validation
  = Registry Service の Registry Validate (本節の前の §6 Registry Validate、§8 / §10 Validate / §11) と同じ規則。Import 専用の規則を作らない
  = 既存 Registry の定義と合わせた状態で検証する (Physical Table名の衝突、参照の解決)

Transaction
  = enum_registry -> table_registry -> relation_registry の順に、1 つの Registry Service transaction (§6 Transaction) で
    Registry Mutation と DDL Migration (CREATE TABLE) を行う
  = いずれかが失敗 -> ROLLBACK。Registry / Physical Table / Raw Data を一切変更しない (部分登録しない)
  = 成功時の結果 = 登録した Table / Enum / Relation の件数と name

拒否理由
  = file 内の位置 (例 table_registry[1].columns[2].kind) と理由。UUID を利用者向けの文言に含めない (Editor UI.md §19)
```

入口は Editor UI.md §9 Registry JSON Import。

---

## 7. UUID Identity

```text
UUID
  = Machine Identity

name
  = Human Identifier

label
  = Human Display
```

```text
Storage
  = UUID

Editor Display
  = name / label

Runtime
  = UUID -> Memory Address resolve
```

UUIDはEditor上で原則表示しない。

例外として、Relation (§10) を持たない`uuid` kind列の値はApplication Dataであり、解決すべき人間向けlabelが存在しないため、UUID形式の値として表示・入力する (§25 Kind Dispatch)。Registry / Raw Data行自身のMachine Identityはこの例外に含めない。

### Row Identity

Raw Data行 (Physical Table Row) は自動生成されるUUIDをMachine Identityとして持つ。これをRow Identityと呼ぶ。

```text
Row Identity
  = Raw Data行のMachine Identity (Physical column uuid)
  = 行作成時に自動生成する (§7 Generate)
  != Registry Column (table_registry.columnsに含まれない)
  != 利用者が入力する値

uuid kind列
  = Registry Column
  = 他行のRow Identity等を値として保持してよいApplication Data
```

Row IdentityはRelation (§10) のJOIN対象として参照できる。Row Identity自体をInspector等で編集する入力Controlは持たない。

### Generate

```text
Registry INSERT
      |
      v
UUID missing?
  |       |
 yes      no
  |       |
  v       v
Generate  Keep
```

SeedでUUID手入力を要求しない。

### Rename

```text
Before

column:
  uuid: A
  name: fatigue

After

column:
  uuid: A
  name: tiredness
```

```text
uuid same
  -> rename

uuid different
  -> delete + add
```

---

## 8. table_registry

```yaml
table_registry:
  uuid: uuid
  index: int
  schema: "items | logs"
  name: text
  label: text

  columns:
    json:
      - uuid: uuid
        index: int
        name: text
        label: text
        kind: text
        not_null: bool
        unique: bool
        writable: bool
        searchable: bool
        enum: enum_registry.uuid | null
        element_kind: text | null

  created_at: timestamp
```

`unique`の既定値はfalse、`element_kind`は`kind: array`の列のみ値を持ち、それ以外の列ではnullとする。既存列はmigrationで`unique: false` / `element_kind: null`を補完する。

### kind

```text
uuid
text
int
double
bool
date
timestamp
enum
json
array
```

### Array

`array`は同一kindの値の順序付きListであり、`json`とは別の独立したkindとする。

```text
array
  = element_kindの値の順序付きList
  != json (任意構造)

element_kind
  = uuid | text | int | double | bool | date | timestamp | enum
  = array / json は指定不可 (入れ子のListを持たない)
  = enum の場合、列の enum (enum_registry.uuid) を要素のEnumとする

値
  = 要素のList (空Listは値)
  = not_null は List自体の有無に適用する
  = 要素の null は持たない
```

各要素は`element_kind`のkindと同じ検証・Semantic Typeに従う (enum要素はEnum定義内の値、timestamp要素は§8 Date / Timestamp)。`array`列はRelation (§10) のmain_column / join_columnにできない。

### Unique

`unique: true`の列は、同一Table内で値が重複しないことをRegistryが定義する制約とする。

```text
unique
  = 同一Table内の非null値の重複を禁止する
  = null (absent) は重複とみなさない
  = kind: json / array の列には指定不可

Projection
  SQLite Physical Table -> UNIQUE INDEX
  PostgreSQL DDL        -> UNIQUE制約 (§31 PostgreSQL DDL)

Validation
  Registry Service      -> 既存Raw Dataの重複でmigration reject (§6 Column)
  Raw Data Save         -> 重複値を保存前にreject (Editor UI.md §6 Inline Validation)
  生成API               -> 一意制約違反を 409 ProblemDetails で返す (§31 Request Validation)
```

### Writable

`writable`は、Runtimeでその列の値を変更できるかを定義するRegistry Metadataとする。Authoring (Editorでの初期Raw Data制作) の編集可否ではない。

```text
Authoring (Data Grid / Registry Driven Inspector の Raw Data 行)
  = writable の値に関わらず、全 Registry Column の値を入力・保存できる (Row Draft の INSERT、既存行の UPDATE)
  = kind / not_null / unique / enum / UUID形式等の Validation は writable に関わらず同じ規則で適用する
  = Row Identity (§7) は自動生成であり、writable に関わらず編集対象にしない

Runtime
  = writable: false の列を変更対象にしない既存の制限を維持する
      Function Binding の書込target候補 (Editor UI.md §11)、Debug Viewer の Direct Manipulation (§39)
  = Application 固有の書込権限 (利用者の役割等) は Application の責務 (§39)
```

### Semantic Type

```text
uuid
  -> identity / relation value

text
  -> string

int
  -> integer

double
  -> floating point

bool
  -> boolean

date
  -> date value

timestamp
  -> timestamp value

enum
  -> text value + enum_registry metadata

json
  -> structured value

array
  -> element_kind値の順序付きList
```

### Date / Timestamp

`timestamp`は時点 (instant)、`date`は暦日を表し、責務を分離する。

```text
timestamp
  = 時点
  = Server Side / Runtime / Storage では UTC を基準とする
  = 保存表現: ISO 8601 UTC (例 2026-12-01T01:00:00Z)
  = SQLite: UTCのISO 8601 text / PostgreSQL: TIMESTAMPTZ
  = タイムゾーン変換は Frontend (Editor UI / 生成Web UI) が入力時・表示時に行う

date
  = 暦日 (YYYY-MM-DD)
  = 時刻・タイムゾーンを持たない
  = タイムゾーン変換の対象にしない
  = SQLite: YYYY-MM-DD text / PostgreSQL: DATE
```

```text
例 (表示タイムゾーン Asia/Tokyo)
  入力 2026-12-01 10:00 (JST)
    -> 保存 / API / SQLite / PostgreSQL: 2026-12-01T01:00:00Z
    -> 表示: 2026-12-01 10:00 (JST)

  date 入力 2026-12-01 -> 保存 / 表示: 2026-12-01 (変換なし)
```

```text
Frontend
  = 入力されたローカル日時を、選択されたタイムゾーンで解釈して UTC へ変換する
  = 表示時に UTC 値を選択されたタイムゾーンへ変換する
  = 選択されたタイムゾーン: Editor は Editor UI.md §6 Date / Timestamp Input の設定、生成Web UI は利用者 (browser) のタイムゾーン

Server Side / Runtime / Storage
  = タイムゾーンを推測しない
  = オフセットを持たない timestamp 文字列を受け取った場合、UTCとして暗黙解釈せず reject する (§31 Request Validation)
```

---

## 9. Physical Table Expansion

```text
table_registry
      |
      v
Registry Service
      |
      v
Schema Validate
      |
      v
Column Validate
      |
      v
Kind Dispatch
      |
      v
DDL Generate
      |
      v
Physical Table
      |
      v
Raw Data
```

```text
Registry
   |
   | expand
   v
Physical Schema
   |
   | CRUD
   v
Raw Data
```

```text
Physical Schema
  != Authority

Registry
  = Authority
```

---

## 10. relation_registry

Relationは論理Relation。

Physical FKは生成しない。

```yaml
relation_registry:
  uuid: uuid
  index: int
  name: text
  label: text

  main_table: table_registry.uuid

  relations:
    json:
      - join_table: table_registry.uuid

        main_column:
          column_uuid: uuid        # Registry Column
          # または
          row_identity: true       # main_tableのRow Identity (§7 Row Identity)

        join_column:
          column_uuid: uuid        # Registry Column
          # または
          row_identity: true       # join_tableのRow Identity (§7 Row Identity)

        relation_type: "inner | left | right | full"

  created_at: timestamp
```

### Human Identity

Relationは他のRegistry (table_registry / enum_registry / function_registry / renderer_registry) と同じ人間向け識別・表示規則 (§7) に従う。

```text
uuid
  = Machine Identity (Binding / Resolver / Build Projectionの参照はUUIDのまま)

name
  = Human Identifier (同名を許容する。registry.identity)

label
  = Human Display (空の場合はnameを表示する)
```

新規作成時のnameは他のRegistry定義と同じ既定名規則で補完する。name / label導入前に作成された既存Relationは、migrationで既定名規則によるnameを補完し、labelを空とする。UUID・main_table・relationsは変更しない。Side Bar / Editor Tab / InspectorはRelationをname / labelで表示し、main table名だけで代替しない (Editor UI.md §19 Item Identity)。

### Row Identity Join

main_column / join_columnは、Registry Column (`column_uuid`) またはそのTableのRow Identity (`row_identity: true`) のどちらか一方を参照する。

```text
column reference
  = { column_uuid } | { row_identity: true }
  = 両方の指定 / どちらも未指定 -> invalid

Row Identity
  = Registry Columnではない行のMachine Identity (§7 Row Identity)
  = kind uuid として扱う

kind整合
  = 一方がRow Identityの場合、他方は kind uuid の列であること
  = main_column / join_column の両方を Row Identity にしない

Physical FK
  = 生成しない (Logical JOINのまま)
```

典型例: `stocks_verification.target` (uuid列) = `stock_config` のRow Identity。

### Resolve

```text
relation_registry
        |
        v
UUID Resolve
        |
        v
Table / Column Resolve (row_identity -> Physical column uuid)
        |
        v
App Editor Query Resolver
        |
        v
Logical JOIN
```

### Validate

```text
main_table exists
join_table exists
main_column exists (column_uuid が main_table に存在、または row_identity)
join_column exists (column_uuid が join_table に存在、または row_identity)
column reference は column_uuid / row_identity のどちらか一方
Row Identity と結合する相手側の列は kind uuid
main_column / join_column の両方が Row Identity でない
array / json 列を main_column / join_column にしない
relation_type valid
```

```text
SQLite FK
  = none
```

---

## 11. enum_registry

```yaml
enum_registry:
  uuid: uuid
  index: int
  name: text
  label: text
  values:
    - value: text
      label: text
  group_tags: text[]
  created_at: timestamp
```

### Physical

```text
Registry kind
  = enum

Physical Value
  = text

Physical FK
  = none
```

### Usage

```text
enum_registry
├─ Editor Select
├─ Display Label
├─ Input Validation
└─ Registry Metadata
```

`group_tags`はEnumを分類するRegistry Metadata (text List) である。Registry Driven Inspector (Editor UI.md §6) でEnum定義のPropertyとして追加・削除・編集し、Registry Service経由で保存する。CoreはタグにApplication固有の意味を与えない。

Input Validation: `enum`列 (および`element_kind: enum`の`array`要素) の値は、Editor Save・Build Seed・生成API (§31 Request Validation) のいずれでも`values[].value`に含まれる値のみ有効とする。

---

## 12. Raw Data

Raw DataはPhysical TableのRow。

```yaml
player:
  uuid: ...
  size: 1.0
  speed: 4.0
  fatigue: 0.0
  recovery: 0.0

enemy:
  uuid: ...
  hp: 50
  speed: 1.2
  size: 0.8

map:
  uuid: ...
  width: 100
  height: 20
```

```text
Registry
  = Abstract

Physical Table
  = Schema Projection

Raw Row
  = Concrete Application Data
```

---

## 13. Function

```text
Function Primitive
  = Code

Function Definition
  = Registry

Function Binding
  = Concrete Definition

Function Instance
  = Runtime Memory

Function Output
  = Runtime Memory
```

```text
Function Code
      |
      v
Function Registry
      |
      v
Function Binding
      |
      v
Build / Runtime Load
      |
      v
Execution Plan
      |
      v
Function Instance
```

Function実行値はSQLiteへ逐次保存しない。

---

## 14. function_registry

```yaml
function_registry:
  uuid: uuid
  index: int

  name: text
  label: text
  executor: text
  source: text | null    # 登録元Function Definition DeclarationのWorking Directory相対path (§30)。Declaration由来でないentryはnull

  input:
    json:
      - name: text
        kind: text

  constructor:
    json:
      - name: text
        kind: text
        default: any

  parameters:
    json:
      - name: text
        kind: text
        default: any

  output:
    json:
      kind: text

  created_at: timestamp
```

---

## 15. Function Definition Contract

```yaml
function:
  name:
  formula:
  constructor:
  signature:
  input:
  parameters:
  output:
  implementation:
```

```text
Runtime
  -> 未定義Formulaを補完しない

Registry
  -> Codeに存在しないexecutorを許可しない
```

### Registry Conformance

function_registry entryのinput / constructor / parameters / outputは、そのexecutorが参照するCode PrimitiveのFunction Definition Contract (§16 / §17) と一致しなければならない。Registryはexecutorを選ぶだけで、Code Primitiveの契約を変更・拡張しない。

```text
Conformance
  = input / constructor / parameters の各listが、Code Primitiveと同じ name 集合を持つ (順序は問わない)
  = 同名要素の kind が一致する (Kind Variableは §15 Kind Variable に従う)
  = output.kind が一致する
  = constructor / parameters の default は Registry側で指定してよい
      指定値は当該kindの値でなければならない
      未指定の場合は Code Primitive の default を用いる (Evaluate時、§16 Linear と同じ)

Conformance違反
  Function Scan (§30 Function Definition Declaration)
    -> 当該Declarationを登録・更新しない (Declaration単位の診断、Reject reason = contract mismatch)
    -> Project Open / Scan は失敗させない
  登録済みentry (Declaration導入前 / Fixture等)
    -> 当該entryを参照するFunction BindingのRuntime Load (Execution Plan) / Build Validation (Function Executor Validate) を reject
    -> 参照されないentryは Project Open を失敗させない
```

```text
Registry name
  = Human Identifier (§7、同名を許容)
  != Primitive選択キー

Registry executor
  = Code Primitive Identity (Dispatcherの選択キー、§18)
```

### Kind Variable

Code Primitiveは、複数のkindで同じFormulaを持つ場合に限り、Kind Variable `T` を持てる。`T` は登録時 (Declaration / function_registry entry) に1つの具体kindへ確定し、Registryには具体kindのみを保存する。

```text
Kind Variable T
  = Code Primitive契約上の kind placeholder
  = 許容kind集合を Code Primitive が定義する
  = 1 entry 内の T はすべて同じ具体kindに確定する
  -> 異なるkindへの確定 / 許容集合外のkind -> Conformance違反

Registry
  = 確定後の具体kindのみ (Tを保存しない)

Runtime / Target Merge
  = 確定後の output.kind で Merge Dispatch (§21) する
```

---

## 16. Linear

### Formula

```text
y = ax + b
```

### Constructor

```text
subtract_b: bool
```

### Runtime Formula

```text
subtract_b == false
  y = ax + b

subtract_b == true
  y = ax - b
```

### Signature

```text
Linear(subtractB)

Evaluate(a, x, b) -> double
```

### C#

以下は Linear の契約を示す C# 表現である。Build が統合する C# 実装の正本は Primitive Library の csharp/Linear.cs (§17 Primitive Library) とする。

```csharp
public sealed class Linear
{
    private readonly bool _subtractB;

    public Linear(bool subtractB)
    {
        _subtractB = subtractB;
    }

    public double Evaluate(double a, double x, double b)
    {
        return a * x + (_subtractB ? -b : b);
    }
}
```

### Registry

```yaml
linear:
  executor: "Linear"

  input:
    - name: x
      kind: double

  constructor:
    - name: subtract_b
      kind: bool
      default: false

  parameters:
    - name: a
      kind: double
      default: 1

    - name: b
      kind: double
      default: 0

  output:
    kind: double
```

---

## 17. Function Catalog

```text
数学系
  Linear / Sin / Exp / Logistic / Noise

State系
  Set / Add / Clamp / Toggle / Compare

Input系
  Key / Axis / Pointer / Action

Spatial系
  Move / Rotate / Scale / Distance

Event系
  Trigger / Gate / Delay / Repeat

Story系
  Dialogue / Choice / Branch / Flag

Data系
  Query / Filter / Aggregate / Snapshot

Persistence系
  Save / Load
...  
```

### Persistence Primitive

Persistence系PrimitiveはRuntime State Persistence (`explicit only`、§32) の明示的なSave / Loadを既存のFunction / Function Bindingで表現する。Function Bindingのexecution / source / targetのみで配線し、Function Bindingへtrigger / operation専用fieldを追加しない (`Editor UI.md` §11 Function Runtime / Persistence Binding)。

```text
Save
  = 入力値を registry.current へ UPSERT し Save Event (logs.savedata) を記録する (§32 Save / Load Operation)
  Parameters: key (text) = registry.current.key

Load
  = registry.current の key の data を出力する
  Parameters: key (text) = registry.current.key
  Output -> Function Bindingのtarget (Runtime State)
```

#### Function Definition Contract (Save / Load)

Save / Loadは§15 Function Definition Contractに従うPrimitiveとする。Save / LoadのFunction実行はStorageを直接操作せず、Runtime HostへのPersistence Request (§22 Persistence Request) を発行する。

Save:

```text
Formula
  = Persistence Request { operation: save, key, data } を発行する
  output = Runtime HostのStorage commit結果 (成功 true / 失敗 false)
         次frameでtargetへ反映する (§22 Persistence Result Reflection)

Constructor
  = なし

Signature
  Save()
  Evaluate(data, key) -> bool

Input
  data: json

Parameters
  key: text  (= registry.current.key)

Output
  kind: bool  (= 永続化成功可否)
```

```yaml
save:
  executor: "Save"
  input:
    - name: data
      kind: json
  constructor: []
  parameters:
    - name: key
      kind: text
  output:
    kind: bool
```

Load:

```text
Formula
  = Persistence Request { operation: load, key } を発行する
  output = Runtime Hostが registry.current から読み出した key の data
         次frameでtargetへ反映する (§22 Persistence Result Reflection)

Constructor
  = なし

Signature
  Load()
  Evaluate(key) -> json

Input
  = なし

Parameters
  key: text  (= registry.current.key)

Output
  kind: json
```

```yaml
load:
  executor: "Load"
  input: []
  constructor: []
  parameters:
    - name: key
      kind: text
  output:
    kind: json
```

```text
Save output true
  = Runtime HostによるStorage commit (registry.current UPSERT + logs.savedata Save Event) の成功後にのみ確定する
  != Persistence Request発行時点の値

Save output false
  = Storage Operationの失敗 (ROLLBACK、§32 Transaction / Integrity)

key
  = Application-defined current identity (§32 Save Identity)
  = 他のparameterと同じsource (constant / state / ...) で解決する
  正規化後のkeyが空 (absent / '' / 空白のみ) のSave / Load Bindingは不正 (Load / Build reject、Inspector Inline Message)

Save / Load Binding
  = 通常のFunction Bindingと同じくtargetを必須とする
  Save target = bool Target
  Load target = json Target (merge: overwrite only、§21 Merge Dispatch)
```

Save / Loadは既存のFunction Binding (execution / inputs / parameters / target / merge) のみで表現し、Function Bindingへtrigger / operation / persistence専用fieldを追加しない。

Save / Loadの対象・timing・payload semanticsはApplication DefinitionのFunction Binding (execution.kind / source / target) が決め、EditorはSave / Load専用のApplication LogicやAutomatic Persistence Policyを持たない (§32、`Editor UI.md` §11)。

### Catalog Scope

Function Catalogの実装対象は上記に明示列挙された32種類 (数学系5 / State系5 / Input系4 / Spatial系4 / Event系4 / Story系4 / Data系4 / Persistence系2) とする。末尾の `...` は将来の追加余地を示すだけで、追加Primitiveの要件ではない。各PrimitiveのFunction Definition Contractは §16 Linear、§17 Persistence Primitive、および以下のCategory節が定義し、ここに定義されないFormulaを実装時に補完しない (§15)。

### Catalog Primitive Rules

Persistence系以外のCatalog Primitiveに共通の契約。

```text
Function
  = Value Producer (§21)
  = Evaluate(input, parameters) の純関数 (constructor値は Constructor Bind で固定、§22 Load)
  != frame間で保持する Function Instance 内部状態
  != Storage / Resolver / Renderer / Runtime Host へのアクセス

frame間の状態 (前回値 / 開始時刻 / 累積値 / Story進行)
  = Runtime State (Target) に保持する
  = 必要な値は既存Source (state / time / input / event / function_output、§19 Source) で入力する
  != Primitive固有の Runtime State field / Function Binding field の追加

時間 (Delay / Repeat 等)
  = source: time で frame time を入力する
  = 単位は Runtime Host が渡す frame time の単位に従う (Primitiveは単位を解釈しない)

入力 (Input系)
  = source: input (key = Application定義の入力名) で frame input の値を受け取る
  = 物理キー / ボタン / pointer device への割当は Application側の責務 (§19 Source)
  = frame input に key が無い場合の扱いは §22 Resolve Input の既存契約に従い、Primitiveは変更しない

event (Event系)
  = source: event (key) で当該frameの同名event列 (到着順、無ければ空列) を受け取る (§22)
```

```text
値の検証
  double 入力 / parameter = 有限数
  vector               = 1要素以上の有限数配列 (§21 Normalize)
  index (Story系)       = 整数値の有限数
  json                 = JSON値
  text の選択値 (constructor op 等) = Primitiveが列挙した値のみ

異常 (型不一致 / 範囲外の parameter / 次元不一致 / 非有限の結果)
  = Evaluate が失敗する
  -> 当該frameを reject する (§22 Execute: frameはatomic、Runtime State不変)
  != 既定値・0・null での暗黙補完
  (Primitive が「範囲外 -> 値」を Formula として定義したものは異常ではない)

output
  = output.kind の値 (§21 Merge Dispatch の kind)
  json output = 入力から切り離した値 (Runtime Memoryを alias しない)
```

```text
Runtime / Build 実行経路
  Runtime (Debug Viewer Preview 等の Runtime Host)
    = Execution Plan -> Function Instance -> Dispatcher (§18、executorで選択) -> Code Primitive
  Build Output
    = Primitive Library (§17 Primitive Library) の Execution Context ごとの言語実装を Build が統合する (§31 Primitive Library Integration)
    = Application コードに Core Primitive の再実装 (同名 IApplicationFunction 等) を要求しない
    = Build は Code Primitive の Program を新たに生成せず、Library Resource の実装を出力する
  契約の正本
    = 本節の Function Definition Contract (Runtime と Build Output、全言語実装で同じ Formula / 異常時契約、§17 Primitive Library Conformance)
```

各Category節のRegistry例は §14 function_registry の input / constructor / parameters / output を示す。§15 Registry Conformance により、登録entryはこの形と一致しなければならない。

### Math Primitive

数学系はdouble入力xからdoubleを出力する。

Sin:

```text
Formula
  y = amplitude * sin(frequency * x + phase) + offset   (角度は radian)

Constructor = なし
Signature   = Sin(); Evaluate(x, amplitude, frequency, phase, offset) -> double
Input       = x: double
Parameters  = amplitude: double = 1, frequency: double = 1, phase: double = 0, offset: double = 0
Output      = double
```

Exp:

```text
Formula
  y = a * e^(k * x) + b

Constructor = なし
Signature   = Exp(); Evaluate(a, k, x, b) -> double
Input       = x: double
Parameters  = a: double = 1, k: double = 1, b: double = 0
Output      = double
異常        = y が有限数でない (overflow) -> frame reject
```

Logistic:

```text
Formula
  y = limit / (1 + e^(-steepness * (x - midpoint)))

Constructor = なし
Signature   = Logistic(); Evaluate(x, limit, steepness, midpoint) -> double
Input       = x: double
Parameters  = limit: double = 1, steepness: double = 1, midpoint: double = 0
Output      = double
```

Noise (決定的な1次元 value noise。同じ seed / x は Runtime / Build で同じ値を返す):

```text
Formula
  s  = frequency * x
  i0 = floor(s), i1 = i0 + 1, t = s - i0
  r(i) = hash(i, seed) / 4294967295 * 2 - 1          ( [-1, 1] )
  u  = t * t * (3 - 2 * t)
  y  = amplitude * (r(i0) + (r(i1) - r(i0)) * u)

hash(i, seed)   (32bit unsigned、乗算は 2^32 で wrap)
  h = (i * 374761393 + seed * 668265263) mod 2^32     (i / seed は 32bit 2の補数として扱う)
  h = ((h xor (h >>> 13)) * 1274126177) mod 2^32
  h = h xor (h >>> 16)

Constructor = seed: double = 0  (整数値、-2^31 <= seed < 2^31)
Signature   = Noise(seed); Evaluate(x, amplitude, frequency) -> double
Input       = x: double
Parameters  = amplitude: double = 1, frequency: double = 1
Output      = double
異常        = seed が範囲外 / 非整数、|frequency * x| >= 2^31 - 1 -> frame reject
```

```yaml
sin:
  executor: "Sin"
  input: [{ name: x, kind: double }]
  constructor: []
  parameters:
    - { name: amplitude, kind: double, default: 1 }
    - { name: frequency, kind: double, default: 1 }
    - { name: phase, kind: double, default: 0 }
    - { name: offset, kind: double, default: 0 }
  output: { kind: double }

exp:
  executor: "Exp"
  input: [{ name: x, kind: double }]
  constructor: []
  parameters:
    - { name: a, kind: double, default: 1 }
    - { name: k, kind: double, default: 1 }
    - { name: b, kind: double, default: 0 }
  output: { kind: double }

logistic:
  executor: "Logistic"
  input: [{ name: x, kind: double }]
  constructor: []
  parameters:
    - { name: limit, kind: double, default: 1 }
    - { name: steepness, kind: double, default: 1 }
    - { name: midpoint, kind: double, default: 0 }
  output: { kind: double }

noise:
  executor: "Noise"
  input: [{ name: x, kind: double }]
  constructor: [{ name: seed, kind: double, default: 0 }]
  parameters:
    - { name: amplitude, kind: double, default: 1 }
    - { name: frequency, kind: double, default: 1 }
  output: { kind: double }
```

### State Primitive

State系はRuntime State (Target) へ書く値を作る。読み出す現在値は source: state で入力し、書き込みは Function Binding の target / merge (§21) が行う。

```text
Set
  Formula     = output = value  (値の代入。json は切り離した値)
  Constructor = なし
  Signature   = Set(); Evaluate(value) -> T
  Input       = value: T
  Parameters  = なし
  Output      = T
  T (Kind Variable、§15) = double | vector | quaternion | bool | text | json

Add
  Formula     = output = value + amount
  Constructor = なし
  Signature   = Add(); Evaluate(value, amount) -> double
  Input       = value: double
  Parameters  = amount: double = 1
  Output      = double

Clamp
  Formula     = output = min(max(x, min), max)
  Constructor = なし
  Signature   = Clamp(); Evaluate(x, min, max) -> double
  Input       = x: double
  Parameters  = min: double = 0, max: double = 1
  Output      = double
  異常        = min > max -> frame reject

Toggle
  Formula     = output = not value
  Constructor = なし
  Signature   = Toggle(); Evaluate(value) -> bool
  Input       = value: bool
  Parameters  = なし
  Output      = bool

Compare
  Formula
    eq = |a - b| <= epsilon      ne = not eq
    lt = a < b   le = a <= b   gt = a > b   ge = a >= b   (epsilon は eq / ne のみに作用)
  Constructor = op: text = "eq"  (eq | ne | lt | le | gt | ge)
  Signature   = Compare(op); Evaluate(a, b, epsilon) -> bool
  Input       = a: double
  Parameters  = b: double = 0, epsilon: double = 0
  Output      = bool
  異常        = op が列挙外 / epsilon < 0 -> frame reject
```

```yaml
set:
  executor: "Set"
  input: [{ name: value, kind: T }]     # 登録時に具体kindへ確定 (例 double)
  constructor: []
  parameters: []
  output: { kind: T }

add:
  executor: "Add"
  input: [{ name: value, kind: double }]
  constructor: []
  parameters: [{ name: amount, kind: double, default: 1 }]
  output: { kind: double }

clamp:
  executor: "Clamp"
  input: [{ name: x, kind: double }]
  constructor: []
  parameters:
    - { name: min, kind: double, default: 0 }
    - { name: max, kind: double, default: 1 }
  output: { kind: double }

toggle:
  executor: "Toggle"
  input: [{ name: value, kind: bool }]
  constructor: []
  parameters: []
  output: { kind: bool }

compare:
  executor: "Compare"
  input: [{ name: a, kind: double }]
  constructor: [{ name: op, kind: text, default: "eq" }]
  parameters:
    - { name: b, kind: double, default: 0 }
    - { name: epsilon, kind: double, default: 0 }
  output: { kind: bool }
```

### Input Primitive

Input系はApplication定義のframe input値 (source: input) をRuntimeで扱う値へ正規化する。入力値の形はApplication / Runtime Hostが決め、Primitiveは下記の形のみを受け付ける。

```text
Key normalization (Key / Action 共通)
  bool          -> そのまま
  有限数         -> value != 0
  その他         -> 異常 (frame reject)

Key
  Formula     = output = Key normalization(value)   (押下中か)
  Constructor = なし
  Signature   = Key(); Evaluate(value) -> bool
  Input       = value: json
  Parameters  = なし
  Output      = bool

Axis
  Formula
    v = clamp(value, -1, 1)
    output = (|v| < dead_zone ? 0 : v) * scale
  Constructor = なし
  Signature   = Axis(); Evaluate(value, dead_zone, scale) -> double
  Input       = value: json   (有限数のみ。bool / その他は異常)
  Parameters  = dead_zone: double = 0  (0 <= dead_zone < 1)、scale: double = 1
  Output      = double

Pointer
  Formula     = output = [x, y]
  Constructor = なし
  Signature   = Pointer(); Evaluate(value) -> vector
  Input       = value: json   ([x, y] または { x, y }、x / y は有限数。その他は異常)
  Parameters  = なし
  Output      = vector (2要素)

Action
  Formula
    current = Key normalization(value)
    pressed  = current and not previous
    released = not current and previous
    held     = current
  Constructor = phase: text = "pressed"  (pressed | released | held)
  Signature   = Action(phase); Evaluate(value, previous) -> bool
  Input       = value: json, previous: bool
  Parameters  = なし
  Output      = bool
  previous    = 直前frameの押下状態。Key の出力を書いた Target を source: state で入力する
               (state は frame開始時の Current State を読む、§22)
```

```yaml
key:
  executor: "Key"
  input: [{ name: value, kind: json }]
  constructor: []
  parameters: []
  output: { kind: bool }

axis:
  executor: "Axis"
  input: [{ name: value, kind: json }]
  constructor: []
  parameters:
    - { name: dead_zone, kind: double, default: 0 }
    - { name: scale, kind: double, default: 1 }
  output: { kind: double }

pointer:
  executor: "Pointer"
  input: [{ name: value, kind: json }]
  constructor: []
  parameters: []
  output: { kind: vector }

action:
  executor: "Action"
  input:
    - { name: value, kind: json }
    - { name: previous, kind: bool }
  constructor: [{ name: phase, kind: text, default: "pressed" }]
  parameters: []
  output: { kind: bool }
```

### Spatial Primitive

Spatial系はvector / quaternionを扱う。quaternionは §21 と同じ [x, y, z, w] とする。

```text
Move
  Formula     = output = position + velocity * dt   (要素ごと)
  Constructor = なし
  Signature   = Move(); Evaluate(position, velocity, dt) -> vector
  Input       = position: vector, velocity: vector
  Parameters  = dt: double = 1
  Output      = vector
  異常        = position / velocity の要素数不一致 -> frame reject

Rotate
  Formula
    n = axis / |axis|
    output = [n.x * sin(angle / 2), n.y * sin(angle / 2), n.z * sin(angle / 2), cos(angle / 2)]
  Constructor = なし
  Signature   = Rotate(); Evaluate(axis, angle) -> quaternion
  Input       = angle: double  (radian)
  Parameters  = axis: vector = [0, 0, 1]
  Output      = quaternion
  異常        = axis が3要素でない / 長さ0 -> frame reject

Scale
  Formula     = output = value * factor   (要素ごと)
  Constructor = なし
  Signature   = Scale(); Evaluate(value, factor) -> vector
  Input       = value: vector
  Parameters  = factor: double = 1
  Output      = vector

Distance
  Formula     = output = sqrt(Σ (a_i - b_i)^2)
  Constructor = なし
  Signature   = Distance(); Evaluate(a, b) -> double
  Input       = a: vector, b: vector
  Parameters  = なし
  Output      = double
  異常        = 要素数不一致 -> frame reject
```

```yaml
move:
  executor: "Move"
  input:
    - { name: position, kind: vector }
    - { name: velocity, kind: vector }
  constructor: []
  parameters: [{ name: dt, kind: double, default: 1 }]
  output: { kind: vector }

rotate:
  executor: "Rotate"
  input: [{ name: angle, kind: double }]
  constructor: []
  parameters: [{ name: axis, kind: vector, default: [0, 0, 1] }]
  output: { kind: quaternion }

scale:
  executor: "Scale"
  input: [{ name: value, kind: vector }]
  constructor: []
  parameters: [{ name: factor, kind: double, default: 1 }]
  output: { kind: vector }

distance:
  executor: "Distance"
  input:
    - { name: a, kind: vector }
    - { name: b, kind: vector }
  constructor: []
  parameters: []
  output: { kind: double }
```

### Event Primitive

Event系はevent列・bool信号・frame timeから、そのframeで成立する信号を出力する。開始時刻等のframe間状態はTargetに保持し source: state で入力する (§17 Catalog Primitive Rules)。

```text
Trigger
  Formula     = output = (events の要素数 > 0)   (当該frameに key の event が発生したか)
  Constructor = なし
  Signature   = Trigger(); Evaluate(events) -> bool
  Input       = events: json  (source: event の event列。配列以外は異常)
  Parameters  = なし
  Output      = bool

Gate
  Formula     = output = signal and open
  Constructor = なし
  Signature   = Gate(); Evaluate(signal, open) -> bool
  Input       = signal: bool
  Parameters  = open: bool = true
  Output      = bool

Delay
  Formula     = output = (time - start >= duration)
  Constructor = なし
  Signature   = Delay(); Evaluate(time, start, duration) -> bool
  Input       = time: double  (source: time)
  Parameters  = start: double = 0, duration: double = 0
  Output      = bool
  異常        = duration < 0 -> frame reject

Repeat
  Formula
    time < start  -> output = 0
    time >= start -> output = floor((time - start) / interval)   (完了した interval の回数)
  Constructor = なし
  Signature   = Repeat(); Evaluate(time, start, interval) -> double
  Input       = time: double  (source: time)
  Parameters  = start: double = 0, interval: double = 1
  Output      = double
  異常        = interval <= 0 -> frame reject
```

```yaml
trigger:
  executor: "Trigger"
  input: [{ name: events, kind: json }]
  constructor: []
  parameters: []
  output: { kind: bool }

gate:
  executor: "Gate"
  input: [{ name: signal, kind: bool }]
  constructor: []
  parameters: [{ name: open, kind: bool, default: true }]
  output: { kind: bool }

delay:
  executor: "Delay"
  input: [{ name: time, kind: double }]
  constructor: []
  parameters:
    - { name: start, kind: double, default: 0 }
    - { name: duration, kind: double, default: 0 }
  output: { kind: bool }

repeat:
  executor: "Repeat"
  input: [{ name: time, kind: double }]
  constructor: []
  parameters:
    - { name: start, kind: double, default: 0 }
    - { name: interval, kind: double, default: 1 }
  output: { kind: double }
```

### Story Primitive

Story系はApplication定義のStory Data (json / text) から表示・分岐の値を選ぶ。Storyの内容・進行規則・Flagの意味はApplication Responsibilityであり、Coreは解釈しない。進行位置 (index) やFlagはTargetに保持する。

```text
Dialogue
  Formula
    0 <= index < length(lines) -> output = lines[index]
    それ以外                    -> output = ""   (台詞の終端)
  Constructor = なし
  Signature   = Dialogue(); Evaluate(lines, index) -> text
  Input       = lines: json  (text の配列。それ以外は異常)
  Parameters  = index: double = 0  (整数値。非整数は異常)
  Output      = text

Choice
  Formula
    0 <= selection < length(options) -> output = options[selection]
    それ以外                          -> output = null   (未選択)
  Constructor = なし
  Signature   = Choice(); Evaluate(options, selection) -> json
  Input       = options: json (配列。それ以外は異常), selection: double (整数値。非整数は異常)
  Parameters  = なし
  Output      = json

Branch
  Formula     = output = condition ? when_true : when_false
  Constructor = なし
  Signature   = Branch(); Evaluate(condition, when_true, when_false) -> text
  Input       = condition: bool
  Parameters  = when_true: text = "", when_false: text = ""
  Output      = text

Flag
  Formula     = output = (flags が name を自身のkeyとして持ち、その値が true)
  Constructor = なし
  Signature   = Flag(); Evaluate(flags, name) -> bool
  Input       = flags: json  (object。null / 配列 / その他は異常)
  Parameters  = name: text  (前後空白を除去し、空は異常)
  Output      = bool
```

```yaml
dialogue:
  executor: "Dialogue"
  input: [{ name: lines, kind: json }]
  constructor: []
  parameters: [{ name: index, kind: double, default: 0 }]
  output: { kind: text }

choice:
  executor: "Choice"
  input:
    - { name: options, kind: json }
    - { name: selection, kind: double }
  constructor: []
  parameters: []
  output: { kind: json }

branch:
  executor: "Branch"
  input: [{ name: condition, kind: bool }]
  constructor: []
  parameters:
    - { name: when_true, kind: text, default: "" }
    - { name: when_false, kind: text, default: "" }
  output: { kind: text }

flag:
  executor: "Flag"
  input: [{ name: flags, kind: json }]
  constructor: []
  parameters: [{ name: name, kind: text }]
  output: { kind: bool }
```

### Data Primitive

Data系はRuntime Memory上のjson値 (record = JSON object の配列) を対象とする。

```text
Data Primitive Boundary
  = 入力は source: state / input / function_output 等で渡された json値のみ
  != SQLite / registry.current / Storage の直接操作 (§22、§24、§34)
  != Resolver Request / Dynamic Resolve の発行 (Resolver.md はEditorのRequest解決のAuthority)
  != frameごとの Query / Storage 読込
  Storageの値を使う場合は Load (§17 Persistence Primitive) 等の既存経路で Runtime State に読み込んだ値を入力する

record 比較
  scalar = text | 有限数 | bool | null
  eq / ne = scalar の厳密一致 (kindと値が同じ)。record が field を持たない場合は不一致
  lt / le / gt / ge = 両方が数、または両方が text の場合のみ比較。それ以外は不成立
  text の大小 = Unicode code point 列として code point 順に比較する (locale 非依存。等しい接頭辞では code point 数の少ない方が小さい)
               UTF-16 code unit 順は採らない (BMP外文字と U+E000..U+FFFF で順序が異なるため)。§17 Primitive Library Conformance の text 規則と同一
```

```text
Query
  Formula     = output = records のうち field の値が value に eq で一致する最初の record (無ければ null)
  Constructor = なし
  Signature   = Query(); Evaluate(records, field, value) -> json
  Input       = records: json  (object の配列。それ以外は異常)
  Parameters  = field: text (空は異常), value: json = null (scalar。それ以外は異常)
  Output      = json

Filter
  Formula     = output = records のうち field の値と value の比較 op が成立する record の配列 (元の順序)
  Constructor = op: text = "eq"  (eq | ne | lt | le | gt | ge)
  Signature   = Filter(op); Evaluate(records, field, value) -> json
  Input       = records: json
  Parameters  = field: text, value: json = null (scalar)
  Output      = json

Aggregate
  Formula
    count   = records の要素数
    sum     = field の値の総和 (空は 0)
    min / max / average = field の値の最小 / 最大 / 平均 (空は empty)
  Constructor = op: text = "count"  (count | sum | min | max | average)
  Signature   = Aggregate(op); Evaluate(records, field, empty) -> double
  Input       = records: json
  Parameters  = field: text = ""  (count 以外では必須。空は異常), empty: double = 0
  Output      = double
  異常        = count 以外で field の値が有限数でない record がある -> frame reject

Snapshot
  Formula     = output = value の切り離した複製 (評価したframeの値を固定する)
  Constructor = なし
  Signature   = Snapshot(); Evaluate(value) -> json
  Input       = value: json
  Parameters  = なし
  Output      = json
  利用        = execution.kind: event / input で評価し、target (json、overwrite) へ書くことで
               その時点の値を保持する
```

```yaml
query:
  executor: "Query"
  input: [{ name: records, kind: json }]
  constructor: []
  parameters:
    - { name: field, kind: text }
    - { name: value, kind: json, default: null }
  output: { kind: json }

filter:
  executor: "Filter"
  input: [{ name: records, kind: json }]
  constructor: [{ name: op, kind: text, default: "eq" }]
  parameters:
    - { name: field, kind: text }
    - { name: value, kind: json, default: null }
  output: { kind: json }

aggregate:
  executor: "Aggregate"
  input: [{ name: records, kind: json }]
  constructor: [{ name: op, kind: text, default: "count" }]
  parameters:
    - { name: field, kind: text, default: "" }
    - { name: empty, kind: double, default: 0 }
  output: { kind: double }

snapshot:
  executor: "Snapshot"
  input: [{ name: value, kind: json }]
  constructor: []
  parameters: []
  output: { kind: json }
```

### Primitive Structure

各Primitive：

```text
Formula
Constructor
Signature
Input
Parameters
Output
Implementation
```

### Primitive Library

Core Primitive (本節 Function Catalog の32 executor) の実装は、言語別DirectoryのPrimitive Libraryとして Core が供給する (Issue #286 Owner承認)。Function Definition Contract (§15、Formula / Constructor / Signature / Input / Parameters / Output / default / 異常時契約) は言語非依存の共通契約であり、各言語の実装はその契約に従う実装の1つにすぎない。§15–18 の意味論は変更しない。

```text
<contrib>/common/primitiveLibrary/        (<contrib> = src/vs/workbench/contrib/primitiveAppEditor)
├─ registry.ts                  Primitive Library Registry (§17 Primitive Library Registry)
├─ contract.ts                  言語非依存の Function Definition Contract data (32 executor、§15 / §16 / §17 Category節)
├─ typescript/                  TypeScript 実装 (Editor Preview / Web Frontend)
│   ├─ support.ts               言語内共通 support (値検証 / Kind Variable / 異常 等)
│   └─ <executor>.ts            1 executor = 1 file (例 linear.ts)
├─ csharp/                      C# 実装 (Web Backend)
│   ├─ Support.cs
│   └─ <Executor>.cs            (例 Linear.cs)
├─ dart/                        Dart 実装 (単独実行・検証のみ。統合先Build Targetなし)
│   ├─ support.dart
│   └─ <executor>.dart          (例 linear.dart)
├─ vectors/                     共通テストベクトル (§17 Primitive Library Conformance)
│   └─ <executor>.json
└─ primitiveLibraryResources.ts Library Resource (各言語 source の埋込み、下記)

tools/primitive-app-editor/primitive-library-conformance/
├─ csharp/                      vectors を C# 実装で実行する runner (dotnet test)
└─ dart/                        vectors を Dart 実装で実行する runner (dart test)
```

```text
配置の規則
  = Primitive Library は Code OSS の primitiveAppEditor contrib 内 (common layer) に置く。Code OSS 本体を変更しない
  = typescript/ は自己完結する
      import は typescript/ 内の相対 import のみ (vs/base 等 Editor 内部 module / Node built-in / npm package を import しない)
      Node 専用 global (process / require / Buffer / __dirname 等) / DOM 専用 API に依存しない
      -> Editor Preview (common layer) からそのまま import でき、Web Frontend (ブラウザ) へ source のまま統合できる
  = csharp/ は .NET 標準ライブラリのみに依存する。namespace / 型名は Library 固有とし、生成コード・Application コードの型名と衝突させない
  = dart/ は Dart 標準ライブラリ (dart:core / dart:math / dart:convert) のみに依存する。Flutter SDK に依存しない
  = conformance runner (dotnet / dart の project file) は src/ に置かず tools/ に置き、Library source を相対 path で参照する

Library Resource (primitiveLibraryResources.ts)
  = 各言語 Directory の source を { language, path, content } として埋め込む TypeScript module (§5 Built-in DDL の editorDdlResources と同じ方式)
  = Build はこの Resource から Application Output へ source を出力する (Editor 実行時に loose file を読まない)
  = Resource は Directory の source から決定的に生成する。Resource と Directory の内容不一致は test で検出し fail させる (drift check)
  = vectors/ と conformance runner は Resource に含めない (Application Output へ出力しない)

Editor Preview
  = typescript/ の実装を Code Primitive として Dispatcher (§18) が呼ぶ
  = 既存の functionPrimitive.ts / functionDispatcher.ts の公開 export・Dispatch 結果・異常時契約は維持する (実装の所在のみ Library へ移す)
```

Library の version・Release 配布・Application ごとの版固定 (Library Lock)・Editor 外 Build からの取得は Library Release.md (Issue #307) を SSOT とする。本節の配置・Resource embedding / drift check・Registry の Authority は変更しない。

Save / Load (§17 Persistence Primitive) も Library に含める。Library の Save / Load 実装は Persistence Request の生成 (§22 Persistence Request) までとし、Storage を直接操作しない。Persistence Request を処理する Runtime Host は Library の責務ではない (§32、生成Applicationの Persistence Host は §31 Persistence Host に従う)。

### Primitive Library Registry

Primitive Library Registry は、論理 executor ごとに言語別実装の参照を解決する Editor 共通の Registry である。

```yaml
primitive_library_registry:
  - executor: Linear              # function_registry.executor と同じ Code Primitive Identity (§15)
    category: math                # §17 Catalog Scope の Category
    implementations:
      - language: typescript
        path: typescript/linear.ts
        symbol: Linear            # 実装の公開名 (class / function)
        environments: [editor, browser]
      - language: csharp
        path: csharp/Linear.cs
        symbol: Linear
        environments: [dotnet]
      - language: dart
        path: dart/linear.dart
        symbol: Linear
        environments: [dart]
```

```text
責務分離 (Issue #286 追加Owner承認)
  Function Registry (function_registry、§14)
    = 何を実行するか: 論理 executor + Function Definition (Application の Authoring Data、project.sqlite)
  Execution Context (§19 Execution Context)
    = どこで実行するか: Application 側の利用箇所・実行先 (Function Binding)
  Primitive Library Registry
    = どの言語の実装を使うか: executor × language -> 実装参照 (Core、Editor の code)

Authority
  = Primitive Library Registry の Authority は Primitive App Editor Core (registry.ts、Editor の code) とする
  = project.sqlite / Working Directory / Build Configuration に保存しない。Application / Editor GUI から登録・変更しない
  = Function Scan (§30) は Primitive Library Registry を変更しない (参照のみ)

Identity / 一意性
  = executor は Registry 内で一意
  = (executor, language) は一意 (1 executor 1 language 1 実装)
  = path は Registry 内で一意。path が指す source は Library Resource に存在する
  = language ∈ { typescript, csharp, dart }。それ以外は Registry Validate reject
  = environments ⊆ 当該 language の許容 environment
      typescript: editor | browser   (Node 専用 API に依存しないため node 専用 environment を持たない)
      csharp:     dotnet
      dart:       dart               (Dart VM 単独実行。flutter は未対応 Target のため登録しない)

Catalog との対応
  = Registry の executor 集合 = Code Primitive catalog (§17 Catalog Scope の32 executor) と一致する
  = 全 executor が typescript 実装を持つ (Editor Preview の Code Primitive)
  = csharp / dart 実装は Catalog の32 executor すべてについて供給する (Issue #286 承認方針 6。欠落は Registry Validate reject)

Registry Validate (unit test、および Build の Function Executor Validate 前提として実行)
  = 上記一意性・language / environment 値・path 実在・Catalog 一致
  = contract.ts の Function Definition Contract と Code Primitive (typescript 実装) の definition が一致する
  -> 違反は Build を reject する (Registry 自身の不整合を Application 側で補わない)

Resolve (executor, language)
  = 一致する implementation を返す
  = 無い場合は Resolve 失敗 (missing implementation)。別 language の実装へ fallback しない
  = executor が Registry に無い場合は Resolve 失敗 (unknown executor)

Core Primitive と Application コードの区別
  = function_registry.executor が参照できるのは Primitive Library Registry の executor (Core Primitive) のみ (§15 / §30 Missing executor は従来どおり)
  = Application 固有処理は Application コード (§39 Application Code Boundary) として実装し、Core Primitive と同じ executor 名で実装を提供・上書きしない
      生成 C# API で IApplicationFunction の Executor が Core Primitive の executor と同じ場合 -> 起動時に reject (§31 Primitive Library Integration)
  = 名前衝突時の暗黙の上書き・優先順位による選択を行わない
```

### Primitive Library Conformance

各言語の実装は、同じ Function Definition Contract と共通テストベクトルで正常・境界・異常系を検証する。

```text
vectors/<executor>.json
  = executor ごとの case 列 (言語非依存の JSON)
  case
    = { name, kinds?, constructor, input, parameters, expect }
      kinds       = Kind Variable の確定 (§15 Kind Variable。例 { "T": "double" })
      constructor / input / parameters = JSON 値 (absent key は default を適用する case として扱う)
      expect      = { value: <JSON 値> } | { error: true }
  = 各 executor について 正常 / 境界 (default 適用・範囲端・空列 等) / 異常 (型不一致・範囲外・次元不一致・非有限) を含める
  = Save / Load は Persistence Request の内容 (operation / key / data) を expect とし、Storage commit 結果を含めない

Runner
  typescript = mocha test (Editor の test 経路)
  csharp     = tools/primitive-app-editor/primitive-library-conformance/csharp (dotnet test)
  dart       = tools/primitive-app-editor/primitive-library-conformance/dart (dart test)
  = 全 runner が同じ vectors/ を読み、case を書き換えない・skip しない
  = toolchain が無く runner を実行できない場合は「未実行」とし、成功に数えない

言語間の差異の扱い (全実装で同じ結果とする)
  数値      = IEEE 754 binary64 (double)。int / index は binary64 で表せる整数値として扱う
             四則・比較・min / max / clamp・Noise の整数 hash = bit 一致
             超越関数 (Sin / Exp / Logistic 等の標準ライブラリ由来の演算) = |actual - expect| <= 1e-12 * max(1, |expect|)
             非有限の結果 = 異常 (§17 Catalog Primitive Rules)。言語の NaN / Infinity をそのまま出力しない
  型        = bool / double / text / vector / quaternion / json の kind を JSON 値で表す。暗黙の型変換 (文字列 -> 数値 等) をしない
  default   = absent key は Function Definition Contract の default を適用する。null は absent と同一視しない
  Kind Variable = case の kinds で確定し、確定外の kind の値は異常
  JSON 値   = object の key 順を意味に含めない。output は入力から切り離した値 (alias しない)
  text      = Unicode code point 列として比較する。大小比較は code point 順 (locale 非依存。§17 Data Primitive の record 比較と同一)
  状態依存  = Primitive は純関数 (§17 Catalog Primitive Rules)。frame 間状態は case の input / parameters で与える
  異常      = 言語ごとの例外型は問わず「Evaluate 失敗」として一致すればよい。暗黙の既定値・0・null で補完しない
```

---

## 18. Function Dispatcher

Execution OrderはDispatcherへ持たせない。

```csharp
object Dispatch(string executor, FunctionArguments args)
{
    return executor switch
    {
        "Linear" => ExecuteLinear(args),
        "Sin"    => ExecuteSin(args),
        "Exp"    => ExecuteExp(args),
        _        => throw new UnknownFunctionException(executor)
    };
}
```

```text
Dispatcher
├─ Function Name Resolve
├─ Primitive Select
├─ Argument Dispatch
└─ Output Return
```

### Executor Dispatch

DispatcherはPrimitiveをfunction_registryの`executor` (Code Primitive Identity、§15 Registry Conformance) で選択する。Registryの`name`はHuman Identifier (§7、同名を許容) であり、Primitiveの選択に使わない。

```text
Function Name Resolve
  = Function Binding -> function_registry entry -> executor

Primitive Select
  = executor -> Code Primitive (§17 Function Catalogの実装済みexecutor)
  = Editor Preview の Code Primitive = Primitive Library Registry の typescript 実装 (§17 Primitive Library Registry)
  未知のexecutor -> UnknownFunctionException (Load時は Executor Resolve で reject、§22 Load)

例
  name: player_speed, executor: Linear  -> Linear
  name: linear,       executor: Linear  -> Linear
  同じ executor を参照する複数entry      -> 同じ Code Primitive (constructor / parameters / Binding は entry ごと)
```

```text
Dispatcher
  != Execution Planner
```

---

## 19. Function Binding

Function Bindingは具象Data。

```yaml
function_binding:
  uuid: uuid
  index: int

  function:
    uuid: function_registry.uuid

  constructor:
    subtract_b: true

  execution:
    kind: "tick | event | input"
    contexts: [frontend, backend]   # §19 Execution Context

  inputs:
    x:
      source: state
      address:
        table_uuid: uuid
        row_uuid: uuid
        column_uuid: uuid

  parameters:
    a:
      source: constant
      value: 0.1

    b:
      source: state
      address:
        table_uuid: uuid
        row_uuid: uuid
        column_uuid: uuid

  target:
    address:
      table_uuid: uuid
      row_uuid: uuid
      column_uuid: uuid

    merge:
      kind: overlay
```

### Source

```text
constant
state
input
time
progress
event
function_output
```

`input` / `event` sourceはApplication定義の入力名・イベント名を`key`で指定する。

```yaml
inputs:
  jump:
    source: input
    key: jump          # Application定義の入力名 (Debug Viewer Previewのframe inputと同じ名前)

  saved:
    source: event
    key: save_requested
```

```text
key
  = Application定義の入力 / イベントの名前 (text)
  != 物理キー / ボタン割当

物理キー / ボタン / Timerへの割当
  = Application側の責務
  != Editor / function_bindingのfield
```

Runtimeは各frameのinput / eventを`key`で解決する。同じ`key`を複数のFunction Bindingが参照してよい。

#### Key Normalization

`key`の正規形は、前後空白を除去したtextとする。正規化はfunction_binding modelで一度だけ行い、すべての経路に同じ規則を適用する。

```text
key normalization
  = trim (前後空白の除去)
  != 内部空白の変更 / 大文字小文字の変換

保存 (INSERT / UPDATE, API / Inspector patch / UI入力を問わない)
  = 正規化後のkeyを保存する
  " jump" -> "jump"

検証
  = 正規化後のkeyが空 (absent / '' / 空白のみ) なら不正
  -> Inline Message, Save不可

読込 (保存済みRaw Data)
  = 読込時にも同じ正規化を適用する
  Runtimeの解決 / Input Discoveryの集約は正規化後のkeyで行う

Runtimeの解決
  = 正規化後のkeyとframeのinput名 / event名の完全一致
  frame側のinput名 / event名は正規化しない (Application側の責務)
```

- UI入力のtrimはmodelの正規化と同じ結果になる補助であり、正規化の根拠ではない。model以外の経路 (API / Inspector patch) でも同じ値が保存される。
- 前後空白だけが異なるkeyは同じkeyとして扱う。Input Discoveryでは1つのkey nodeにまとめる。

### Human Display

Storage：

```yaml
address:
  table_uuid: ...
  row_uuid: ...
  column_uuid: ...
```

Editor：

```text
Player
└─ Fatigue
```

```text
UUID
  = resolve only

name / label
  = display
```

### Execution Context

Execution Context は Function Binding を「どこで実行するか」を表す (Issue #286 追加Owner承認)。Function Registry (何を) / Primitive Library Registry (どの言語で、§17 Primitive Library Registry) と分離する。

```yaml
function_binding:
  execution:
    kind: "tick | event | input"
    contexts: [frontend, backend]   # Execution Context の集合 (1要素以上、重複なし、順序は意味を持たない)
```

```text
Execution Context (Application が Function Binding で指定する論理的な実行先)
  frontend = Application の利用者側 (UI / frame 単位の状態制御・アニメーション)
  backend  = Application のサーバ側 (API)
  = 値はこの2つのみ。それ以外の値 / 空集合 / 重複 -> Function Binding Validate reject
  = Linear / Move / Rotate 等を frontend 専用・backend 専用に固定しない (どの Core Primitive も両方を指定できる)
  = 同じ Binding を複数 Context で実行できる。言語・Context ごとに Function Binding を複製しない

Editor Preview
  = Editor の Runtime Host (Debug Viewer 等) は contexts に関わらず全 Binding を TypeScript 実装で実行する
  = contexts は Preview の Load / Execution Plan / Dispatch / Target Merge を変更しない (既存 Preview 挙動を維持)
  = Preview は Function Binding の Execution Context ではなく Editor 自身の実行環境 (editor) とする

Build Target による解決 (§31 Primitive Library Integration)
  = Execution Context × Build Target -> 実行環境 (environment) と language
      PostgreSQL Web Application Output
        frontend -> environment browser / language typescript (Next.js UI)
        backend  -> environment dotnet  / language csharp     (C# API)
      Flutter 等の Target (未対応)
        = 定義しない。Dart Library の存在を Target 対応として扱わない
  = Build Target が当該 Context を定義しない -> Build Validation reject (別 Context / 別 language へ割り当てない)

永続化・互換性
  = 論理形 (Function Binding model / Application Definition projection / Inspector) は function_binding.execution.contexts とする
  = project.sqlite の物理保存形 (Issue #324)
      binding__function_binding.execution_kind (既存 TEXT column) は変更しない (execution.kind の保存先のまま)
      contexts は nullable な execution_contexts column (TEXT、JSON array) に保存する
        = Editor Built-in DDL migration (§5 Built-in DDL) で ADD COLUMN する。新しい DDL Resource として追加し、適用済み Resource (006_function_binding.sql) は変更しない
        = NULL = contexts 未指定。既存行は NULL のまま (migration で値を書き込まない)
        = 非 NULL の場合は JSON array (json_valid かつ json_type = 'array')。要素の値域・空集合・重複は Function Binding Validate が reject する
      新しい table は追加しない。execution_kind を JSON column へ置換しない (適用済み table の再構築を行わない)
      Load: execution_contexts が NULL -> model の execution.contexts を持たない (空集合・既定値へ変換しない)
  = contexts が無い既存 Binding (Issue #286 以前の Binding)
      Editor Preview: 従来どおり実行する
      Build: 当該 Binding が Build に含まれる場合 Build Validation reject ("execution context undefined")
      -> 暗黙に backend (従来の /api/functions 経路) や frontend へ割り当てない
      -> Application 制作者が Inspector で contexts を明示して解消する (自動 migration で書き込まない)
  = Function Binding Validate / Inspector の編集規則は Editor UI.md §11 Execution Context に従う

Context 間の依存
  = function_output source (§19 Source / §20) で Binding A に依存する Binding B について、
    B.contexts の各 Context は A.contexts に含まれなければならない
    -> 違反は Build Validation reject (Context 間の状態同期・通信を暗黙に導入しない)
  = Preview では全 Binding が同じ editor 環境で実行されるため、この規則で Preview を reject しない
  = 生成 Application の Context ごとの Execution Plan / Source Resolve / Loop は §22 Runtime Contract / §31 Generated Function Runtime に従う

Host 能力
  = Save / Load (§17 Persistence Primitive) は Persistence Request を処理する Runtime Host を必要とする
  = Build Target の当該 Context が Persistence Host を供給しない場合 -> Build Validation reject (host capability unavailable)
  = Library は Host を供給しない。Host の供給は Build Target / 生成 Runtime の責務とする
  = PostgreSQL Web Application Output は frontend / backend の両 Context に Persistence Host を供給する (§31 Persistence Host)
  = Host / Storage の Library 化・capability 名・Build Target 解決表・capability 検証は Host Storage Library.md (Issue #308) に従う
```

---

## 20. Function Dependency

```yaml
function_dependency:
  uuid: uuid

  source_binding:
    uuid: function_binding.uuid

  target_binding:
    uuid: function_binding.uuid

  target_input:
    name: text
```

### Chain

```text
Source
  |
  v
Function A
  |
  | function_output
  v
Function B
  |
  v
Target
```

```yaml
inputs:
  x:
    source: function_output
    function_binding_uuid: uuid
```

### Plan

```text
Function Binding
       +
Function Dependency
       |
       v
Dependency Graph
       |
       v
Validate
       |
       v
Execution Plan
       |
       v
Runtime Memory
```

```text
cycle detected
  -> Load / Build reject
```

```text
function_output input without saved function_dependency
  -> Load / Build reject
```

未保存Dependencyは編集中の不完全な状態であり、Function出力の利用・実行は禁止する。Dependencyの保存成功後にのみ接続は有効となる。

### Order

```text
dependency
  = primary order

index
  = deterministic order for independent nodes
```

---

## 21. Target Merge

同一Targetへの複数Function出力はBindingで選択。

```yaml
target:
  address:
    table_uuid: uuid
    row_uuid: uuid
    column_uuid: uuid

  merge:
    kind: "overwrite | overlay"
```

### overwrite

```text
Output
  |
  v
Target Value Replace
```

```text
Execution Order
  -> deterministic
```

#### Null Base State

現在値がnull (absentを含む) のTargetに対する扱い。overwriteはTarget Value Replaceであり、置き換えられる現在値に依存しない。

```text
対象
  = 当該frameでTargetへ寄与するoutput (Execution Plan順) と、Targetの現在値 (Base State)

先頭のoutputが merge.kind: overwrite
  = Base Stateがnullでも受理する。先頭のoutputの値がTargetの値になり、以降のoutputは各Bindingのmerge.kindでその値へ適用する
    例: null -> overwrite 2 -> overlay 3 = 5
先頭のoutputが merge.kind: overlay
  = 従来どおりBase Stateを必要とする。Base Stateがnull -> frame reject (json overlayは従来どおりLoad reject)
    value kindに関わらない。0 / 単位quaternion / false / '' 等でnullを補完しない
寄与するoutputがない
  = Targetを変更しない (nullはnullのまま)

変更しない
  = nullでないBase Stateの検証 (kindに合わない値 -> frame reject)
  = outputの検証 (kindに合わない値・非有限数・text等でのnull -> frame reject)、結果の検証
  = json の null (有効なJSON値)、address / writable / not_null / 同一Target異kindの各規則、frameのatomicity
```

Persistence Resultの反映 (§22 Persistence Result Reflection) もoverwriteであり、同じ規則に従う。全value kind (double / vector / quaternion / bool / text / json) に適用する。

### overlay

```text
Base State
    |
    +----------------+
    |                |
    v                v
Output A          Output B
    |                |
    +--------+-------+
             |
             v
         Normalize
             |
             v
        Type Merge
             |
             v
        Final State
```

Numeric:

```text
final
  = base + Σ normalized_overlay
```

### Merge Dispatch

```text
double
  -> additive

vector
  -> additive

quaternion
  -> compose

bool
  -> overwrite

text
  -> overwrite
```

`json`はoverwriteのみ許容し、overlayを禁止する。

```text
json
  -> overwrite only
  = Target Value Replace (§21 overwrite)

json + merge.kind: overlay
  -> invalid
  -> Load / Build reject
  -> Inspector Inline Message, Save不可

json
  != additive / compose / deep merge / partial patch
```

Coreはjson payloadのdeep merge / key単位のpatch等のjson固有Merge Semanticsを定義しない。payload semanticsはApplication Responsibility (§32) とする。

```text
Merge Policy
  = Binding

Merge Semantics
  = Type Dispatcher

Function
  = Value Producer
```

---

## 22. Function Runtime

### Load

```text
Function Registry
       +
Function Binding
       +
Dependency
       |
       v
Validate
       |
       v
Executor Resolve
       |
       v
Constructor Bind
       |
       v
Runtime Address Resolve
       |
       v
Execution Plan
       |
       v
Function Instance
       |
       v
Memory
```

### Execute

```text
Input / Time / Progress / Event
              |
              v
         Resolve Input
              |
              v
          Dispatcher
              |
              v
            Value
              |
              v
         Target Buffer
              |
              v
         Merge Policy
              |
              v
          Next State
```

### Loop

```text
Input Capture
      |
      v
Current State
      |
      v
Execution Plan
      |
      v
Function Execute
      |
      v
Target Merge
      |
      v
Next State
      |
      v
Renderer
```

### Persistence Request

Runtime LoopはSave / Load (§17 Persistence Primitive) の実行時に明示的なPersistence Requestを発行し、Storage操作はRuntime Hostが担当する。Runtime LoopはSQLiteへ直接アクセスしない (§23 Runtime、§24、§34)。

```text
Runtime Loop
  -> Function Execute (Save / Load)
  -> Persistence Request { binding_uuid, operation: save | load, key, data? }
  -> Frame Result (Persistence Request list, Execution Plan順)

Runtime Host
  -> Persistence Requestを受け取る
  -> Storage Operation (registry.current / logs.savedata, transaction)
  -> Persistence Result { binding_uuid, operation, key, status, value? }
  -> 次frameのInput Captureで Runtime Loop へ渡す

Runtime Loop
  -X-> SQLite direct access
  -X-> registry.current / logs.savedata の読み書き
```

```text
Runtime Host
  = Runtime Loopを駆動し、Storageへのアクセスを持つ実行環境
  = Debug Viewer Preview / Build Output Application Runtime (§31 Generated Function Runtime の Frontend / Backend Runtime Host) 等
  = 生成 Application の Storage Operation / Persistence Scope / Result の受渡し時期は §31 Persistence Host に従う
  = どの Runtime Host も同じ Runtime Contract (§22 Runtime Contract) を実行する
  = 生成 Application の Runtime Host / Storage は Host Library / Storage Library として供給する (Host Storage Library.md、Issue #308)
  != Registry / Raw Data / Binding Authority
  != What-to-Save / When-to-Save Authority (§32 Application Responsibility)

Save Request
  = 1 Requestにつき registry.current UPSERT (conflict target: key) + logs.savedata Save Event 1件
  = 同一transactionで実行し、失敗時はROLLBACKする (§32 Transaction / Integrity)

Request Order
  = 同一frame内の複数Requestは Execution Plan順に処理する
  = 同一keyへの複数Saveは後のRequestが最終のregistry.current.dataとなる
```

Persistence Requestの発行、Save / Loadの対象・timing・payload semanticsはApplication DefinitionのFunction Binding (execution.kind / source / target) が決める。Runtime HostはAutomatic Persistence Policy / Every Frame Persistenceを持たない (§32)。

#### Persistence Result Reflection

Persistence ResultはRequestを発行したframeでは反映しない。Runtime Hostは次frameのInput CaptureでPersistence Resultを渡し、そのframeのTarget Mergeで当該Save / Load Bindingのtargetへ反映する。Runtime Loopのframeは同期・atomicであり (§22 Loop)、Save outputはStorage commit後にのみ確定するため (§17)、Request発行frame内ではoutputを確定できない。

```text
frame N (Request frame)
  Save / Load Binding execute (execution.kind が成立)
    -> Persistence Request を Frame Result に追加
    -> 当該Bindingの target へは書き込まない (target 不変)
    -> 当該Bindingの function_output は生成しない
  frame N reject
    -> Persistence Request も破棄する (Frame Resultを返さない、Runtime HostはStorage操作をしない)

Runtime Host (frame N commit 後)
  -> Storage Operation (Request Order)
  -> Persistence Result list

frame N+1 (Result frame)
  Input Capture
    -> Persistence Result list { binding_uuid, operation, key, status, value? }
  Target Merge
    -> status に応じて当該Bindingの target へ overwrite (下表)
    -> 適用位置 = 当該Bindingの Execution Plan 上の位置 (§21 overwrite の deterministic order)
    -> 同一frameで当該Bindingが再実行された場合も、新しい Request は frame N+2 で反映する
```

```text
Persistence Result status
  = ok | failed | not_found

Save
  ok        -> target (bool) = true
  failed    -> target (bool) = false  (ROLLBACK済み、§32 Transaction / Integrity)

Load
  ok        -> target (json) = registry.current.data (overwrite)
  failed    -> target 不変、Diagnostics (Bottom Panel) に記録
  not_found -> target 不変、Diagnostics (Bottom Panel) に記録
               (registry.current に key の行がない)
```

```text
Save / Load Binding を producer とする function_output input
  -> invalid
  -> Load / Build reject
  -> Inspector Inline Message, Save不可

Save / Load の結果を利用する Binding
  = target (Runtime State) を source: state で参照する
  != source: function_output
```

Save / Loadは同期的なFunction Outputを持たないため、function_output Chain (§20 Chain) のproducerにしない。この規則により、Load失敗 / 不在時に依存Bindingのfunction_outputが未提供になる状態は発生しない。Result frameのtarget反映はRuntime Stateの通常のTarget Mergeであり、Runtime Loopは引き続きSQLiteへアクセスしない。Persistence Resultが渡されないframe (Request未発行、またはRuntime Host未処理) では、Save / Load Bindingのtargetは変更しない。

### Runtime Contract

Function Runtime の実行契約 (§19 Source、§20、§21、§22 Load / Execute / Loop / Persistence Request、§23、§24) は Runtime Host に依存しない共通意味論とする (Issue #287 Owner判断)。Editor Preview (Debug Viewer 等) と生成 Application の各 Execution Context (§31 Generated Function Runtime) は同じ契約を実装し、同じ入力に対して同じ結果を返す。Host が異なることを理由に意味論を変えない。

```text
Runtime Contract (Host 非依存)
  入力
    = Application Definition の function_registry / function_binding / function_dependency / table_registry (address 解決)
    + Initial State (Load 時点の entity 値。Editor = Raw Data、生成 Application = §31 Generated Function Runtime の Load)
    + Frame Input 系列 { time, progress, input, events, persistence? }
  出力 (frame ごと)
    = Frame Result { executed (Execution Plan順), targets (書込み値), persistence (Request、Execution Plan順), diagnostics }
    + Next State (target 値、functions[binding].output、time / progress / input / events)
    または frame reject (error。Runtime State 不変、Request 破棄、Frame Result なし)
```

```text
Load
  = §22 Load (Validate -> Executor Resolve -> Constructor Bind -> Runtime Address Resolve -> Execution Plan)
  = Execution Plan の順序 = §20 Order (dependency が primary、独立 node は index)。Editor Runtime と同じ決定的順序
  = cycle / 未保存 Dependency / function_output producer が Save / Load / 未知 executor / 未解決 address -> Load reject (Runtime を開始しない)

Trigger (execution.kind)
  tick  = 毎 frame 実行
  input = frame input に Binding の input source key のいずれかが存在する frame で実行
          (input source を持たない Binding は frame input が1件以上ある frame)
  event = frame events に Binding の event source key のいずれかが存在する frame で実行
          (event source を持たない Binding は event が1件以上ある frame)

Source Resolve
  constant        = Binding の value
  state           = Current State (frame 開始時点) の address の値。同 frame 内の書込みを読まない
  input           = frame input[key] (key 不在 -> frame reject)
  time / progress = frame の time / progress (有限数でない -> frame reject)
  event           = frame events のうち key が一致するもの (到着順の配列。無ければ空配列)
  function_output = 同 frame で Execution Plan 上先に実行された producer の output (未実行 -> frame reject)

Target Merge
  = §21 (Base State = Current State の target 値、overwrite / overlay、§21 Merge Dispatch、§21 Null Base State)
  = 同一 target に異なる value kind -> frame reject。json overlay -> Load reject

Atomicity
  = frame 全体が成功した場合のみ Next State を commit する
  = いずれかの step が reject -> Runtime State 全体不変、Persistence Request 破棄、error を Runtime Host へ返す

Persistence
  = §22 Persistence Request / Persistence Result Reflection に従う。Request を処理する Persistence Host は Runtime Contract に含めない (§32、Host 側の責務)

Runtime State
  = transient (§24)。Runtime は Storage (SQLite / PostgreSQL) を読み書きしない (Initial State の Load と Persistence Host を除く)
```

#### Runtime Conformance

```text
Runtime Conformance Vectors
  = Host 非依存のテストデータ (Application Definition の部分集合 / Initial State / Frame Input 系列 / frame ごとの期待結果 or reject)
  = 同じ vectors を Editor Runtime (runtimeLoop) / 生成 TypeScript Runtime / 生成 C# Runtime が全件実行する
  = case の書換え・skip・Host 別の期待値を禁止する。未実行の runner を成功に数えない

必須 case
  = 複数 Function の依存順 (chain / diamond / 独立 node の index 順)
  = tick / input / event trigger (key 指定あり / なし、trigger 不成立 frame)
  = 各 Source (constant / state / input / time / progress / event / function_output)
  = overwrite / overlay (double / vector additive、quaternion compose、bool / text overwrite、json overwrite、json overlay reject)
  = Null Base State (§21): 全 value kind の null への overwrite、overwrite -> overlay、複数 overwrite、overlay が先頭の reject、
    output が不正な場合の reject、寄与する output がない frame で null を維持、null の bool / json target への Persistence Result 反映
  = 同一 target 異 kind reject、途中 step の reject による Runtime State 保全 (先行 step の書込みも commit しない)
  = Persistence Request の発行と次 frame の Result 反映 (ok / failed / not_found)
  = Load reject (cycle / 未保存 Dependency / Save・Load を producer とする function_output)

比較規則
  = 数値・text・json は §17 Primitive Library Conformance と同じ規則
  = reject は種別 (Load reject / frame reject) と binding uuid で比較し、message 文言は比較しない
```

---

## 23. Runtime Addressing

### Persistent Address

```yaml
address:
  table_uuid: uuid
  row_uuid: uuid
  column_uuid: uuid
```

### Load

```text
Persistent UUID Address
          |
          v
Registry Resolve
          |
          v
Runtime Object Resolve
          |
          v
Memory Handle
```

### Runtime

```text
Runtime Loop
  -> resolved memory handle

Runtime Loop
  != SQLite lookup
```

### Editor

```text
Stored:
  1f...
  84...
  c2...

Displayed:
  Player > Fatigue
```

---

## 24. Runtime State

```yaml
runtime:
  time:
  progress:
  input:

  entities:
    row_uuid:
      properties:

  functions:
    binding_uuid:
      instance:
      output:

  events:

  renderer:
```

```text
Project Data
    |
    | Load
    v
Runtime State
    |
    | Function
    v
Next Runtime State
    |
    v
Renderer
```

```text
Runtime Loop
  != SQLite Query

Runtime Function Output
  != SQLite Write

Frame State
  != Persistent Data
```

---

## 25. Editor UI

UIはRegistryから生成する。

```text
table_registry.columns
        |
        v
Kind Dispatch
        |
        v
Editor Component
```

### Kind Dispatch

```text
text
  -> text_field

int
  -> number_field

double
  -> number_field

bool
  -> checkbox

date
  -> datepicker

timestamp
  -> datetime_picker

enum
  -> select

json
  -> json_editor

array
  -> array_editor (要素ごとに element_kind の Kind Dispatch)

uuid
  -> relation/select   (その列を main_column とする Relation あり)
  -> uuid_field        (Relation なし)
```

```text
UUID Value (Relation あり)
  -> human label resolve

UUID Value (Relation なし)
  -> UUID形式の直接入力 / 表示 (§7 例外)
```

`uuid`列のKind DispatchはRelation (§10) の定義状態から動的に決定する。Relationの追加・削除・join変更後は、Inspector / Data Gridを再描画したときに新しい定義状態で解決する。Row Identity (§7 Row Identity) は自動生成し、`uuid`列の入力Controlとして扱わない。

```text
uuid_field
  = UUID形式 (8-4-4-4-12 hex) の text 入力
  = 形式不正 -> Validation (Inline Message, Save不可)
  = 空入力 -> Editor UI.md §6 Empty Value
```

table専用UI modelは原則作らない。

### Relation Value Resolve

`uuid` 列 (relation/select) の値は、その列を `main_column` とするrelation (§10) のLogical JOINで関連行へ解決する。

```text
uuid列の値 (main_column)
  = relationのjoin_column値と一致する関連Table (join_table) の行を指す
  = join_columnがRow Identity (§10 Row Identity Join) の場合は関連行のRow Identityと一致する行
  != join_columnの種類 (Registry Column / Row Identity) を推測しない (relation_registryの定義のみに従う)

選択肢 (relation/select)
  value = 関連行のjoin_column値 (Row Identity joinでは関連行のRow Identity)
  label = 関連行の人間向けlabel

表示 (Registry Driven Inspector / Data Grid のどちらも同じ解決を使う)
  一致する関連行あり    -> 関連行label
  値なし                -> Empty Value (Editor UI.md §6)
  一致する関連行なし    -> 未解決値であることを示す表示 (UUIDをPrimary UIへ表示しない)
```

---

## 26. Editor

```text
Registry Editor
├─ Table
├─ Column
├─ Relation
├─ Enum
├─ Function
└─ Renderer

Data Editor
├─ Physical Table
├─ Raw Data
├─ Relation
├─ Function Binding
└─ Renderer Binding

Application Editor
├─ Entity
├─ Map
├─ Asset
├─ Input
├─ Function Graph
├─ Preview
└─ Build
```

Data Editor / Side Bar / Editor Areaは、Raw Data・Relation・Function Binding・Renderer Bindingのdiscovery / list / selectionと、Grid・Graph等の広いSurfaceを必要とするstructural / detailed viewを提供する。選択されたTargetに対するcompact property editing、binding composition、contextual mutationは単一のRegistry Driven Inspectorで行う。

```text
Data Editor / Side Bar / Editor Area
  = Discovery / List / Structural or Detailed View / Selection

Registry Driven Inspector
  = Compact Property Editing / Binding Composition / Contextual Mutation

Graph / Grid / Detailed Value
  = Editor Area when a wide surface is required
```

Data Editorの下にFunction Binding / Renderer Bindingが記載されることは、Inspectorと競合するBinding Editing Surfaceを意味しない。Inspector概念はRegistry Driven Inspectorの1つだけとする。

Application Editorの各項目は、新しいEditor Surfaceを追加せず以下の既存Surfaceが担う。

```text
Entity         = Debug Viewer (Entity Selection / Runtime State Projection) + Registry Driven Inspector
Asset          = Primary Side Bar / Assets (Asset Tree) + Asset Editor Tab + Registry Driven Inspector
Input          = function_bindingのinput / event source key (§19 Source) の一覧表示 (読取専用のDiscovery)
Function Graph = Function Graph (§39 Function Graph)
Preview        = Debug Viewer (Preview)
Build          = Build / Export Configuration (§31、Editor UI.md §13)
Map            = 本書では内容を定義しない (未定義。定義されるまでSurfaceを実装しない)
```

### Input Discovery

Inputは`key`を新たに定義・保存するSurfaceではない。`key`の作成・変更はFunction Binding (Registry Driven InspectorのBinding Section / Component) で行い、Input一覧はその参照のDiscoveryとする。

### Generic Authoring

```text
Editor
  = Generic Authoring

Application Logic
  = Registry + Binding + Raw Data + Code Primitive

Game固有Logic
  != Editor Hardcode
```

---

## 27. Renderer

Renderer本体はCode側。

```text
Runtime State
      |
      v
Renderer
      |
      v
Projection
```

```text
Renderer Types

2D
RPG
Card
Visual Novel
UI
Audio
Particle
...
```

```text
Function
  != Renderer固有概念

Renderer
  != Function固有概念
```

### Primitive Renderer Catalog

Function Primitive (§16 / §17) と同様に、Editor組込みのCode PrimitiveとしてRenderer実装を提供する。`renderer_registry.executor`はこのCatalogの実装名を参照する。Working Directoryのプログラムから任意のRenderer実装を読み込む経路は設けない。

```text
Gauge   inputs: value (double)               -> 数値のbar表示
Sprite  inputs: position_x / position_y / scale / visible (double / bool), asset -> Assetの配置表示
Text    inputs: value (text)                  -> 文字列表示
```

```text
Registry executor
  -> Primitive Renderer Catalog

Missing executor
  -> Runtime Load reject (§28)
```

### Application Canvas Projection

Debug ViewerのApplication CanvasはこのCatalogのProjection結果をWorkbenchのDOM要素として描画する (画像描画 / canvas要素への描画に限定しない)。GUI自動検証は描画要素をUI Marker / Item Identityで識別する (`Editor UI.md` §19)。

Application Canvas の描画は下記 Renderer Contract の Presentation 意味論に従う (Issue #291)。Sprite は解決済み Asset の画像を表示する (Asset Editor の image preview と同じ Resource URI 導出。Asset の source 文字列表示で代替しない)。

### Renderer Library

Primitive Renderer Catalog (Gauge / Sprite / Text) の実装は、共通 Renderer Contract と実行環境別の Renderer Library として Core が供給する (Issue #291 Owner判断)。Function Primitive の Primitive Library (§17 Primitive Library、Issue #286) と同じ責務分離に従う。Renderer は「Runtime State -> Projection -> Presentation」の2段とし、Projection (入力値の検証・既定値・Projection 値の決定) は言語別、Presentation (Projection を描画要素へ変換) は描画フレームワーク別に供給する。

```text
<contrib>/common/rendererLibrary/          (<contrib> = src/vs/workbench/contrib/primitiveAppEditor)
├─ registry.ts                  Renderer Library Registry (下記)
├─ contract.ts                  言語・framework 非依存の Renderer Contract data (下記 Renderer Contract)
├─ projection/
│   └─ typescript/              Projection の TypeScript 実装 (Editor Preview / Web Frontend)
│       ├─ support.ts
│       └─ <executor>.ts         (gauge.ts / sprite.ts / text.ts)
├─ presentation/
│   └─ react/                   React Presentation (生成 Next.js UI)。.tsx は Code OSS の build 対象外 (src/tsconfig.json は *.ts のみ)
│       ├─ support.tsx          Renderer Canvas (layout / error 要素)
│       └─ <executor>.tsx        (gauge.tsx / sprite.tsx / text.tsx)
├─ vectors/                     Renderer Conformance Vectors (下記)
│   └─ <executor>.json
└─ rendererLibraryResources.ts  Library Resource (projection/typescript と presentation/react の source 埋込み、drift check)

tools/primitive-app-editor/renderer-library-conformance/
└─ react/                       vectors を React Presentation で実行する runner (npm test。react / react-dom の版は runner の package.json で固定)
```

```text
配置の規則
  = projection/typescript/ は Primitive Library typescript と同じ依存制約 (self-contained。vs/base / Node built-in / npm / DOM-only API を import しない)
  = presentation/react/ が import できるのは react と projection/typescript/ の相対 import のみ (Next.js / DOM 以外の npm package を使わない)
  = Editor の Presentation (framework workbench-dom) は既存の Debug Viewer Application Canvas (browser layer) とし、Library Resource に含めない
  = rendererPrimitive.ts の公開 export (gaugeRenderer / spriteRenderer / textRenderer / primitiveRendererDefinitions /
    createPrimitiveRendererExecutorCatalog / Projection 型) と Editor の Load / Projection 結果は維持する (実装の所在のみ Library へ移す)
  = vectors/ と conformance runner は Resource に含めない (Application Output へ出力しない)
```

```text
Renderer Contract (contract.ts、Core executor ごと)
  executor / name / inputs (name, kind)          = §27 Primitive Renderer Catalog と同じ。renderer_registry の inputs と一致しなければ不適合
  Projection
    Gauge  = { kind: gauge, value: double | null }               unbound / null -> null
    Text   = { kind: text,  value: text | null }                 unbound / null -> null
    Sprite = { kind: sprite, position_x, position_y, scale (double), visible (bool), asset: { uuid, kind, resource } | null }
             unbound -> position 0 / scale 1 / visible true / asset null
             asset.kind は image | sprite のみ (それ以外 -> Projection 異常)
             asset.resource = Host が解決した表示用 Resource 参照 (Editor: Working Directory の Resource URI、Web: resolveAsset の url)
             Editor の Projection は既存の asset.source (Working Directory相対path) を保持したまま resource を追加する。
             生成 Application の Projection は source を持たない (§31 Asset Resource Integration)
  異常 (Projection 失敗)
    = 型不一致 (double に非数値 / 非有限、bool に非 bool、text に非 text)、state input に Asset を bind、asset input に address を bind、
      asset kind 不適合、Asset 解決不能
    -> 既定値・0・null・JSON 表示で補完しない
  Presentation 意味論 (framework 共通。pixel 単位の一致は要求しない)
    Canvas   = 幅 / 高さ / 未配置要素の間隔は contract.ts の canvas 定数 (Editor の debugCanvasViewport と同値)。world 原点 = Canvas 中央
               Web は camera 操作を持たず identity camera (x 0, y 0, zoom 1) とする
    Gauge    = bar の充填率 = clamp(value, 0, 1)、null -> 0。数値表示 = value の文字列 (null -> 表示なし)
    Text     = value を表示 (null -> 空)
    Sprite   = asset の画像を (position_x, position_y) に scale 倍で配置。visible false -> 非表示。asset null -> 画像なし
    配置     = Sprite は position で配置、Gauge / Text は Renderer Binding 順に原点から未配置間隔で積む (§27 Application Canvas Projection の既存 layout)
    異常     = 当該 Renderer Binding を error として表示・通知する (他の Binding の描画は継続してよい。Editor の既存 Canvas 全体 error 表示は維持)
```

### Renderer Library Registry

```yaml
renderer_library_registry:
  - executor: Sprite                  # renderer_registry.executor と同じ Core Renderer Identity
    projections:
      - language: typescript
        path: projection/typescript/sprite.ts
        symbol: spriteRenderer
        environments: [editor, browser]
    presentations:
      - framework: workbench-dom      # Editor Debug Viewer Application Canvas (Resource 外、参照のみ)
        environments: [editor]
      - framework: react              # 生成 Next.js UI
        path: presentation/react/sprite.tsx
        symbol: SpriteRenderer
        environments: [browser]
```

```text
責務分離
  renderer_registry (§28)          = 何を描画するか: 論理 executor + inputs (Application の Authoring Data)
  renderer_binding (§28)           = 何を入力にするか: Runtime Address / Asset
  Build Target / Execution Context = どこで描画するか: environment (editor | browser) と描画 framework
  Renderer Library Registry        = どの実装を使うか: executor × language × framework -> 実装参照 (Core、Editor の code)

Authority
  = Renderer Library Registry の Authority は Primitive App Editor Core (registry.ts)。project.sqlite / Working Directory / Build Configuration に保存しない
  = Application / Editor GUI から登録・変更しない。Working Directory のプログラムから Core Renderer を読み込む経路は設けない (§27 既存規則)

Identity / 一意性
  = executor は Registry 内で一意。executor 集合 = Primitive Renderer Catalog (Gauge / Sprite / Text) と一致
  = (executor, language) / (executor, framework) は一意。path は一意で Library Resource に存在する
  = language ∈ { typescript }、framework ∈ { workbench-dom, react }。environments ⊆ 許容値 (typescript: editor | browser、workbench-dom: editor、react: browser)
  = 全 executor が typescript Projection と workbench-dom / react Presentation を持つ (欠落 -> Registry Validate reject)

Resolve (executor, environment, framework)
  = Projection: environment を含む typescript 実装、Presentation: framework 一致かつ environment を含む実装
  = 描画環境は Build Target が定める framework で決定し、language だけで決定しない
  = 一致しない -> Resolve 失敗 (missing implementation)。別 framework / 汎用 JSON 表示へ fallback しない
  = executor が Registry に無い -> Core Renderer ではない (下記 Application Renderer)

Registry Validate (unit test、および Build の Renderer Validate 前提として実行)
  = 上記一意性・値・path 実在・Catalog 一致、contract.ts と rendererPrimitive.ts の definition (executor / name / inputs) 一致
  -> 違反は Build を reject する

Core Renderer と Application Renderer
  = Core Renderer = Renderer Library Registry の executor。Core 実装を Application から上書き・置換しない
  = Application Renderer = Core 以外の executor。生成 Web UI の Application 領域 (§31 Application Code Integration の rendererComponents) が実装を供給する
  = Application が Core と同じ executor を登録 -> 生成 UI は Renderer 構成時に reject する (暗黙の上書き・優先順位なし、§31 Renderer Library Integration)
  = Editor Preview は従来どおり Core Renderer のみを Load し、Application Renderer の executor は Runtime Load reject (§27 Missing executor)
```

### Renderer Conformance

```text
vectors/<executor>.json
  case = { name, inputs, assets?, expect }
    inputs = input 名 -> { value: <JSON 値> } | { asset_uuid } | absent (unbound)
    assets = 解決済み Asset descriptor { uuid, kind } の一覧 (Host 固有の resource は比較対象外)
    expect = { projection: <Projection、resource を除く> , presentation: { visible, gauge_ratio?, text?, placement? } } | { error: true }
  = 各 executor について 正常 / 既定値 (unbound / null) / 境界 (Gauge の clamp 端、scale 0、visible false) /
    異常 (型不一致・非有限・Asset 不適合 kind・未解決 Asset・state input への Asset bind) を含める

Runner
  editor = mocha test (test/node layer: vectors/*.json を disk から読むため Primitive Library / Runtime / Persistence Host の vector runner と同じ配置。
           projection/typescript と Debug Viewer の layoutDebugCanvas (common layer) を通し、Projection と Presentation 意味論を比較)
  react  = tools/primitive-app-editor/renderer-library-conformance/react (react-dom/server で描画し、Marker 属性から Presentation 意味論を比較)
  = 全 runner が同じ vectors/ を読み、case を書き換えない・skip しない。toolchain 不在の runner は「未実行」とし成功に数えない
```

---

## 28. renderer_registry

```yaml
renderer_registry:
  uuid: uuid
  index: int
  name: text
  label: text
  executor: text

  inputs:
    json:
      - name: text
        kind: text

  created_at: timestamp
```

### Binding

```yaml
renderer_binding:
  uuid: uuid

  renderer:
    uuid: renderer_registry.uuid

  bindings:
    position_x:
      address:
        table_uuid: uuid
        row_uuid: uuid
        column_uuid: uuid

    position_y:
      address:
        table_uuid: uuid
        row_uuid: uuid
        column_uuid: uuid

    scale:
      address:
        table_uuid: uuid
        row_uuid: uuid
        column_uuid: uuid

    visible:
      address:
        table_uuid: uuid
        row_uuid: uuid
        column_uuid: uuid

    asset:
      asset_uuid: uuid
```

---

## 29. Asset

```yaml
asset:
  uuid: uuid
  index: int
  name: text
  label: text
  kind: "image | sprite | audio | font | shader | other"
  source: text
  metadata: json
```

```text
<Project>/assets/
       |
       v
Directory Scan
       |
       v
Asset Resolve
       |
       v
Asset Registry
```

```text
Asset
  +
Renderer Binding
  +
Runtime State
  |
  v
Projection
```

### Asset Registry Persistence

Asset の UUID は renderer_binding (`asset_uuid`) と Build Configuration (`include.assets`) から参照される Machine Identity であり、Project Open をまたいで保持する (Issue #288 Owner判断)。Asset Registry は project.sqlite の `asset_registry` に保存する。

```text
asset_registry (Editor Built-in DDL、§5。新しい DDL Resource として追加し、適用済み Resource は変更しない)
  uuid      PRIMARY KEY
  index     int
  name      text
  label     text
  kind      image | sprite | audio | font | shader | other
  source    text UNIQUE   (Working Directory相対path、assets/<category>/...)
  metadata  json
```

```text
Asset Scan (§3 Open の Asset Scan、および assets/ 配下の変更検知時)
  Registry Load
    = asset_registry の全 entry を Asset Resolve の existing として渡す
  Asset Resolve (既存規則)
    = Identity: source。対応する既存 entry あり -> uuid / name / label / kind sprite を保持
    = 対応する既存 entry なし -> UUID を生成 (§7 Generate)
  Register
    = 発見された Asset を asset_registry へ1 Transaction で INSERT / UPDATE (Conflict Identity = uuid)
    = file が見つからない既存 entry は削除しない (Missing として保持し、Asset Registry の表示・Build 選択候補には含めない)
      -> 同じ source の file が戻った場合は同じ UUID で復帰する
  -X-> Working Directory の file を書き換えない (UUID を file へ書き戻さない)
  -X-> 内容 hash / file名の類似から別 source の UUID を推測しない
       (file の移動・改名は別 source = 新しい UUID。既存参照は Build Validation で欠落として reject)
```

```text
Asset Registry Mutation
  = name / label / kind (image <-> sprite) の変更は Registry Service の Transaction で asset_registry へ保存する
  = uuid / source / index は Asset Scan だけが決定する

移行
  = asset_registry 導入前の Project は導入後の最初の Open で UUID を生成・保存する
  = 導入前に保存された renderer_binding.asset_uuid / include.assets が新しい UUID と一致しない場合は推測で付け替えない
    -> Build Validation (Asset Validate) / Diagnostics で欠落として示し、利用者が再選択する
```

Asset の Build 出力と生成 Application での UUID 解決は §31 Asset Resource Integration に従う。

---

## 30. Function / Program Scan

```text
<Project>/functions/
        |
        v
Directory Scan
        |
        v
Program Discovery
        |
        v
Executor Resolve
        |
        v
function_registry Validate
```

```text
Registry executor
  -> Code Primitive

Missing executor
  -> Build / Load reject
```

function_registryの登録AuthorityはFunction Scanとする。Editor GUIはfunction_registryを新規作成しない (Discovery / Selection / Inspectionのみ)。

### Function Definition Declaration

Function Scanが登録する対象は、`functions/`配下のFunction Definition Declarationのみとする。Declarationは§14 function_registryのFunction Definitionを宣言するWorking Directory content (Program) であり、executorはCodeに存在するCode Primitive (§17 Function Catalogの実装済みexecutor) を参照する。

```text
<Project>/functions/**/*.function.json
  = Function Definition Declaration

それ以外の functions/ 配下のファイル
  = Program (Applicationコード等)
  = Program Discovery の対象 (Explorer表示 / Build include候補)
  != function_registry の登録対象 (任意のApplicationコードを自動登録しない)
```

```yaml
# functions/<name>.function.json (§14 function_registryの人間記述部分)
name: text            # 必須
label: text           # 任意
executor: text        # 必須。Code Primitive (例 Linear / Save / Load)
input: [...]          # §14
constructor: [...]    # §14
parameters: [...]     # §14
output: { kind: text } # §14
```

```text
Program Discovery
        |
        v
Declaration Parse (*.function.json)
        |
        v
Executor Resolve (Code Primitive catalog)
        |
        v
function_registry Validate
        |
        v
function_registry Register (Registry Service, Transaction)
```

```text
Register
  = Declarationごとに function_registry の1 entry を登録・更新する
  = Identity: function_registry.source (Declarationの Working Directory相対path) + name で既存entryと対応付ける
      対応する既存entryあり -> UUIDを保持して内容を更新 (§7 Rename)
      対応する既存entryなし -> UUIDを生成して登録 (§7 Generate)
  = Declarationを書き換えない (UUIDをDeclarationへ書き戻さない)
  = Declarationに対応しない既存entry (Declaration導入前 / Fixture等で登録済み) は削除しない

Reject (Project Open / Scan を失敗させず、Declaration単位の診断としてBuild Log等に示す)
  = JSON / 必須field不正
  = executor が Code に存在しない (Missing executor)
  = input / constructor / parameters / output が Code Primitive の契約と一致しない (contract mismatch、§15 Registry Conformance)
  = 同一 path + name の重複
  -> 不正なDeclarationは登録・更新しない

新規作成直後の空Declaration (0 byte)
  = 次のすべてを満たす場合に限り、拒否の警告ではなく、未記入で登録していないことの情報 (Info) としてBuild Logに示す
      Project Open後のScanで新しく検出されたfileである (Project Open時のScanには存在しなかった)
      検出されてから一度も0 byte以外の内容でScanされていない
      そのpathをsourceとするfunction_registryのentryがない
  = 同じfileについて1回だけ示す。登録・更新はしない
  = 上記以外 (Project Open時に存在した空file、空白だけの内容、途中まで書かれたJSON、内容があったDeclarationを空にした場合) は
    従来どおり不正なDeclarationとして警告する
  = 内容が保存された時点で通常のScanを行う。Rejectの規則とBuild Validationは変更しない
```

Function Scanは Project Open (§3 Open) と、Working Directory上のDeclaration変更の検知時に実行する。登録後のfunction_registryはFunction Binding候補 (Editor UI.md §5 / §11) に表示される。Application固有処理はDeclarationの対象ではなく、Applicationコード (§39 Application Code Boundary) として実装しBuildで統合する (§31 Application Code Integration)。

---

## 31. Build

```text
Working Directory
├─ project.sqlite
│  ├─ Registry
│  ├─ Physical Raw Data
│  ├─ Function Binding
│  ├─ Function Dependency
│  └─ Renderer Binding
├─ Functions
├─ Assets
├─ Scripts
└─ Config
        |
        v
      Build
        |
        v
Application Output
```

### Build Configuration

Build ConfigurationはBuild / Export Selectionであり、Application AuthorityでもAuthoring Authorityでもない。Build ConfigurationはRegistry / Raw Data / Bindingを変更せず、Registry / Raw Data / Bindingへ保存しない。保存位置とserialization形式はBuild実装の責務とする。`§39 AI Development`の`Build Definition`はこのBuild Configurationを指す。

最小Contract：

```yaml
build_configuration:
  build_target: text
  runtime_storage_target: text

  seed_data:
    include: bool
    raw_data:
      tables: [table_registry.uuid]
      exclude_rows: [row uuid]

  include:
    assets: [asset.uuid]
    functions: [Working Directory relative path]
    scripts: [Working Directory relative path]
    config: [Working Directory relative path]

  output_path: Working Directory relative path
```

具体的なfield名 / serializationはBuild実装で拡張可能とする。ただし以下の意味論は変更しない。

```text
build_target
  = Build実装が提供するApplication Output Projectionの識別子
  = 現行SSOTで定義済みのTarget: PostgreSQL Web Application Output

runtime_storage_target
  = build_targetが対応するRuntime / Storageの組
  = PostgreSQL Web Application Output
      -> ASP.NET Core API + Next.js UI / PostgreSQL
  = build_targetが対応しない組み合わせ -> Build Validation reject

seed_data.include
  = Raw DataをSeed Projectionへ出力するか

seed_data.raw_data.tables
  = Seedへ含めるPhysical Table
  = 列挙されないTableのRaw DataはSeedへ含めない

seed_data.raw_data.exclude_rows
  = 含めたTableから明示的に除外するRow

include.assets / functions / scripts / config
  = Application Outputへ含めるWorking Directory content
  = 列挙されないcontentは含めない

output_path
  = <Project>/build/ 配下のWorking Directory相対Path
  = build/ 外 -> Build Validation reject
```

Editor / Preview専用DataというData分類はRegistry / Raw Dataに持たせず、推測もしない。Production SeedへExportしないDataは、Build ConfigurationでSeedへ選択しない、または`exclude_rows`で明示的に除外する。

```text
Editor / Preview Data
  = Build ConfigurationでSeedへ選択されないRaw Data
  != Registry / Raw Data上の分類
```

#### Build Configuration Persistence

Build ConfigurationはWorking Directoryの専用fileへ永続化する。保存位置・lifetime・Authoring Dataとの照合を以下に定める (上記「保存位置とserialization形式はBuild実装の責務」を本節で具体化する。最小Contractと意味論は変更しない)。

```text
保存先
  = <Project>/build.configuration.json (Working Directory直下)
  = project.sqlite (Registry / Raw Data / Binding) には保存しない
  = functions/ / scripts/ / config/ / assets/ / build/ の外に置く
    -> Function Scan / Asset Scan / include.* / Application Output の対象にならない
  = 内容: 最小Contract + Deploy Configuration.md 3.2 の deploy拡張 (template_id / host) + 以下の file 拡張
  = 項目の参照は UUID (table / row / asset) と Working Directory相対path (functions / scripts / config)
  = 選択した項目と除外した項目を両方記録する (新しく現れた項目を判定するため)
  = serialization: UTF-8 JSON。key順・配列順を決定的に出力する (同じ選択から同じbyte列)
```

```yaml
# build.configuration.json の file 拡張 (最小Contractの key と意味論は変更しない)
build_configuration:
  seed_data:
    raw_data:
      excluded_tables: [table_registry.uuid]      # 記録済みで Excluded の Raw Data table
  exclude:
    assets: [asset.uuid]                          # 記録済みで Excluded の項目
    functions: [Working Directory relative path]
    scripts: [Working Directory relative path]
    config: [Working Directory relative path]
  default_items:                                  # 既定値の項目 (下記)。利用者がまだ選択していない項目
    - kind: raw_data_table | asset | function | script | config
      ref: table_registry.uuid | asset.uuid | Working Directory relative path
  deploy:                                         # Deploy Configuration.md 3.2。未選択なら key なし
    template_id: text
    host: text
```

```text
file 拡張の規則
  = 1つの項目は include (最小Contract の tables / include.*) と exclude (excluded_tables / exclude.*) のどちらか一方だけに現れる
  = default_items の各項目は include または exclude に記録されている (記録の無い項目への参照、kind の不一致、重複は schema違反)
  = default_items の配列順は kind、ref の序数順
  = Row は項目として記録しない。Row の選択は既存の exclude_rows の意味論だけで決まる (Row は既定値の項目にならない)
```

```text
Authority
  = Build ConfigurationのAuthorityは利用者のBuild / Export Selection。正本は build.configuration.json
  = Serviceは開いているProjectのBuild Configurationを1つ保持する
  = Build / Export Configuration Surface (Editor UI.md §13) はServiceの保持を表示・変更する
  = SurfaceはAuthoring DataからBuild Configurationを再生成しない (描画のたびに選択を初期化しない)
  = Build / ExportはServiceが保持するBuild Configurationを使う
```

```text
State (file の有無で2つの状態を区別する)
  未保存 (build.configuration.json なし)
    = Service は初期Build Configurationを in-memory で保持する。file を書かない
    = 初期Build Configuration は現在の Authoring Data だけから決まる
        seed_data.include true、全Raw Data table / 全Asset / 全functions / scripts / config を Included、exclude_rows なし
        output_path = Build実装の既定値、deploy = 未選択 (Deploy Configuration.md 3.3)
    = Authoring Data / Working Directory の変更 -> 初期Build Configurationを現在の Authoring Data で再計算する
        新しく現れた Raw Data table も Included (未保存の状態では「新しく現れた項目」の既定値を適用しない)
        default_items は常に空 (既定値の項目の区別表示なし)
        file を書かない
    = Project を開き直しても同じ規則で再計算する (Open の時期・Table の作成時期で結果が変わらない)
  最初の書込 (未保存 -> 保存済み)
    = 利用者が Surface で選択を変更した時だけ行う (Authoring Data の変更・Reconcile・Open・描画では書かない)
    = 書く内容 = その時点の初期Build Configuration + 利用者の変更
        全項目を include / exclude のどちらかに記録する。default_items は空
  保存済み (build.configuration.json あり)
    = file が正本。Service は読み込んだ内容に Reconcile を適用した結果を保持する
    = 新しく現れた項目には下記 Reconcile の既定値を与え、default_items に記録する

  Project Open (Editor Ready)
    file なし -> 未保存。初期Build Configuration
    file あり -> 読込 -> Reconcile -> 保存済み
  Surfaceでの選択変更
    -> ServiceのBuild Configurationを更新 -> fileへ書く (一時fileへ書いてrename)
    -> 変更した項目を default_items から除く
    -> 書込失敗: 変更前の状態を保持し (未保存なら未保存のまま)、Build Logへerror
  Authoring Data / Working Directory の変更 (Registry / Raw Data / Asset Scan / file作成・削除)
    未保存 -> 初期Build Configurationの再計算 (上記)
    保存済み -> Reconcile。利用者が明示した選択は戻さない
  build.configuration.json の外部変更 (Code Editor 等)
    変更・作成 -> 再読込 -> Reconcile -> 保存済み
    削除 -> 未保存へ戻る (初期Build Configuration。default_items なし)
    Service自身の書込による変更通知で、内容が保持と同じ -> 何もしない
  Project Switch / Close
    -> Serviceの保持を破棄する (fileは残る)。同じProjectのre-Readyでは保持する
```

C-1 (新しく現れたRaw Data tableを Excluded とする既定値) は保存済みの状態にだけ適用する。初期Build Configuration (Project作成直後・利用者が選択を一度も変更していないProject) の全tableを Excluded にする意味ではない。初期Build Configurationが全tableを含むことで、既存のRuntime Address Validate (Bindingが参照するRowがSeedに含まれる) は初期状態で成立したままとなる。

```text
Reconcile (保存済みの Build Configuration と Authoring Data の照合)
  既存の項目 (include / exclude に記録された項目)
    = 記録された選択 (Included / Excluded) と default_items の記録を保持する
  新しく現れた項目 (include にも exclude にも記録されていない項目)
    Raw Data table               = Excluded (excluded_tables へ記録)
    Asset / functions / scripts / config = Included (include.* へ記録)
    = default_items へ記録する
  Row
    = Reconcile の対象にしない (exclude_rows に無いRowは、含めたtableで含まれる。既存意味論のまま)
  Authoring Data から消えた項目
    = include / exclude / default_items の記録から除く (Build Configuration Validate の存在検証の対象にしない)
    = 除いた項目を Build Log へ記録する
  = Reconcile の結果が保持と異なる場合だけ file へ書く (同じ内容なら書かない)
  = Reconcile は Registry / Raw Data / Binding を変更しない
```

```text
既定値の項目 (default_items)
  = 保存済みの状態で Reconcile が新しく現れた項目に既定値を与え、利用者がまだ選択していない項目
  = Included / Excluded の値から推測しない。default_items の記録だけで判定する
  = 寿命
    再読込・Project再Open・Reconcile -> 保持する (記録された値と default_items をそのまま使う)
    利用者がその項目の選択を Surface で変更する -> default_items から除く
      (明示的な選択になる。後で既定値と同じ値へ戻しても明示的な選択のまま)
    項目が Authoring Data から消える -> default_items から除く
    file を削除する -> 未保存へ戻るため消える
  = 初期Build Configurationの項目、最初の書込で記録した項目は既定値の項目ではない
  = Surface は default_items の項目を区別して表示する (Editor UI.md §13)
```

```text
異常時
  build.configuration.json の JSON不正 / schema違反 / 未知のkey / 型違反
    -> Build Configuration Validate reject (file path / key / 理由を表示)
    -> Build / Export disabled、Surfaceの選択変更 disabled
    -> fileを自動で上書き・修復しない (Reconcile・最初の書込も行わない)
       (利用者がCode Editorで修正する、またはfileを削除して初期Build Configurationへ戻す)
    -> 修正後の外部変更通知で再読込 -> Reconcile -> 保存済み
  deploy.template_id が Template Registry に存在しない
    -> Deploy Configuration.md 3.2 Validation (既存) のとおり reject
```

```text
Code OSS extension point
  = file read / write / 監視は IFileService (fileService.createWatcher による correlated watcher)
  = Workbench Core を改変しない
```

### Build Target Filter

```text
Authoring Data
├─ Registry
├─ Raw Data
├─ Function Binding / Function Dependency / Renderer Binding
└─ Working Directory content
   (assets / functions / scripts / config)
        +
Build Configuration
        |
        v
Build Target Filter
        |
        v
Selected Authoring View
        |
        v
Application Output Projection
```

```text
Registry
  -> filter対象外
  -> Build TargetのSchema Projectionへ全体を渡す

Function Binding / Function Dependency / Renderer Binding
  -> filter対象外
  -> Application Projectionへ全体を渡す

Raw Data
  -> seed_data.include
     && seed_data.raw_data.tablesに含まれるTable
     && exclude_rowsに含まれないRow
     のみ選択

assets / functions / scripts / config
  -> include.*で列挙されたcontentのみ選択
  -> 選択されたcontentは必ずApplication Outputへ出力する (§31 Application Code Integration)
  -> Build Configuration / Surfaceで Include と表示されたcontentを出力から欠落させない
```

```text
Build Target Filter
  = deterministic
  = read-only

Build Target Filter
  -X-> Authoring Authority変更
  -X-> Registry / Raw Data / Binding書き換え
  -X-> Raw DataのEditor / Preview分類を推測
```

### Build Validation

```text
Build Configuration Validate
        |
        v
Registry Validate
        |
        v
Physical Schema Validate
        |
        v
Schema Release Validate
        |
        v
Relation Validate
        |
        v
Function Executor Validate
        |
        v
Dependency Validate
        |
        v
Runtime Address Validate
        |
        v
Renderer Validate
        |
        v
Asset Validate
        |
        v
Build
```

Build Configurationに関するValidation：

```text
Build Configuration Validate
  = build.configuration.json の読込 (§31 Build Configuration Persistence 異常時)
  = build_target / runtime_storage_targetの対応
  = output_pathがbuild/配下
  = 列挙されたTable / Row / Asset / Pathが存在
  = Application Dependency Declaration Validate (§31 Application Dependency Declaration)

Physical Schema Validate (PostgreSQL Web Application Output)
  = Application Table / 制約 / Index が Core 予約 relation (Save Data Storage、§31 Persistence Host) に解決されない

Schema Release Validate (PostgreSQL Web Application Output)
  = 現在の Registry の Schema Snapshot が最新 Schema Release の snapshot_sha256 と一致する
    (Build コマンドの自動記録後も不一致 = Conditional / Destructive の Decision 未記録または Rejected -> reject)
  = §31 PostgreSQL Schema Migration

Function Executor Validate
  = §31 Primitive Library Integration の Function Executor Validate に従う
    (Core Primitive の実装は Primitive Library から解決し、include.functions の Program を要求しない)

Runtime Address Validate
  = Bindingが参照するRowがBuild Target Filterで除外されていない

Renderer Validate
  = Renderer Binding と renderer_registry の整合 (既存規則)
  = §31 Renderer Library Integration の Renderer Validate (Core Renderer の実装解決・Contract 適合・Asset kind 適合)

Asset Validate
  = Renderer Bindingが参照するAssetがinclude.assetsに含まれる
  = §31 Asset Resource Integration の Asset Resource Validate (source 実体の存在・path 境界・出力 path 衝突)
```

### Application Output

BuildはAuthoring DataをApplication実行形式へProjectionする。

```text
Authoring

Project Working Directory
        |
        v
project.sqlite
├─ Registry
├─ Raw Data
├─ Relation
├─ Function Binding
├─ Function Dependency
└─ Renderer Binding
        |
        v
Build
        |
        +-----------------------------+
        |                             |
        v                             v
Application Definition         Application Program
        |                             |
        v                             v
Schema / Data / Binding        Runtime / Renderer
        |                             |
        +--------------+--------------+
                       |
                       v
              Application Output
```

```text
Authoring Authority
  != Build Package Format
```

EditorはBuild Outputへ含めない。

```text
Editor
  = excluded
```

Build Outputのserializationおよび配置形式はBuild実装の責務。

### Application Definition Registry Projection

Application Definition (`application.definition.json`) は、Registry (table_registry / enum_registry / relation_registry) を欠落なく決定的に投影する `registry` を持つ (PR #264 Owner決定 G-2)。Application は Definition だけから Registry の定義情報を復元できる。Definition は Build Projection であり、Registry へ逆生成しない (§6 Transaction)。

```json
{
  "tables": [ "... 既存 key (変更しない)" ],
  "relations": [ "..." ],
  "functions": [ "..." ],
  "renderers": [ "..." ],
  "bindings": { "...": "..." },
  "registry": {
    "tables": [ { "uuid": "...", "index": 0, "schema": "items", "name": "...", "label": "...", "created_at": "...", "columns": [ { "uuid": "...", "index": 0, "name": "...", "label": "...", "kind": "enum", "not_null": true, "unique": false, "writable": true, "searchable": false, "enum": "...", "element_kind": null } ] } ],
    "enums": [ { "uuid": "...", "index": 0, "name": "...", "label": "...", "values": [ { "value": "...", "label": "..." } ], "group_tags": [], "created_at": "..." } ],
    "relations": [ { "uuid": "...", "index": 0, "name": "...", "label": "...", "main_table": "...", "relations": [ { "join_table": "...", "main_column": { "column_uuid": "..." }, "join_column": { "row_identity": true }, "relation_type": "inner" } ], "created_at": "..." } ]
  }
}
```

```text
対象
  = Build Target の Schema Projection に渡す Registry 全体 (§31 Build Target Filter: Registry は filter対象外)
  = table_registry / enum_registry / relation_registry の全 entry
  = function_registry / renderer_registry は既存 key (functions / renderers) のまま。registry に含めない

内容
  = 各 entry の field を §8 / §10 / §11 の field 名・値のまま出力する (Registry に保存された値。補完・推測・既定値の追加をしない)
  = label が空の場合は空文字のまま (表示用の補完をしない)
  = values の順序、group_tags の順序、columns の順序 (保存順)、relations の順序は保存順を保つ

順序 (決定性)
  = entry: index 昇順、同じ index は uuid の ordinal 昇順
  = object の key: 上の例の順
  = 同じ Authoring Data + Build Configuration から byte 単位で同じ file を生成する

互換
  = 既存 key (tables / relations / functions / renderers / bindings) の名前・構造・値を変更しない
  = registry は追加 key。生成API (Request Validation、§31 Web Application Program) は既存 key だけを使う

境界
  = Application 側の Registry 保存領域 (例: Application の reg schema)、業務 metadata、Deploy 状態、業務ロジックを
    Definition に含めない・Core に持ち込まない
  = Definition から Registry を逆生成しない (Editor の Authority は Registry)
```

### Application Code Integration

Application固有の処理・Web UIは、Working Directory上の手書きApplicationコード (§39 Application Code Boundary) として実装する。Buildは生成コードと手書きApplicationコードを統合したApplication Outputを出力する。

```text
Working Directory (Authoring Authority)
├─ functions/  (C# Applicationコード / Function Definition Declaration 等)
├─ scripts/
└─ config/
        |
        v  include.* (Build Target Filter)
        |
        v
Build
  = 生成コード (Registry / Binding のProjection)
  + 選択されたApplicationコード (Working Directoryからcopy)
        |
        v
Application Output
```

```text
配置 (PostgreSQL Web Application Output)
  include.functions の *.cs          -> C# API project にcompile対象として含める
  include.functions の Next.js code  -> Next.js UI project の Application領域に含める
  include.functions のその他 / scripts / config -> Application Output の対応領域へcopy
  = 配置先のpath規則はBuild実装が決定し、Working Directory相対pathから決定的に導出する
  = 生成コードのfileと同じ出力pathになる場合 -> Build Validation reject (上書きしない)
```

```text
Extension Point (生成コードが提供する安定Contract)
  C# API
    = IApplicationFunction (executor名で解決する Application Function。Core Primitive の executor と同名は起動時 reject、§31 Primitive Library Integration)
    = Application Module: 手書きコードが service 登録 / endpoint 追加を行う型を
      生成 Program.cs が起動時に発見して呼び出す (assembly scan 等)
    = Application Migration Check (§31 PostgreSQL Schema Migration。省略可能。Migration の適用前検査)
    = 生成 Program.cs を編集せずに Application Function / 独自API を追加できる
  Next.js UI
    = Application 領域の page / component を生成UIのroutingへ組み込む
    = rendererComponents (Renderer executor -> component) を Application 側から登録できる
      (Application Renderer のみ。Core Renderer の executor と同名は生成 UI の Renderer 構成時に reject、§31 Renderer Library Integration)
  具体的なinterface名 / 発見方式 / 配置pathは Build 実装が決定し、生成コードの公開Contractとして維持する
```

```text
Authentication / Authorization Extension (C# API)
  Authority
    = 認証方式 / 権限 / 保護対象の決定は Application (§39)。Core は認証方式・ライブラリを選ばない
  Contract (生成コード)
    = Application Module の service 登録は生成 Program.cs の Application build より前に呼ばれる
    = Application Module が登録した認証 / 認可 (Authorization FallbackPolicy を含む) は、
      生成endpoint (Table CRUD / Definition / Function) と Application endpoint の両方に適用される
    = 生成endpointは自身で AllowAnonymous / 認可metadata を付けない (保護の判断を Application policy に委ねる)
    = middleware順序: CORS -> 認証 -> 認可 -> endpoint
      -> CORS preflight (OPTIONS) は認可より前に CORS で応答する
    = Application Module が認証 / 認可を登録しない場合、生成endpointは認証を要求しない (現行挙動)
  異常時
    = Application が認証 / 認可を登録し、未認証の要求が policy を満たさない -> 生成endpointは 401 / 403 (framework標準の応答)
    = Core は Application の認証設定を検証・補完しない
```

```text
Rule
  = 手書きApplicationコードの正本は Working Directory とする
  = Build は Working Directory の Applicationコードを変更しない
  = 再Build / 再Export は Working Directory から再統合するため、手書きコードを失わない
  = 生成物 (build/ 配下) の直接編集を制作経路として前提にしない
  = Application固有コードの内容 (認証 / 業務処理 / 画面) を Build は解釈しない
```

Previewと生成Web UIの表示一致は本節の要件としない。生成Web UIのApplication固有画面はApplicationコードの責務とする。

### Primitive Library Integration

Build は、Application が利用する Core Primitive の Library 実装を、Execution Context ごとに Application Output へ自動統合する (Issue #286 Owner承認)。Application 開発者に Core Primitive を再実装させない。

```text
解決順序
  Function Binding (Build Target Filter 後に含まれるもの)
    -> function_registry entry -> 論理 executor (§18 Function Name Resolve)
    -> execution.contexts × Build Target -> environment / language (§19 Execution Context)
    -> Primitive Library Registry Resolve (executor, language) (§17 Primitive Library Registry)
    -> environments に当該 environment を含むことを確認
    -> 対象 Runtime の project へ統合
```

```text
統合 (PostgreSQL Web Application Output)
  backend (csharp)
    = 利用される executor の csharp 実装と csharp/Support.cs を api/PrimitiveLibrary/ へ出力 (Library Resource から copy)
    = backend で利用される executor がなくても api/RuntimeCore/ を出力する場合 (§31 Generated Function Runtime) は、
      その依存として csharp/Support.cs を出力する (executor 実装は出力しない)
    = 生成 FunctionRuntime は Core Primitive を executor で解決して呼ぶ (Application Function の登録を必要としない)
    = /api/functions/{binding} は contexts に backend を含む Binding のみ実行する。含まない Binding -> 404 ProblemDetails
  frontend (typescript)
    = 利用される executor の typescript 実装と typescript/support.ts を ui/lib/primitive-library/ へ出力
    = 生成 ui/lib/functions.ts が contexts に frontend を含む Binding を Primitive Library で local に評価する
      (Backend / Editor API へ Primitive 実行を要求しない。fetch / HTTP を使わない)
  = 単一 Binding の呼出し契約 (executor / constructor / input / parameters -> output) は Frontend / Backend で同じ。
    Execution Plan / Source Resolve / Loop / Target Merge の生成 Runtime は §31 Generated Function Runtime に従う
  = 出力 path は決定的とする。Application コードの出力 path と衝突する場合は既存規則どおり Build Validation reject (上書きしない)
  = 利用されない executor の実装は出力しない。同じ入力から同じ Application Output を生成する

Application コードとの関係
  = Application 固有コードの既存統合経路 (§31 Application Code Integration、IApplicationModule / IApplicationFunction / Next.js Application 領域) は維持する
  = IApplicationFunction の Executor が Core Primitive の executor と同じ
      -> 生成 C# API は起動時 (endpoint 公開前) に reject する (暗黙の上書き・優先順位なし)
  = Build は Application コードを解釈しない (C# を構文解析して衝突を推測しない)

Dart
  = Dart Library は Library Resource に含むが、どの Build Target にも統合しない (Flutter Build Target は未対応)
```

```text
Function Executor Validate (Issue #286 以降)
  = Build に含まれる Function Binding ごとに:
      function_registry entry が存在する (Missing Definition)
      Registry Conformance (§15)
      execution.contexts が定義されている (execution context undefined)
      各 Context が Build Target に定義されている (unsupported execution context)
      (executor, language) の実装が Primitive Library Registry に存在する (missing implementation)
      実装の environments が当該 environment を含む (incompatible environment)
      Persistence Primitive の Context が Persistence Host を持つ (host capability unavailable)
      function_output 依存の Context 包含 (§19 Execution Context、cross-context dependency)
  = Core Primitive の Program を include.functions に要求しない
    (従来の「executor の Program が include.functions に含まれる」要求を置き換える)
  = 違反は stage FunctionExecutor の BuildValidationError とし、binding / executor / context / language を message に含める
```

### Generated Function Runtime

Build は Runtime Contract (§22 Runtime Contract) を実装する Runtime Library を Execution Context ごとに Application Output へ統合し、生成 Application が Editor なしで Function Binding / Dependency / Target Merge を実行できるようにする (Issue #287 Owner判断)。Application 開発者に Execution Plan / Source Resolve / Target Merge を再実装させない。

```text
Runtime Library
  = Runtime Contract の言語別実装。Function Execute は Primitive Library (§17 Primitive Library Registry) で executor を解決する
  = typescript: Primitive Library typescript 実装と同じ依存制約 (self-contained、vs/base / Node built-in / npm / DOM-only API を使わない)
  = csharp: .NET 標準ライブラリのみ
  = Library Resource として決定的に埋め込む (drift check)。Editor Runtime (runtimeLoop.ts) は置換しない
    -> Editor Runtime と各 Runtime Library の同一性は §22 Runtime Conformance で検証する

出力 (PostgreSQL Web Application Output)
  frontend = ui/lib/runtime/  (contexts に frontend を含む Binding、または Renderer Binding が Build に含まれる場合のみ。
                               Renderer Binding のみの場合は空の Plan で Load し、Runtime State = Initial State。§31 Renderer Library Integration)
  backend  = api/RuntimeCore/ (backend Host Library が Build に含まれる場合のみ。含まれるのは次のいずれか)
               - contexts に backend を含む Binding が Build に含まれる
               - contexts に frontend を含む Save / Load Binding が Build に含まれる
                 (backend Host が POST /api/runtime/persistence を提供する。§31 Persistence Host)
             = Host Library の depends_on (Host Storage Library.md §7) に従う出力であり、実行・公開条件ではない。
               backend Plan の Load と frame / state endpoint の公開は「Backend Runtime Host」の条件に従う
  = 出力 path は決定的。Application コードの出力 path と衝突 -> Build Validation reject (上書きしない)
```

```text
Context ごとの Execution Plan
  = Context C の Execution Plan = Build に含まれ contexts に C を含む Binding と、その間の function_dependency
  = Context 間 function_output 依存は Build reject (§19 Execution Context) のため、各 Context の Plan は閉じている
  = 同じ Binding を frontend / backend の両方で実行できる。各 Context は独立した Runtime State を持ち、互いに同期しない
    (Context 間の状態同期・ネットワーク同期を定義しない。frontend の frame を backend 通信へ固定しない)
  = 生成 Runtime は application.definition.json から Load 時に Plan を構築する。Build は Plan を手書きコードとして出力しない
  = Build Validation (Dependency Validate / Runtime Address Validate) と生成 Runtime の Load Validate は同じ規則とする。
    Build 成功した Definition が生成 Runtime の Load Validate で reject される場合は Build 側の不具合とする
```

```text
Frontend Runtime Host (生成 Next.js UI、typescript)
  Load
    = 生成 UI が保持する application.definition.json から frontend Plan を構築する
    = Initial State = Plan が参照する row (state source / target の address) と Renderer Binding が参照する row の値を、
      Load 時に1回だけ生成 Table 読取 API から取得する
    = 参照 row が存在しない / 取得失敗 -> Load reject (Runtime を開始しない、Application へ error 通知)
    = Load 後の frame 実行は HTTP を使わない (Primitive / Plan / Merge を backend / Editor へ要求しない)
  Frame Loop
    = start 後、Host は表示 frame (requestAnimationFrame) ごとに 1 frame を実行する。stop で停止する
    = time     = Runtime start からの経過秒 (monotonic clock)
    = progress = Application が設定した値 (初期値 0)
    = input    = Application が設定した入力名 -> 値 の frame 開始時点 snapshot (frame 中の変更は次 frame)
    = events   = 前 frame 以降に Application が発行した event (到着順)。当該 frame で消費する
    = persistence = Frontend Persistence Host が受け取った Persistence Result (§31 Persistence Host。応答到着後の最初の frame、step は完了を待つ)
    = frame reject -> Runtime State 不変、Host は Loop を停止し Application へ error を通知する
      (reject された frame の events は再配送しない。再開は Application が start を呼ぶ)
  Application Contract (生成コードの公開 Contract)
    = start / stop / step(frameInput) (明示 frame 実行。テスト・決定的再生用)
    = setInput(key, value) / clearInput(key) / emit(key, payload?) / setProgress(value)
    = Runtime State の読取と frame 完了通知 (Renderer / Application 画面は Next State の consumer)
  Lifecycle
    = Runtime State は page の寿命に従う transient state (再読込で Initial State から再 Load、§24 / §32)
```

```text
Backend Runtime Host (生成 C# API、csharp)
  Load
    = contexts に backend を含む Binding が存在する場合、API 起動時 (endpoint 公開前) に backend Plan を構築し、
      Initial State を PostgreSQL の参照 row から読む
    = Load reject -> API 起動失敗 (endpoint を公開しない、binding uuid と理由を log へ出力)
    = contexts に backend を含む Binding が存在しない場合は、api/RuntimeCore/ が出力されていても Load を行わず、
      既定 Instance を作らず、POST /api/runtime/frame と GET /api/runtime/state を公開しない
  Runtime Instance
    = Runtime State は process memory の transient state。PostgreSQL へ書き戻さない (§24 / §32)。API 再起動で Initial State から再 Load
    = 既定 Instance は1つ。同一 Instance の frame は直列に実行する (同時要求は順に処理)
    = Application Module は追加 Instance を生成できる。Instance の scope / 寿命 / 利用者単位の分離は Application Responsibility (§39)
    = 常駐 frame loop / server-side timer を持たない。backend の frame は明示要求ごとに1回実行する (tick Binding はその frame で実行)
  Frame 要求
    = in-process: 生成 Runtime Instance の ExecuteFrame(frameInput) (Application コードから time を明示指定できる)
    = HTTP: POST /api/runtime/frame { progress?, input?, events? }
        persistence は Backend Persistence Host が供給する (body に含む -> 400、§31 Persistence Host)
        time = Host が付与する Instance Load からの経過秒 (monotonic)。HTTP 要求は time を指定しない
        200 = Frame Result (executed / targets / persistence / persistenceResults / diagnostics)
        frame reject -> 422 ProblemDetails (binding uuid / 理由)、Runtime State 不変
        不正な body (object でない / time・progress 以外の型不正) -> 400 ProblemDetails
    = HTTP: GET /api/runtime/state -> 既定 Instance の Runtime State (Plan 参照 entity 値 / function output / time / progress)
    = 認証 / 認可は生成 endpoint と同じく Application policy に従う (§31 Application Code Integration)
```

```text
既存の /api/functions/{binding} (Single Binding Invocation)
  = 互換性のため維持する。Runtime Contract ではない
  = executor 単独呼出し (Primitive Library / IApplicationFunction) のみ行い、Source Resolve / Plan / Target Merge / Runtime State 変更を行わない
  = contexts に backend を含む Binding のみ実行する (§31 Primitive Library Integration)
  = Runtime Contract が必要な Application は Frontend Runtime Host / backend の Frame 要求を使う

Persistence
  = Save / Load Binding の Persistence Request は当該 Context の Persistence Host が処理する (§31 Persistence Host、Issue #290)
  = Persistence Host を持たない Context の Save / Load Binding -> Build Validation reject (host capability unavailable、§31 Primitive Library Integration)

Renderer
  = Renderer は Frontend Runtime Host の Next State の consumer とする。生成 Application の Renderer は §31 Renderer Library Integration (Issue #291)
```

```text
検証 (完了条件)
  = §22 Runtime Conformance Vectors を Editor Runtime / typescript Runtime Library / csharp Runtime Library が全件通過する
  = Build -> Deploy (Deploy Configuration.md 7.2 E2E) した生成 Application を Editor 停止状態で実行し、
    複数 Function の依存 Chain・Target Merge を含む Binding について
      frontend: step / start による frame 結果
      backend : POST /api/runtime/frame の frame 結果
    が同じ Definition / Initial State / Frame Input 系列の Editor Runtime の結果と一致することを evidence に記録する
  = 手書きの Execution Plan / Source Resolve / Target Merge を Application コードに置かないこと (fixture の Application 領域が当該処理を持たない)
  = 生成ファイルの存在のみ・Editor Preview の成功のみを完了としない

Non-Goals
  = Application 固有のロジック / 新しいゲームエンジン / Flutter Build Target / Multiplayer
  = Context 間の状態同期・ネットワーク同期、backend の常駐 tick / scheduler
  = 生成 Application の Renderer (§31 Renderer Library Integration)。Persistence Host は §31 Persistence Host
```

### Persistence Host

Build は、生成 Application の各 Execution Context に Save / Load (§17 Persistence Primitive) の Persistence Request を処理する Persistence Host を供給し、Runtime Storage Target に Core 所有の Save Data Storage (§32 Runtime Save Data) を供給する (Issue #290 Owner判断)。Application 開発者に Core の Save Data Storage / Persistence Host を再実装させない。Save / Load の意味論は §22 Persistence Request / Persistence Result Reflection と §32 を変更しない。

Runtime Host / Persistence Host / Save Data Storage の実装は Host Library / Storage Library として Core が供給する (Host Storage Library.md、Issue #308)。Host と Storage は storage-contract の Storage Port でのみ結合し、本節の Storage Operation / Persistence Scope / HTTP 契約 / Save Data Storage DDL の意味論は Host / Storage によらず変更しない。 AWS Lambda / DynamoDB 向けの Host / Storage は Editor Build Target を追加せず Editor 外 Build で使う Library として AWS Lambda DynamoDB Library.md が定義する (Issue #309)。

```text
Authority / Boundary
  Runtime Loop / Runtime Library      = Persistence Request の発行と次 frame の Result 反映のみ (Storage を読み書きしない、§22)
  Persistence Host                    = Request を Request Order で Storage Operation に変換し Result を返す (Runtime Host の一部、§22)
  Save Data Storage                   = Storage Target 上の registry.current / logs.savedata (Core 所有、§32 Runtime Save Data)
  Application                         = What / When / Scope to Save / Load (§32 Application Responsibility)、Persistence Scope の決定、認証 / 認可 policy
  Editor (project.sqlite)             = Editor Preview 用 Save Data。生成 Application の Storage へ複製しない
  Primitive Library                   = Host を供給しない (§17、§19 Host 能力)
```

#### Save Data Storage (PostgreSQL)

PostgreSQL Web Application Output は、Save / Load Binding の有無に関わらず Save Data Storage を Required Runtime Schema (§31 PostgreSQL DDL) として `001_init_postgresql.sql` に含める。Binding の追加・削除で Core 所有 Table の作成・削除 (Schema Migration の Add / Remove) を発生させないため、常に出力する。

```sql
CREATE SCHEMA IF NOT EXISTS "registry";
CREATE SCHEMA IF NOT EXISTS "logs";
CREATE TABLE "logs"."savedata" (
	"uuid" UUID NOT NULL,
	"timestamptz" TIMESTAMPTZ NOT NULL,
	CONSTRAINT "pk_core_savedata" PRIMARY KEY ("uuid")
);
CREATE TABLE "registry"."current" (
	"uuid" UUID NOT NULL,
	"saveId" UUID NOT NULL,
	"key" TEXT NOT NULL,
	"data" JSONB NOT NULL,
	CONSTRAINT "pk_core_current" PRIMARY KEY ("uuid"),
	CONSTRAINT "uq_core_current_key" UNIQUE ("key")
);
```

```text
物理 Schema
  = §32 Runtime Save Data の論理 Model (registry.current / logs.savedata) をそのまま PostgreSQL へ投影する
    (Editor Built-in DDL 001_savedata.sql の registry__current / logs__savedata と同じ column / UNIQUE key / UPSERT conflict target)
  = saveId -> logs.savedata.uuid は論理参照 (Editor DDL と同じく物理 FK を作らない。同一 transaction で書く)
  = registry.current の mutation history Table は追加しない (§32 で具体 Table を固定しないため)
Relation 名の予約
  = logs.savedata / pk_core_savedata / registry.current / pk_core_current / uq_core_current_key は Core 予約
  = Application Table (Logical Namespace logs) の Table / 制約 / Index 名が予約名と同じ PostgreSQL relation に解決される
      -> Physical Schema Validate で Build Validation reject (上書き・改名しない)
  = Application Table の Logical Namespace は items / logs のみのため registry schema とは衝突しない
Schema Migration (§31 PostgreSQL Schema Migration)
  = Schema Snapshot の runtime に Core 固定 Identity (core.savedata.event / core.savedata.current) として含める
  = Release に無い -> Table Add (Safe)。Core 所有 Table の Remove / 変更 Operation は生成しない
Data
  = Seed (002_seed_data.sql) は Save Data を含めない。project.sqlite の registry.current / logs.savedata を出力しない
  = 生成 Table API (CRUD) / application.definition.json の tables に含めない (Application Table ではない)
  = Application コードが自身の SQL で読むことは禁止しない (Application Responsibility)。書込みは Persistence Host 経由を Core の経路とする
```

#### Storage Operation

各 Persistence Host は同じ Storage Operation を実行する。Editor Preview の Host (`runtimePersistenceHost.ts`、project.sqlite) と同じ意味論とする。

```text
Save (1 Request)
  = 1 transaction:
      INSERT logs.savedata (uuid = 新しい Save Identity, timestamptz = Host の現在時刻 UTC)
      registry.current UPSERT ON CONFLICT (key):
        新規 key -> uuid = 新しい uuid, saveId, key, data
        既存 key -> uuid 維持、saveId / data を更新
  = COMMIT -> status ok / 例外・制約違反 -> ROLLBACK -> status failed (Save Event も current も残らない)
Load (1 Request)
  = registry.current の key の data を読む -> ok (value = data) / 行なし -> not_found / 例外 -> failed
Request Order
  = 1 frame の Request を Execution Plan 順に1件ずつ処理する。Request 間を1 transaction にまとめない (§22 Save Request)
  = 同一 key への複数 Save は後の Request が最終値
-X-> Automatic Persistence / Every Frame Persistence / Request に無い key の読み書き
```

#### Persistence Scope

`registry.current.key` は Application-defined であり、Save Slot / 利用者等の scope は Application が key に含める (§32 Save Identity)。Function Binding の `parameters.key` は定数であるため、生成 Application では Host が Application の決めた Persistence Scope を key に付与する。

```text
Persistence Scope Mode (1 Deploy で1つ。Application が決める)
  application (既定)
    = Application 全体で1つの Save Data 空間。stored key = Binding の key
    = 全利用者・全 Runtime Instance が同じ key を共有する (Build Log に「Persistence Scope: application (shared)」を出力する)
  named
    = Application Module が IPersistenceScopeProvider を登録した場合
    = stored key = scope + "/" + Binding の key  (scope は [A-Za-z0-9_.-]{1,64}。"/" を含まない)
    = scope の決定 (利用者 ID / Save Slot / tenant 等) は Application が行う。Core は認証情報から scope を推測しない
    = named mode で scope が得られない Request (provider が null / 不正な scope を返す、scope 未指定の Instance)
        -> Storage Operation を行わない (HTTP: 403 ProblemDetails、in-process: status failed + diagnostics)
        -> application scope へ fallback しない
Mode の変更
  = 既存 Save Data の key 変換は Application の Data 移行責務 (Core は自動変換しない)
Editor Preview
  = 常に application mode (key をそのまま保存する。既存の Preview 挙動を維持)
```

#### Backend Persistence Host (生成 C# API)

```text
供給
  = contexts に backend を含む Save / Load Binding が Build に含まれる場合、api/RuntimeCore/ の Runtime Instance に
    PostgreSQL (Npgsql、ConnectionStrings__Application) の Persistence Host を結合する
Frame
  = Instance の frame (ExecuteFrame / POST /api/runtime/frame) が commit した後、同じ Instance の直列化の中で
    Persistence Request を Request Order で処理し、Result を Instance に保持する
  = 保持した Result は当該 Instance の次 frame の Input Capture で渡す (Editor Preview と同じ frame N+1)
  = frame reject -> Request を処理しない (§22)
  = Host が Result を供給するため、frameInput.persistence の外部指定を受け付けない
      HTTP: body に persistence を含む -> 400 ProblemDetails (Runtime State 不変)
      in-process: ExecuteFrame に persistence を渡す -> ArgumentException
  = 200 Frame Result に persistence (発行した Request) と persistenceResults (処理結果) を含める
Scope
  = 既定 Instance: application mode では application scope。named mode では scope なし (Save / Load は failed + diagnostics)
  = Application コードは Instance 生成時に Persistence Scope を指定できる (named mode の利用者単位 Instance 等)
```

#### Frontend Persistence Host (生成 Next.js UI)

Frontend の Save Data Storage は Backend と同じ PostgreSQL とし、生成 API の Persistence endpoint を経由する。Browser storage (localStorage / IndexedDB 等) を Save Data Storage として使わない。

```text
生成 API endpoint
  POST /api/runtime/persistence  (contexts に frontend を含む Save / Load Binding が Build に含まれる場合のみ公開する。
                                  backend Binding の有無によらない)
    body     = { requests: [{ binding_uuid, operation, key, data? }] }  (frame の Persistence Request list そのまま)
    200      = { results: [{ binding_uuid, operation, key, status, value? }] }  (Request 順)
  Validation (全 Request を検証してから Storage Operation を行う。1件でも不正なら全体 400、Storage 不変)
    = body が object、requests が array
    = binding_uuid が Definition の Save / Load Binding であり、その contexts に frontend を含む
    = operation が Binding の executor と一致 (Save -> save / Load -> load)
    = key が当該 Binding の parameters.key と一致 (Definition に無い key の読み書きを受け付けない)
    = save は data (JSON 値) を持つ
  認証 / 認可
    = 生成 endpoint と同じく Application policy に従う (§31 Application Code Integration)。AllowAnonymous を付けない
  Scope
    = named mode: IPersistenceScopeProvider が当該 HTTP 要求から決めた scope。得られない -> 403 ProblemDetails、Storage 不変
    = Browser は scope を指定しない (body / header の scope を受け付けない)

Frontend Runtime Host
  = frame commit 後、Persistence Request を順序を保って endpoint へ送る (同時に送る batch は1つ。後続は前の応答後に送る)
  = 応答の Result は応答到着後の最初の frame の Input Capture で渡す
    (到着前の frame では Save / Load target を変更しない、§22 Persistence Result Reflection)
  = step(frameInput) は未完了の Persistence 処理の完了を待ってから frame を実行する
    (step 系列は Editor Preview と同じく Request frame N の Result を frame N+1 で反映する。テスト・決定的再生用)
  = 通信失敗 / 4xx / 5xx -> 当該 batch の全 Request を status failed とし Diagnostics を通知する
    (通信断で Save の commit 有無が不明な場合も failed とする。確認は Application が Load で行う)
  = Load 後の frame 計算自体は HTTP を使わない (§31 Generated Function Runtime)。HTTP は Persistence Host の Storage Operation に限る
```

```text
Build Validation
  = §19 Host 能力: PostgreSQL Web Application Output は frontend / backend の両 Context に Persistence Host を供給する
    -> Save / Load Binding は host capability unavailable にならない
  = Runtime Storage Target を持たない Build Target (未対応 Target) は Persistence Host を供給しない -> 従来どおり reject

検証 (完了条件)
  = Persistence Host Conformance Vectors
      Host 非依存の Storage 初期状態 / Persistence Request 系列 / Scope / 期待 Result と期待 Storage 状態
      (新規 key / 同一 key 更新で uuid 維持・saveId 更新 / 別 key / not_found / Save 失敗時 ROLLBACK で Save Event が残らない /
       Request Order / named scope の key 分離 / scope なしの拒否)
      を Editor Host (project.sqlite) / C# Host (実 PostgreSQL) / 生成 API endpoint 経由の Frontend Host が全件通過する
      (case の書換え・skip・Host 別期待値を禁止。未実行を成功に数えない)
  = Deploy Configuration.md 7.2 E2E step 13: Build -> Deploy した生成 Application を Editor 停止状態で実行し、
    手書きの Core Storage / Host なしに frontend / backend の Save -> Load が成立し、API / DB container 再起動後も保持されることを evidence に記録する
  = Editor Preview と同じ Definition / Frame Input 系列で Save / Load target の frame 結果が一致すること
  = 初期データ・project.sqlite の Save Data が PostgreSQL に複製されないこと、Persistence endpoint が Application 認可 policy を迂回しないこと
  = 生成ファイルの存在のみ・Editor Preview の成功のみを完了としない

Non-Goals
  = Application 固有の Save System (Save Slot UI / Auto Save / Cloud 同期)、Offline 用 Browser storage、
    PostgreSQL 以外の Storage Target、registry.current mutation history Table の具体化、Context 間の Save Data 同期通知
```

### Asset Resource Integration

Build は include.assets で選択された Asset の実体を Application Output に含め、生成 Application が Asset の論理 UUID から実行時 Resource を Editor なしで解決できるようにする (Issue #288 Owner判断)。Asset の UUID Authority は Asset Registry (§29 Asset Registry Persistence) とし、Build は UUID を生成・変更しない。

```text
Selected Authoring View の assets (include.assets のみ)
        |
        v
Asset Resource Validate
        |
        v
Asset Registry Projection  (Application Definition の assets)
        +
Asset Manifest             (Execution Context ごとの Resource 参照)
        +
Asset Resource             (source の実体 copy)
        |
        v
Application Output
```

```text
Application Definition の assets (追加 key、§31 Application Definition Registry Projection と同じ規則)
  = 選択された Asset の Registry 値: uuid / index / name / label / kind / metadata (補完・推測なし)
  = source (Working Directory相対path) / Editor の絶対path / project.sqlite の情報を含めない
  = 順序: index 昇順、同じ index は uuid の ordinal 昇順
  = 既存 key の名前・構造・値を変更しない。生成 API の既存処理は assets を必要としない
```

```text
Asset Manifest (Execution Context ごとに1つ、決定的)
  entry = { uuid, kind, media_type, size, sha256, resource }
    resource   = 当該 Context の実行時 Resource 参照 (Context 内相対。Build Target ごとの規則で決定的に導出)
    media_type = source の拡張子 (小文字) から固定表で決定
                 png image/png, jpg|jpeg image/jpeg, gif image/gif, webp image/webp, bmp image/bmp, svg image/svg+xml,
                 wav audio/wav, mp3 audio/mpeg, ogg audio/ogg, ttf font/ttf, otf font/otf, woff font/woff, woff2 font/woff2,
                 glsl|vert|frag|wgsl text/plain, それ以外 application/octet-stream
    size / sha256 = Build が読み取った source 実体の byte 数 / SHA-256 (hex 小文字)
  = entry 順序は Application Definition の assets と同じ。同じ Authoring Data + Build Configuration + 同じ file 内容から byte 単位で同じ Manifest を生成する
  = 選択されない Asset は Manifest・Resource に含めない

Asset Resource
  = 出力 file 名 = <uuid (小文字)><.ext>。ext = source の拡張子 (小文字、[a-z0-9]{1,16} のときのみ、それ以外は拡張子なし)
    -> 同名 file / 異なる UUID / 異なる path の Asset は UUID で区別され、出力 path は衝突しない
    -> 同じ内容の別 UUID Asset は UUID ごとに出力する (内容で統合しない)
  = Build は Manifest の sha256 を計算した byte 列をそのまま出力する (読取と copy の間の差異を作らない)
```

```text
配置 (PostgreSQL Web Application Output)
  frontend (Next.js UI)
    = Resource: ui/public/assets/<uuid><.ext>  (Next.js static file として配信)
    = Manifest: ui/lib/asset-manifest.json、resource = assets/<uuid><.ext>
    = 生成 ui/lib/assets.ts: resolveAsset(uuid) -> { uuid, kind, name, label, metadata, media_type, size, sha256, url }
        url = Next.js の basePath を考慮した Resource の URL (Application コードは path を組み立てない)
        Manifest に無い uuid -> AssetResolveError (fallback・空画像・JSON表示で代替しない)
  backend (ASP.NET Core API)
    = Resource: api/Assets/<uuid><.ext>、Manifest: api/Assets/asset-manifest.json (publish 出力へ copy)
    = 生成 IAssetResolver (DI 登録): Resolve(uuid) -> descriptor + OpenRead()。publish 出力の base directory 基準で解決する
        Manifest に無い uuid -> AssetNotFoundException
    = Asset 配信用の HTTP endpoint は生成しない (配信は frontend の static file。必要な Application は Application Module で追加する)
  = 出力 path が生成コード / Application コード (§31 Application Code Integration) の出力 path と衝突 (大文字小文字を区別せず比較)
      -> Build Validation reject (上書きしない)
  = 現行 Target は全 kind を file Resource として配信できる。kind を配信できない Build Target を追加する場合は、
    当該 Target の Asset Validate で reject する (未対応 Target を対応済みと扱わない)
```

```text
Asset Resource Validate (§31 Build Validation の Asset Validate)
  = include.assets の各 Asset が Asset Registry に存在する (Missing Definition。file が見つからない Missing entry を含む)
  = source が assets/ 配下の Working Directory相対path に正規化できる (絶対path / ../ / drive / backslash -> reject)
  = source の実体が regular file として存在し読み取れる (欠落・directory・読取失敗 -> reject)
  = Renderer Binding の asset_uuid が include.assets に含まれる (既存規則)
  = 出力 path の衝突 (上記)
  = 違反は stage Asset の BuildValidationError とし、asset uuid と理由を message に含める。暗黙 fallback・欠落の黙認をしない
```

```text
生成 Application での解決
  = Renderer Binding の asset_uuid は resolveAsset / IAssetResolver で解決する
  = 生成 UI の renderer 値解決 (ui/lib/renderers.tsx resolveValues) は asset input に解決済み descriptor を渡す
    (asset_uuid だけを渡さない)。解決できない asset_uuid -> 当該 Renderer の描画を error とし Application へ通知する
  = 生成 Application は Working Directory / project.sqlite / Editor を読まない。Asset の実体は Application Output に含まれた Resource のみ

Renderer との境界
  = Asset input の kind 適合 (Sprite は image | sprite 等) と描画は Renderer Library (§27 Renderer Library、§31 Renderer Library Integration) の責務。本節は解決済み descriptor を供給する
  = 新しい描画 / 音声 / font engine、kind 専用 Renderer の新設は本節の対象外
```

```text
検証 (完了条件)
  = Sprite 等が参照する Asset を選択した Application を Build -> Deploy (Deploy Configuration.md 7.2 E2E) し、Editor 停止状態で
    resolveAsset(uuid) の url から取得した byte 列の SHA-256 が Manifest / Working Directory の source と一致すること、
    IAssetResolver.OpenRead で同じ結果になることを evidence に記録する
  = 選択されない Asset が Output に存在しない、参照欠落 (Missing / 未選択) の Build reject、
    同名 file・異なる UUID・異なる path の Asset が区別されること、再 Build の Output (Manifest / Resource) が byte 一致すること、
    既存 Asset Validate の reject が維持されることを確認する
  = 生成 Application の Output・実行中の参照に Working Directory の絶対 path / project.sqlite が現れないことを evidence 化する
  = Project を閉じて再 Open した後も renderer_binding / include.assets の asset UUID が有効なまま Build できること (§29 Asset Registry Persistence)
  = 生成 file の存在のみ・Editor Preview の成功のみを完了としない

Non-Goals
  = 新しい描画 / 音声エンジン、全 kind の専用 Renderer、Asset の変換・圧縮・atlas 化、CDN 配置
  = 内容 hash による UUID 推測・重複統合
```

### Renderer Library Integration

Build は、Application が利用する Core Renderer の Renderer Library 実装を Build Target の描画 framework ごとに Application Output へ自動統合し、生成 Application が Editor なしで Editor Preview と同じ Renderer Contract (§27 Renderer Library) の描画を行えるようにする (Issue #291 Owner判断)。Application 開発者に Core Renderer を再実装させない。

```text
解決順序
  Renderer Binding (Build に含まれるもの)
    -> renderer_registry entry -> 論理 executor
    -> Build Target -> environment / framework (PostgreSQL Web Application Output: browser / react)
    -> Renderer Library Registry Resolve (executor, environment, framework) (§27 Renderer Library Registry)
       Core executor        -> Projection (typescript) + Presentation (react) を統合
       Core 以外の executor -> Application Renderer (Application 領域の rendererComponents が供給)
```

```text
統合 (PostgreSQL Web Application Output、frontend のみ)
  = 利用される Core executor の projection/typescript 実装と support.ts を ui/lib/renderer-library/projection/ へ、
    presentation/react 実装と support.tsx を ui/lib/renderer-library/react/ へ出力する (Library Resource から copy)
  = 生成 ui/lib/renderers.tsx は Renderer 構成 (executor -> component) を次の規則で決定的に作る
      Core Renderer       = 統合した Library 実装
      Application Renderer = ui/application/renderers.(tsx|ts) の rendererComponents
      Application が Core と同じ executor を登録 -> 構成時に RendererRegistrationError (Renderer Canvas を描画せず Application へ通知)
      Definition の Renderer Binding が参照する executor に実装が無い -> RendererResolveError (当該 Binding を error 表示・通知)
  -X-> GenericRenderer (JSON 表示) への fallback を行わない (既存の GenericRenderer は削除する)
  = 出力 path は決定的。生成コード / Application コードの出力 path と衝突 -> Build Validation reject (上書きしない)
  = 利用されない Core executor の実装は出力しない。backend (C# API) には Renderer を出力しない (Renderer は frontend の consumer)
```

```text
Renderer State (値の供給)
  = Renderer の入力値は Frontend Runtime Host (§31 Generated Function Runtime) の Runtime State から Renderer Binding の address で読む
    (§24: Runtime State -> Function -> Next Runtime State -> Renderer。Editor Preview と同じ供給経路)
  = Initial State は Plan と Renderer Binding が参照する row を含む。frame 完了通知ごとに Next State で再描画する
  = 生成 UI は Renderer の値のために Table 読取 API を frame ごとに呼ばない (Load 時の Initial State 取得のみ)
  = asset input は resolveAsset(uuid) の解決済み descriptor を渡す (§31 Asset Resource Integration)。解決不能 -> Projection 異常
  = 生成 page (ui/app/page.tsx) は Renderer Canvas を client component として描画し、Application routes の nav は維持する
```

```text
Application Contract (生成 UI の公開 Contract)
  = RendererCanvas: Frontend Runtime Host の state を描画する component (Application 画面へ配置可能)
  = onRendererError(binding uuid, executor, reason): Projection 異常 / Resolve 失敗 / 登録衝突の通知
  = 描画要素は data-pae-renderer (executor) / data-pae-item (binding uuid) を持ち、error 要素は data-pae-renderer-error を持つ
    (GUI 自動検証・E2E が Presentation 意味論を DOM から比較するための識別子)
```

```text
Renderer Validate (§31 Build Validation)
  = Renderer Library Registry Validate (§27)
  = Core executor の Renderer Binding:
      Resolve (executor, browser, react) が成功する (missing implementation)
      renderer_registry の inputs (name / kind) が Renderer Contract と一致する (incompatible renderer contract)
      Sprite の asset input が bind する Asset の kind が image | sprite (incompatible asset kind)
  = Core 以外の executor: Build は Application コードを解釈しない。Build Log に「Application Renderer: <executor>」として列挙し、
    実装の有無は生成 UI の Renderer 構成で検証する (成功扱いの推測をしない)
  = 違反は stage Renderer の BuildValidationError とし、binding uuid / executor / 理由を message に含める
```

```text
検証 (完了条件)
  = Renderer Conformance Vectors (§27 Renderer Conformance) を editor runner / react runner が全件通過する
  = Build -> Deploy (Deploy Configuration.md 7.2 E2E step 14) した生成 Application を Editor 停止状態で実行し、
    同一 Renderer Binding・入力値・Asset に対し Editor Preview の Application Canvas と生成 Web の Renderer Canvas で
      Gauge の値反映 (充填率 / 数値表示)、Text 表示、Sprite の画像 (取得 byte の SHA-256 = Asset Manifest) / 位置 / scale / visible
    が Renderer Contract どおり一致すること、Runtime State 変化 (frame 実行・setInput) 後に再描画されることを evidence に記録する
  = Asset 欠落 / kind 不適合 / executor 不適合の Build reject、生成 UI での Resolve 失敗・登録衝突の拒否 (JSON 表示にならない)、
    Application Renderer の既存経路が動作すること、Editor 停止後も描画が成立することを確認する
  = 手書きの同名 Renderer・汎用 JSON 出力で代替しない。生成 file の存在のみ・Editor Preview の成功のみを完了としない
  = pixel 単位の一致は要求しない

Non-Goals
  = 新しい Renderer Catalog entry、Flutter Build Target、ゲームエンジン全体、音声 / font / shader の描画
  = Web の camera 操作 (Editor Debug Viewer の Camera は Editor 開発支援 UI であり出力対象ではない)
```

### Application Dependency Declaration

Applicationコードが使用する外部package (C# API: NuGet / Next.js UI: npm) を、ApplicationがWorking Directoryで宣言し、Buildが検証して生成project fileへ統合する。

```text
Authority
  = 依存宣言の内容 (どのpackageをどのversionで使うか) は Application が Authority を持つ
  = 正本は Working Directory の config/application.dependencies.json
  = Build は宣言を読んで検証・統合するだけで、宣言fileを変更しない
  = Registry / project.sqlite / Build Configuration には依存を保存しない
  = Core は特定のApplication・packageを前提にしない (生成コード自身が使う依存を除き、package名をCoreに持たない)
```

```text
入力
  = config/application.dependencies.json (このpathのみ。他のpathの同名fileは宣言として扱わない)
  = Build Configuration の include.config に含まれる場合のみ統合する
    (含まれない場合は統合しない。Validationに「宣言は未選択」と表示する)
  = include.config に含まれる宣言fileは、既存規則どおり config として Application Output へも copy する

schema
  {
    "nuget": { "<package id>": "<version>" },
    "npm": {
      "dependencies":    { "<package name>": "<version>" },
      "devDependencies": { "<package name>": "<version>" }
    }
  }
  = top-level key は nuget / npm のみ。npm の key は dependencies / devDependencies のみ。各keyは省略可
  = 未知のkey、object以外の値、空の名前、JSON内の重複keyは reject

version
  = exact version のみ
    nuget: MAJOR.MINOR.PATCH[.REVISION][-prerelease]
    npm  : MAJOR.MINOR.PATCH[-prerelease][+build]
  = 範囲 (^ ~ * x > < = || 空白)、NuGet の区間表記 ([ ] ( ))、tag (latest 等)、URL / git / file / workspace 参照は reject

名前
  = nuget: NuGet package id の構文 (英数字・_ と、間の . -。100文字以内)。比較は大文字小文字を区別しない
      宣言の nuget に大文字小文字だけが異なる同じ id が複数ある -> reject (JSONの重複keyに当たらなくても重複として扱う)
  = npm  : npm package name の構文 (小文字、@scope/name 形式可、214文字以内、先頭 . _ 不可)
  = 存在確認 (registry への問い合わせ) は Build で行わない
```

```text
出力 (PostgreSQL Web Application Output)
  nuget                -> 生成 C# API project file の PackageReference
  npm.dependencies     -> 生成 Next.js UI の package.json dependencies
  npm.devDependencies  -> 生成 Next.js UI の package.json devDependencies
  = 生成コード自身の依存の後に追加する
      順序: nuget は id の大文字小文字を区別しない序数順 (id は宣言の表記のまま出力)、npm は名前の序数順
  = 生成依存と宣言の統合結果を Build Validation の結果に一覧表示する (Editor UI.md §13)

exact version の投影 (宣言の version は範囲表記を含まない plain な version のまま書く)
  nuget: 宣言 "1.2.3" -> <PackageReference Include="<id>" Version="[1.2.3]" />
    = NuGet の Version="1.2.3" は最小version (>= 1.2.3) を意味し exact にならないため、
      宣言した依存は必ず区間表記 [version] (= version 1点) へ投影する
      (https://learn.microsoft.com/nuget/concepts/package-versioning#version-ranges)
    = version 文字列は宣言の表記のまま [ ] で囲む (正規化・補完をしない)
  npm: 宣言 "1.2.3" -> package.json に "1.2.3" をそのまま書く (npm では plain な version が exact)
  = 宣言から投影した依存だけに適用する。生成依存の version 表記は Build target の生成依存方針のまま変更しない
```

```text
生成依存との関係
  = 生成コードが使う依存 (Build target が定義する生成依存集合) の version 方針は Build target が持ち、宣言の exact 規則の対象外
  = 生成依存は宣言で追加・削除・変更・固定できない
  = 宣言が生成依存と同じ名前 (nuget は大文字小文字を区別しない、npm は section を問わない) -> reject
      version・section が生成依存と同じでも reject する
      (no-op として受け入れると、宣言が exact を要求しているのに生成依存の version 表記で出力され、exact の要求が黙って弱まるため)
      reject 理由に「生成依存。宣言から除く」ことを表示する
  = npm の dependencies と devDependencies に同じ名前 -> reject
```

```text
決定性と再現性 (区別する)
  生成fileの決定性 (Build の保証)
    = 同じ Authoring Data + Build Configuration + 宣言 から、生成 project file / package.json は byte 単位で同じ
    = 再Build / 再Export で宣言は失われない (正本は Working Directory)
    = Build は network に接続しない
  依存解決結果の再現性 (Build の保証外)
    = 間接依存を含む解決 (restore / install) は Build 後の実行環境 (Deploy の image build、開発環境の install) で行われる
    = 直接依存は exact version で固定されるが、間接依存の解決結果を Build は固定・検証しない
    = lock file (package-lock.json 等) は Application コードであり、Application Code Integration の既存配置規則に従う
      Build は lock file を生成・更新・照合しない
```

```text
異常時
  = JSON不正 / schema違反 / version規則違反 / 名前の構文違反 / 生成依存と同じ名前 / 重複 (nuget の大文字小文字違い、npm の section 間)
    -> Build Configuration Validate で reject (file path と key、理由を表示)
    -> Build / Export を実行しない (部分的な出力をしない)
  = 宣言した package が registry に存在しない / version が解決できない
    -> Build では検出しない。restore / install (Deploy E2E 等) のerrorとして現れる
```

```text
非対象
  = private feed / registry の設定、認証情報、native 依存
  = Dockerfile 等 Deploy Scaffold の編集による依存追加 (宣言の代替としない)
  = 生成依存の version 変更
```

```text
Code OSS extension point
  = 宣言fileの読込は IFileService。Validation結果の表示は Build / Export Configuration Surface (Editor UI.md §13)
  = Workbench Core を改変しない
```

### Library Version Integration

Build が統合する Core Library (Primitive / Runtime / Renderer) の version 検証と記録は Library Release.md §7.1 に従う (Issue #307)。 Host / Storage Library (Issue #308) も同じ規則で統合集合に含める (Host Storage Library.md §9)。

```text
= Editor Build は同梱版 (Library Release Registry の現在 version) のみを使い、network に接続しない
= config/library.lock.json が include.config に含まれる場合は Lock を検証し、同梱版と異なる版 -> stage LibraryVersion の BuildValidationError
= Application Output の出力 root に統合した Library / Contract の版と sha256 を library.lock.json として出力する
= 既存の Primitive Library Integration / Generated Function Runtime / Renderer Library Integration の出力 path・内容は変更しない
```

### PostgreSQL Web Application Output

PostgreSQLをRuntime Storageとして使用するApplicationでは、
`project.sqlite` 内のRegistry / Raw Data / Bindingを直接Runtime Storageとして使用しない。

Build時にRegistryからPostgreSQL Physical Schemaを生成する。

```text
【Editor / Authoring】

<Project>/
├─ project.sqlite
│  ├─ Registry
│  ├─ Raw Data
│  ├─ Relation
│  ├─ Function Binding
│  ├─ Function Dependency
│  └─ Renderer Binding
├─ functions/
├─ assets/
├─ scripts/
└─ config/
        |
        v

【Build】

App Editor Build / Registry Service
        |
        +----------------------------------+
        |                                  |
        v                                  v
PostgreSQL Projection              Application Projection
        |                                  |
        +---------------+                  +----------------+
        |               |                  |                |
        v               v                  v                v
DDL Generate       DML Generate        C# API          Next.js UI
        |               |                  |                |
        v               v                  +--------+-------+
001_init_          002_seed_                       |
postgresql.sql     data.sql                        v
                                             Application
                                                Output
```

### PostgreSQL DDL

```text
Registry
   |
   v
Registry Resolve
   |
   v
Logical Namespace Resolve
   |
   v
Table / Column Resolve
   |
   v
Kind Dispatch
   |
   v
PostgreSQL DDL Generate
   |
   v
001_init_postgresql.sql
```

DDL Output：

```text
CREATE TABLE
ALTER / Constraint
Index
Required Runtime Schema
```

```text
Required Runtime Schema
  = Core 所有の固定 Table (Registry の Projection ではない)
  = Save Data Storage (registry.current / logs.savedata、§31 Persistence Host) と primitive_app.schema_history (§31 PostgreSQL Schema Migration)
```

```text
Kind -> PostgreSQL
  uuid      -> UUID
  text      -> TEXT
  int       -> BIGINT
  double    -> DOUBLE PRECISION
  bool      -> BOOLEAN
  enum      -> TEXT
  json      -> JSONB
  date      -> DATE
  timestamp -> TIMESTAMPTZ (UTC基準、§8 Date / Timestamp)
  array     -> <element_kind の型>[] (enum要素は TEXT[])
  unique: true -> UNIQUE制約
```

Physical SchemaはRegistryのProjectionでありAuthorityではない。

```text
Registry
  = Authority

PostgreSQL Physical Schema
  = Build Projection
```

PostgreSQL Physical SchemaからRegistryを逆生成しない。

### PostgreSQL Seed Data

Application初期Dataとして必要なRaw DataはDMLへProjectionする。

```text
Raw Data
   |
   v
Build Target Filter
   |
   v
Value / Relation Resolve
   |
   v
PostgreSQL DML Generate
   |
   v
002_seed_data.sql
```

対象例：

```text
Enum
Master Data
Initial Configuration
Initial Application Data
```

Build ConfigurationでSeedへ選択されないRaw Data（Editor / Preview用途のDataを含む）はApplication Seedへ含めない（`§31 Build Configuration`）。

### PostgreSQL Schema Migration

稼働中ApplicationのPostgreSQL Runtime Storageを、既存の業務データを保全したままRegistryの変更に追従させる (Issue #289 Owner承認)。`001_init_postgresql.sql` / `002_seed_data.sql` は空のDB Volumeの初回構築専用であり (Deploy Configuration.md §5)、既存Volumeの更新には本節のMigrationを使う。

```text
初回構築 (Initial Deploy)
  = 空のVolume -> 001_init_postgresql.sql (最新Schema Release の全Schema + Schema History baseline) -> 002_seed_data.sql
更新 (Update Deploy)
  = 既存Volume -> 利用者が明示実行する Migration Runner -> 未適用 Schema Release の Migration を順に適用
  -X-> 既存Volumeの削除・初期化で更新を代替しない
  -X-> Seed の再投入 (Seed は初回構築でのみ適用する)
  -X-> 物理DBからRegistryを逆生成する
```

#### Schema Release

旧 (適用済み) Registry定義はproject.sqliteにSchema Releaseとして保存する。差分は常にSchema Release (Registry由来のSnapshot) 同士で解決し、物理DBを読んでRegistryやSnapshotを作らない。

```text
schema_release (Editor Built-in DDL、§5。新しい DDL Resource として追加し、適用済み Resource は変更しない)
  seq              int PRIMARY KEY   (1 から連番。1 = baseline)
  uuid             text UNIQUE       (Release の Machine Identity)
  created_at       text              (UTC ISO 8601)
  snapshot         json              (Schema Snapshot)
  snapshot_sha256  text
  plan             json              (Migration Plan と Decision。seq 1 は空)
  migration_sql    text              (seq 1 は空。凍結した Migration SQL)
  migration_sha256 text
```

```text
Schema Snapshot
  = PostgreSQL DDL (本節上記) と同じ Registry Projection を UUID Identity 付きで正規化した JSON (key 順・配列順固定、sha256 は UTF-8 bytes)
  tables  = [{ uuid, schema, name, columns: [{ uuid, name, kind, element_kind, type, not_null, unique, searchable, enum_uuid }] }]
  enums   = [{ uuid, values }]   (kind enum 列が参照する enum_registry の値集合)
  runtime = Required Runtime Schema (Core 固定 Identity の Core 所有 Table。Save Data Storage = core.savedata.event / core.savedata.current、§31 Persistence Host)
  -X-> Raw Data / Seed / Application コードが作る DB Object を含めない
```

```text
Release の記録 (Schema Release Record)
  = Registry Service の Transaction で schema_release へ INSERT する (append-only。記録済み Release を UPDATE / DELETE しない)
  = Migration SQL は記録時に生成して凍結する (後の生成器変更で適用済み Release の SQL / checksum を変えない)
  = 記録の契機:
      Release なし                          -> Build コマンドが baseline (seq 1、全 Schema) を記録してから Build する
      差分が Safe 操作のみ                    -> Build コマンドが次の seq を記録してから Build する (Build Log に Plan を出力)
      差分に Conditional / Destructive を含む  -> 自動記録しない。Build / Export Configuration Surface (Editor UI.md §13) で
                                              Migration Plan を表示し、利用者が各操作の Decision を明示して記録する
      差分に Rejected を含む                  -> 記録しない (Registry を変更して Rejected を解消するまで Build 不可)
  = Build Projection 自体は Authoring Authority を変更しない (記録は Build コマンドが Build の前に行う Registry Service 操作)
```

#### Schema Diff / Migration Plan

最新Releaseと現在のRegistryのSchema Snapshotを**UUID Identity** (§7 Rename) で照合する。

```text
同じ uuid・name / schema が異なる     -> Rename (ALTER TABLE RENAME / RENAME COLUMN / SET SCHEMA)
uuid が新しい                        -> Add
uuid が無くなった                     -> Remove
-X-> name の一致・類似から Rename を推測しない (別 uuid の同名 = Remove + Add。Plan に「同名の Remove / Add」の警告を出す)
Rename の循環 (A<->B) は一時名を経由して順序を解決する
列順の変更は物理 DDL を生成しない
```

| 分類 | 操作 | Migration |
|---|---|---|
| Safe | Table Add / Column Add (not_null: false) / Rename / Namespace 変更 / not_null true→false / unique true→false / searchable 変更 / enum 値の追加 / enum→text | 自動記録可。DDL のみ |
| Conditional | Column Add (not_null: true) / not_null false→true / unique false→true / text→enum / enum 値の削除 / int→double | 利用者の Decision `accept` で記録。適用時に既存データを検証し、違反があれば Migration 全体を ROLLBACK (違反 Table / Column と件数を報告。値は出力しない) |
| Destructive | Table Remove / Column Remove | 利用者の Decision `drop` (対象名を明示確認) で記録。既定は記録拒否 |
| Rejected | 上記以外の kind / element_kind 変更、row identity 列の変更 | 記録しない。新しい列を追加し Application 側でデータを移行してから旧列を Remove する |

```text
Conditional の検証
  not_null true / unique true -> PostgreSQL の SET NOT NULL / ADD CONSTRAINT 自身の検証に従う
  enum (text->enum / 値の削除) -> 値集合外の値が 0 件であることを検証 (array は要素単位)
  int->double                 -> |値| <= 2^53 を検証してから型変更
Seed
  = Migration は Seed を投入しない。新しい Table の Seed 選択は Plan に「更新では適用されない」と警告する
```

#### Migration Runner

生成C# API (§31 Web Application Program) に Migration Runner を含める。Scaffold (Dockerfile / Compose) は変更せず、既存の `ENTRYPOINT ["dotnet", <API>]` の引数として実行する。

```text
Application Output
  001_init_postgresql.sql      = 最新 Release の全 Schema + primitive_app.schema_history 作成 + 最新 Release の baseline 行 INSERT
  api/Migrations/manifest.json = 全 Release の { seq, uuid, snapshot_sha256, migration_file, migration_sha256 } (seq 順、決定的)
  api/Migrations/<seq>.sql     = seq >= 2 の凍結 Migration SQL (publish 出力へ同梱)

primitive_app.schema_history (Required Runtime Schema。Logical Namespace と衝突しない Core 固定 schema)
  seq int PRIMARY KEY, uuid uuid, snapshot_sha256 text, migration_sha256 text, mode text (init | migrate | adopt), applied_at timestamptz

実行
  docker compose -f <採用したYAML> run --rm api migrate --plan    = 未適用 Release と操作を表示。DB を変更しない
  docker compose -f <採用したYAML> run --rm api migrate --apply   = 適用
  docker compose -f <採用したYAML> run --rm api migrate --adopt <seq>
     = schema_history の無い既存 DB (本機能導入前の Deploy) を指定 Release として登録する。
       DB catalog が Release Snapshot の Table / Column / 型 / 制約を満たすことを確認できた場合のみ (照合であり逆生成ではない)
```

```text
--apply の手順
  1. pg_advisory_xact_lock で同時実行を排他
  2. schema_history の最新行と manifest を照合
       同じ seq の uuid / snapshot_sha256 / migration_sha256 が異なる -> reject (Release 系列の分岐・改変)
       DB が manifest より新しい                                  -> reject (旧 Application での実行)
       未適用なし                                                 -> 何もせず成功 (再実行は no-op)
  3. 整合性確認 (適用前): DB catalog が適用済み Release の Snapshot を満たす。不足・型不一致 -> reject (変更しない)
  4. 未適用 Release を seq 順に1つの Transaction で適用し、各 Release の schema_history 行を INSERT
  5. 整合性確認 (適用後): DB catalog が最新 Release の Snapshot を満たす
  6. COMMIT。手順 3–5 のいずれかの失敗・Conditional 違反は ROLLBACK し、DB は実行前の Release のまま (非0終了)
  -X-> Snapshot に無い DB Object (Application コード / 運用者が作った Table・Column・Index) を変更・削除しない
```

```text
Application の適用前検査
  = --plan / --apply は、未適用 Release がある場合に Application Migration Check (本節) を手順 3 の後、手順 4 の前に実行する
権限
  = migrate は ConnectionStrings__Migration (未設定なら ConnectionStrings__Application) で接続し、
    Registry Projection の schema / table の所有 role を要求する
  = 稼働中の API は DDL を実行しない (schema_history の読取のみ)
適用タイミング
  = 利用者が明示実行する。API 起動・Editor・Setup Script は Migration を自動実行しない
バックアップ / 復旧
  = 適用前のバックアップ (例: pg_dump) は Application の DB 管理責務。Runner はバックアップを取得・削除しない
  = 失敗時は Transaction ROLLBACK で実行前の状態を保つ。成功した Migration の取り消し (Down Migration) は生成しない
    -> 運用者のバックアップから復旧する
```

#### Application Migration Check

Applicationが自身の管理情報 (稼働後の定義変更、DB Object等) とMigrationの競合を、DBを変更する前に検出するための汎用Extension Point (Issue #390 Owner判断 F-03)。Migrationのcommit後にApplicationが競合を検出しても、Destructive操作で失われたデータは戻らず、新旧どちらのAPIもSchema Version Check等で起動できないため、検査は適用前に行う。

```text
Contract (生成コード。Application Module、§31 Application Code Integration)
  Application Module に、省略可能な検査を1つ追加する (実装しない Module は「競合なし」。既存 Module の変更を要求しない)
  入力 = DB 接続と Transaction、Configuration (Migration Runner と同じもの)、適用済み seq、適用後の seq
  結果 = reject 理由の一覧 (空 = 競合なし)

実行
  = migrate --plan / --apply で未適用 Release がある場合だけ、整合性確認 (適用前) に成功した後、Migration SQL の前に実行する
      未適用なし / --adopt / API 起動時 -> 実行しない
  = --apply では、Migration と同じ Transaction・同じ排他の中で実行する
  = 発見した全 Application Module を FullName 順に実行し、理由をまとめて報告する
  = Application の service 登録・endpoint・Host は起動しない

読み取り専用
  = 検査中の DB 書込みは失敗させ、検査による変更を残さない。検査後の Migration の書込みは妨げない

reject
  = 理由が1件以上、または検査の例外 -> --plan は理由を表示して非0終了、--apply は ROLLBACK して非0終了 (DB は実行前の Release のまま)
  = Core は理由を解釈せず、Module 名とともにそのまま表示する。理由に値・秘密情報を含めないのは Application の責務
    例外は種類と、PostgreSQL の MessageText (Detail は行の値を含み得るため出力しない) だけを表示する
  -X-> 検査を省略する option を設けない
  -X-> Core が Application の管理情報・業務上の競合を判定する
```

#### Schema Version Check

```text
生成 API の起動時
  = API に埋め込んだ最新 Release (seq / uuid / snapshot_sha256) と schema_history の最新行を比較する
  一致                          -> 起動
  schema_history なし / DB が古い -> 起動を拒否 (非0終了、「migrate --plan / --apply」を案内)
  DB が新しい / 系列不一致        -> 起動を拒否 (旧 Application と新 Schema の不整合)
  = DB 未準備 (初回構築中) は有限時間 retry してから判定する
```

#### Boundary

```text
Registry                 = Authority (Schema Release は Registry の Projection を凍結した履歴)
PostgreSQL Physical Schema = Build Projection (逆生成しない)
Application 固有 DB Object = Application の責務 (Core の Migration は作成・変更・削除しない)
                           Table Remove はその Table に Application が追加した Column も失わせるため、
                           Application は Application Migration Check で検出して reject する
Deploy Scaffold          = 非上書き (§5)。Migration のために Compose / Dockerfile を再生成しない
Non-Goals                = Down Migration、Seed の差分適用、オンライン (無停止) Migration、Rejected 変更の自動データ変換、
                           Application 固有 Object の Migration 管理
```

### Web Application Program

```text
Registry
+
Relation
+
Function Binding
+
Renderer Binding
+
Code Primitive
        |
        v
Application Projection
        |
        +------------------+
        |                  |
        v                  v
ASP.NET Core API       Next.js UI
        |                  |
        +--------+---------+
                 |
                 v
          Application Output
```

C# APIはPostgreSQLへ接続するRuntimeとして動作する。

```text
HTTP Request
      |
      v
Application Runtime
      |
      +----------------------+
      |                      |
      v                      v
Query / CRUD           Function Runtime
      |                      |
      +-----------+----------+
                  |
                  v
             PostgreSQL
                  |
                  v
               Result
                  |
                  v
              Renderer
                  |
                  v
              Next.js UI
```

#### Request Validation

生成APIのInsert / Update入力は、Application Definition(Registryのprojection)に基づいてRuntimeで検証する。不正なClient入力は未処理例外(HTTP 500)ではなく、HTTP 400 `application/problem+json`(ProblemDetails)で返す。

```text
HTTP Request (POST / PUT body)
      |
      v
Request Validation   <- Application Definition (column kind / not_null)
      |
      +-- invalid -> 400 ProblemDetails (errors: column name -> message), no SQL executed
      |
      v
Query / CRUD (parameters only)
```

```text
validation:
  body:
    - JSON objectであること(object以外は400)
  column:
    - Definitionに存在する列のみ対象とする(未知のキーは無視する現行挙動を維持)
    - kindに対応するJSON型・形式であること(uuid / int / double / bool / date / timestamp / text / json / enum / array)
    - enum列: enum_registryのvalues[].valueに含まれる値であること(Definitionが列のEnum値を持つ。§11 Usage)
    - date列: YYYY-MM-DD のみ(時刻・オフセットを含む値は400)
    - timestamp列: オフセット付きISO 8601(Z または ±hh:mm)。オフセットなしは400。保存はUTCへ正規化する(§8 Date / Timestamp)
    - array列: JSON arrayであり、各要素がelement_kindの検証を満たすこと(要素のnullは400)
    - json列: 任意のJSON値(object / array / scalar)をそのまま構造化値として扱う
    - not_null列: Insertでは値が必須(欠落・nullは400)、Updateでは欠落は許容するがnullは400
    - RowIdentity(uuid)が指定される場合はuuid形式であること
  response:
    - status: 400
    - body: ProblemDetails + errors(列名 -> メッセージ)。全違反を1応答で返す
  unique:
    - unique列 (§8 Unique) の一意制約違反は 409 ProblemDetails (errors: 列名 -> メッセージ) で返す
  non_goals:
    - foreign key等、Registryが定義しないDB制約違反の4xx変換はこのValidationの対象外
    - Application固有のsemantic検証(状態遷移規則等)はApplication Responsibility(§39 Boundary)であり、App Editorは専用Validatorを追加しない
```

Response Value: 生成APIの応答はRegistryのSemantic Type (§8) に従ったJSON値で返す。

```text
json      -> JSON値 (object / array / scalar)。JSON文字列へ二重serializationしない
array     -> JSON array (要素は element_kind の表現)
timestamp -> UTCのISO 8601 文字列 (Z)
date      -> YYYY-MM-DD 文字列
```

検証規則はDefinitionのみから導出し、Registry・Authoring Dataを変更しない。生成コードはEditor内部実装・Node transportに依存しない。

### Deploy

```text
Application Output
├─ 001_init_postgresql.sql
├─ 002_seed_data.sql
├─ C# API
├─ Next.js UI
├─ Functions
├─ Assets
└─ Config
        |
        v
Deploy
        |
        +------------------------------+
        |                              |
        v                              v
PostgreSQL                       Application Host
        ^                              |
        |                              |
DDL / DML Apply                  C# API + Next.js
        |                              |
        +--------------+---------------+
                       |
                       v
                  Application
```

```text
project.sqlite
  = Authoring Storage

PostgreSQL
  = Deployed Application Runtime Storage
```

```text
project.sqlite
  -X-> Production Database Copy

Registry
  -> PostgreSQL Schema Projection

Required Raw Data
  -> PostgreSQL Seed Projection
```

展開環境の選択（Deploy Template / Selection）、Docker Scaffold、Deploy Validation、Deploy E2Eの詳細は`Deploy Configuration.md`をSSOTとする。

`DDL / DML Apply`は空のVolumeの初回構築に限る。稼働中ApplicationのSchema更新は§31 PostgreSQL Schema Migrationの明示実行で行い、既存Volumeの削除・Seedの再投入で代替しない。

BuildはAuthoring Authorityを変更しない。

```text
Authoring Authority
  = Working Directory
  + project.sqlite

Build Output
  = Derived Artifact
```


---

## 32. Persistence Boundary

### Authoring Persistent

```text
Working Directory
├─ project.sqlite
├─ functions/
├─ assets/
├─ scripts/
└─ config/
```

### Runtime Transient

```text
Runtime State
Function Instance
Function Output
Input
Timer
Progress
Event State
Frame State
```

### Rule

```text
Authoring Save
  = Working Directory + SQLite

Runtime State
  = Memory

Runtime State Persistence
  = explicit only

Every Frame Persistence
  = prohibited
```

### Runtime Save Data

`Runtime State Persistence = explicit only`に対応する汎用Persistent Modelを以下とする。これはApplication固有のSave Systemや新しいSnapshot Architectureではなく、既存Architecture上でApplication-definedなSave DataのcurrentとSave Eventを保持するCore Primitiveである。

`registry.current`の`registry`は抽象的な概念名ではなく、既存Registry系と同じ物理Schema名である。`registry.current`はそのRegistry schema配下のSave Data current tableとする。

```yaml
registry.current:
  uuid: uuid
  saveId: logs.savedata.uuid
  key: text
  data: json

  unique:
    - key

logs.savedata:
  uuid: uuid
  timestamptz: timestamptz
```

```text
registry.current
  = Save Dataのcurrent
  = current state store

registry.current basic mutation
  = UPSERT

registry.current mutation history
  -> logs系へ保存

logs.savedata
  = Save Event
```

`registry.current`はSave実行ごとのimmutable Snapshot rowsを蓄積するHistory Storeではない。currentのmutation historyはcurrentとは分離してlogs系へ保存する。履歴保存の責務は維持するが、このPRでは`logs.diff`、`logs.current`、`logs.history`等の具体table名やcolumn構造をCanonical Definitionとして固定しない。`logs.savedata`もSave PayloadのHistory Storeではなく、Save Eventだけを表す。

```text
registry.current
  != SaveごとのSnapshot History Store

registry.current mutation history
  -> logs系

logs.savedata
  = Save Event
  != Save Payload History Store
```

### Save Identity

```text
logs.savedata.uuid
  = Save Identity

registry.current.saveId
  -> logs.savedata.uuid
  = このcurrentが最後に更新されたSave Event Identity
  != current identity

registry.current.uuid
  = current recordのMachine Identity
  != Save Identity
  != UPSERT conflict target identity単体

registry.current.key
  = Application-defined current identity
  = stable UPSERT target

Current Identity
  = key

UNIQUE
  = key

UPSERT conflict target
  = key

(saveId, key)
  != UPSERT conflict target
```

`logs.savedata.saveId`のような第二のSave Identityは追加しない。`registry.current.saveId`とSave Eventのrelationは、1 Save Eventごとのimmutable Snapshot rowsを永久保存する規則を意味しない。

`uuid`はrow自体のMachine Identityであり、`key`は同一Save Data currentをUPSERT時に安定して識別するApplication-defined identityである。Save Eventが変わっても、同じ`key`のcurrentは同じrowとしてUPSERTし、`saveId`を最後に更新したSave Event Identityへ更新する。

```text
Before
  uuid   = X
  key    = player.hp
  saveId = Save-A
  data   = 100

After next Save
  uuid   = X
  key    = player.hp
  saveId = Save-B
  data   = 80
```

`key`の意味、命名、scopeはApplication Responsibilityであり、Coreで固定しない。Applicationは例えば`player.hp`、`player.position`、`slot1.player.hp`、`slot2.player.hp`、`aggregate.monthly_sales`等を使用できる。Save Slot等のscopeを分離する場合もApplicationが`key`へ含める。これらは用途例でありCanonical SchemaやCore-defined key taxonomyではない。

### Application Responsibility

```text
What to Save
  = Application Responsibility

What to Load
  = Application Responsibility

When to Save
  = Application Responsibility

When to Load
  = Application Responsibility

Save Scope
  = Application Responsibility

Save Payload Semantics
  = Application Responsibility

Snapshot target / granularity / timing / semantics
  = Application Responsibility
```

App Editor Coreは何を保存またはLoadすべきかを規定せず、`registry.current`という汎用Save Data current Primitiveを提供する。ApplicationがRuntime State、値、集計値、Derived Value、Snapshot、またはその他のApplication-defined payloadを明示的なSave対象とすることをCoreから禁止しない。ただし`registry.current`自体をSnapshot History Storeとして再定義せず、CoreをSnapshot Policy Authorityにしない。

```text
Editor
  = Save / Load Binding Authoring Surface
  != What-to-Save Authority
  != Save Scope Authority
  != Save Policy Authority
  != Snapshot Policy Authority
```

EditorはApplicationが定義するSave / Load OperationをAuthoringできるが、Application-specific lifecycleをCore仕様として強制しない。

### Save Payload

`registry.current.data`はApplication-defined JSON Payloadであり、CoreはApplication固有のSave SchemaやAddress Schemaを固定しない。必要であれば既存Registry等のUUID Machine IdentityをJSONから参照できる。

```json
{
  "tableId": "...",
  "columnId": "...",
  "value": 42
}
```

上記は固定Save Schemaではない。単純なpayloadなら次の形でもよい。

```json
{
  "value": 42
}
```

```text
registry.current.data
  = Application-defined JSON Payload

tableId / columnId / rowId / bindingId / tableName / functionId
  = registry.currentの必須物理columnではない
  = 必要なApplicationがdata json内で利用できる任意情報
```

Save Data Store自身に既存Registry Addressing Systemを再実装しない。

### Static / Initial Data Boundary

```text
Static / Initial Application Data
  = existing Application Data Authority

Automatic Static Data Duplication
  = prohibited

Explicit Save Target
  = Application Responsibility
```

App Editor Coreは既存のitems / raw / static rowを`registry.current`へ自動複製しない。ただしこれはStatic Dataの保存禁止やSave対象のRuntime State限定を意味しない。Applicationが選択した値をApplication-definedなSave Dataとして明示的に保存できる。

### Save / Load Operation

Persistenceは既存仕様どおりexplicit onlyとする。Save / Loadの対象、timing、payload semantics、および具体的なOperation sequenceはApplication / Runtime implementationが決定する。

```text
Application-defined value / state / payload
              ↓
         explicit Save
              ↓
registry.current UPSERT + Save Event
              ↓
         explicit Load
              ↓
Application-defined load target
```

Automatic Persistence PolicyおよびEvery Frame Persistenceは導入しない。

Save / LoadのFunction Definition Contractは§17 Persistence Primitive、Runtime LoopとRuntime Hostの分担は§22 Persistence Requestに従う。

```text
explicit Save / Load
  = Save / Load primitive の Function Binding 実行
  -> Runtime Loop: Persistence Request
  -> Runtime Host: Storage Operation (registry.current / logs.savedata)
```

生成 Application では、Save Data Storage は Runtime Storage Target (PostgreSQL) 上の Core 所有 Table とし、Persistence Host と Persistence Scope (key への scope 付与) は §31 Persistence Host に従う。Editor の project.sqlite の Save Data を生成 Application へ複製しない。

### Transaction / Integrity

Saveに必要なStorage Operationは、Storage側のtransactional integrityを利用できる。途中失敗時にtransaction rollback可能な構造を妨げない。

```text
Storage Operations
  -> transaction available

Failure
  -> ROLLBACK available
```

これはCanonical Save AlgorithmやSave Snapshot transaction protocolを定義するものではない。`registry.current`の基本mutationはUPSERTであり、`logs.savedata`と`registry.current`の具体的なOperation sequenceはApplication / Runtime implementationに従う。Application-level checksum modelは要求しない。

---

## 33. Runtime Authority

```text
Application Definition Authority
  = Registry
  + Raw Data
  + Binding

Physical Schema Authority
  = Registry

Function Semantics Authority
  = Function Definition
  + Code Primitive

Relation Authority
  = relation_registry

Address Identity Authority
  = UUID

Human Display Authority
  = name / label

Execution Authority
  = Runtime Execution Plan
  + Runtime Memory

Target Merge Authority
  = Function Binding Merge Policy

Projection Authority
  = Renderer Binding

Project Storage Authority
  = Working Directory
  + project.sqlite

Output Authority
  = Build
```

---

## 34. Boundary Rules

```text
Registry
  -> Physical Schema

Physical Schema
  -X-> Registry reverse generation
```

```text
Registry Mutation
  -> App Editor Registry Service
  -> SQLite DDL

Registry Mutation
  -X-> SQLite Trigger DDL
```

```text
Relation
  -> Logical JOIN

Relation
  -X-> Physical FK
```

```text
enum
  -> text + metadata

enum
  -X-> Physical FK
```

```text
UUID
  -> Machine Resolve

UUID
  -X-> Primary Human Display
```

```text
Function
  -> Value

Binding
  -> Source / Target / Merge

Execution Plan
  -> Order

Renderer
  -> Projection
```

```text
Runtime
  -> Memory

Runtime Loop
  -X-> SQLite per-frame query
```

---

## 35. Non-Goals

```text
Editor公開
Editor SaaS化

Applicationごとの専用Engine実装
Game LogicのEditorハードコード
FunctionのGimmick専用化

Physical SchemaからRegistry逆生成
Physical FKによるRelation Authority化

UUIDのEditor主表示

Function execution orderのC#ハードコード

Runtime LoopからSQLite逐次参照
Function Outputの逐次永続化
Runtime Stateの毎Frame永続化
```

---

## 36. Future

```text
Multiplayer
├─ Function Server
├─ Server Authority
├─ Network State Sync
├─ Tick Synchronization
├─ Prediction
├─ Reconciliation
└─ Rollback
```

```text
Multiplayer
  = Current Core Scope外
```

---

## 37. Core Flow

```text
Working Directory
      |
      v
Editor
      |
      +--------------------+
      |                    |
      v                    v
Registry              Files / Assets
      |
      v
App Editor Registry Service
      |
      v
SQLite Physical Schema
      |
      v
Raw Data
      |
      +-------------------------+
      |                         |
      v                         v
Function Binding        Renderer Binding
      |
      v
Dependency Graph
      |
      v
Build
      |
      v
Runtime Load
      |
      +--------------------+
      |                    |
      v                    v
UUID Resolve         Asset Resolve
      |
      v
Execution Plan
      |
      v
In-Memory State
      |
      v
Function Runtime
      |
      v
Target Merge
      |
      v
Next State
      |
      v
Renderer
      |
      v
Application
```

---

## 38. Core Definition

```text
Project
  = Working Directory

Storage
  = SQLite + Filesystem

Schema
  = Registry

Schema Expansion
  = App Editor Registry Service

Concrete Data
  = Physical Table Row

Relation
  = Logical Registry

Identity
  = UUID

Display
  = Human-readable name / label

Behavior
  = Function Primitive + Binding

Execution
  = Dependency Graph -> Execution Plan -> Memory

Composition
  = overwrite | overlay

Projection
  = Renderer

Output
  = Build

Multiplayer
  = Future
```

## 39. UI

### Workbench Base

Editor UIはVS Code系Workbenchをforkして構成する。

```text
UI Base
  = VS Code / Code - OSS Fork

App Editor
  = Built-in Editor Extension / Custom View

Editor UI
  != 独自Desktop Workbench再実装
```

### Structure

```text
Main Window
├─ Activity Bar
├─ Side Bar
├─ Editor Tabs
├─ Inspector
├─ Bottom Panel
└─ Status Bar
```

```text
Activity Bar
├─ Explorer
├─ Registry
├─ Data
├─ Assets
├─ Functions
├─ Renderer
├─ Debug
└─ Build
```

### Editor Tabs

```text
Editor Tabs
├─ Code Editor
├─ Registry Editor
├─ Data Editor
├─ Function Graph
├─ Renderer Editor
├─ Asset Editor
└─ Debug Viewer
```

```text
Code Editor
  = Working DirectoryのProgram / Script編集

Debug Viewer
  = Runtime / Canvas / Preview表示
```

例：

```text
[ Player.cs ]
[ Enemy Data ]
[ Function Graph ]
[ Map ]
[ Debug Viewer ]
```

Code EditorとDebug Viewerは別Tabとして扱う。

各Tabの責務:

#### Registry Editor Tab

```text
Registry Editor = Registry定義の構造編集 (Tableの列 / Enumの値 / Relationのjoinの追加・削除・並べ替え)
```

#### Data Editor Tab

```text
Data Editor     = Data Grid (Raw Data行の追加・削除。セル値は表示専用)
```

#### Function Graph Tab

```text
Function Graph  = Function Dependencyの作成・削除と可視化
```

#### Renderer Editor Tab

```text
Renderer Editor = renderer_registryのinputs構造の表示・編集
```

#### Asset Editor Tab

```text
Asset Editor    = Assetのkind / source表示とPreview (Assetの実体はWorking Directoryのfile。Asset Scanが登録する)
```

#### Debug Viewer Tab

```text
Debug Viewer    = Runtime / Canvas / Preview表示
```

##### Debug Viewer Runtime Output Ownership

Debug Viewer Tabの描画は、Runtime LoopをBottom Panelへ接続するproducerの寿命(接続・破棄の時点)を管理する。producerの接続はruntime側 (`workbench.runtime-output` の `connectRuntimeOutput`) が行い、Bottom PanelのViewsはproducerを持たない (Views State Consistency) ことは変わらない。以下の「所有」は、この寿命管理を指す。描画はLoad (Runtime State / Execution Plan / Renderer Runtime) の非同期処理を含むため、Views State Consistencyの世代規則をproducerの所有にも適用する。

- Debug Viewer Tabの描画は世代(generation)を持つ。描画開始ごとに世代を進め、それ以前の世代が所有するproducerを破棄する。
- Load完了後、producerを接続する直前に世代を再確認する。後続の描画が開始されている(自身が最新世代でない)場合、またはLoad中にProjectの切替・Closeが起きた場合、その描画はproducerを接続せず、Surfaceも採用しない。接続の判定と所有の登録は同期的に一体で行い、その間にawaitを挟まない。
- 接続済みのDebug Viewer producerは常に高々1つで、最新世代の描画が所有するものに限る。参照から外れたproducerを接続したまま残さない。
- 破棄・不採用となった描画のRuntime LoopはBottom Panel (Runtime State / Event Log / Function Output) へ出力しない。
- Project切替・Close時に全producerを切断する既存規則 (`workbench.runtime-output`) は変更しない。本規則は同一Project内の再描画・再入と、Load中のProject切替に対する所有を補う。
- 世代規則はDebug Viewer TabのRuntime Memory / producerの所有のみを対象とし、Raw Data / SQLiteへ書き込まない (Debug ViewerはAuthorityではない)。

#### Tab / Inspector Property Boundary

選択した1件の個別Property (name / label / kind / not_null / writable / Raw Dataの値 / Bindingの詳細値等) はRegistry Driven Inspectorで編集し、Tab側に同じ編集Controlを重複させない (`Editor UI.md` §6)。

#### Views State Consistency

Workbench Viewsは、Projectの切替・Close・Selectionの連続変更に対して、古い状態を表示し続けない。

- Selectionに依存する非同期描画(Inspector等)は世代(generation)を持ち、後着した古い結果は破棄して現在のSelectionと一致する結果のみ表示する。
- Project切替・Close時にShared Selection ContextとEditor Tab状態を破棄または再解決する。前Projectのuuid Selectionを新Projectへ持ち越さない。
- 開いているEditor Area Tabは、Project切替時に新Projectの内容で再描画するか閉じる。古いProjectの内容を残さない。
- Bottom Panelのうち、Build Log / Runtime State / Event Log / Function Outputのproducerは、それぞれ対応するBundle(build / runtime / function)側で接続する。Views側はproducerを持たない。
- Editor Area Tabの見出しは、Tabが表すTarget (UUID) の現在のname / labelを表示する。Registry Driven Inspector等でname / labelを変更・Saveした後、開いているTabの見出しを更新し、作成時の既定名を残さない。TabのTarget Identity (UUID) と同一TargetのTab再利用 (Editor UI.md §10) は変更しない。

```text
Code Edit
    |
    v
Debug Viewer
    |
    v
Runtime Check
    |
    v
Registry / Data / Code Edit
```

### Side Bar

```text
Explorer
└─ Working Directory (Program: functions/ / scripts/)

Registry
├─ Table
├─ Column
├─ Relation
├─ Enum
├─ Function
└─ Renderer

Data
├─ Physical Table
└─ Raw Data

Assets
└─ Asset Tree

Functions
├─ Function Registry
├─ Function Binding
└─ Dependency Graph
```

App Explorer (Explorer) はWorking DirectoryのProgram (§3: `functions/` / `scripts/`) を表示し、Working Directory上のfileの作成・削除・rename後に表示を更新する (Window Reloadを要求しない)。Programの作成・編集はCode OSS標準のExplorer / Code Editorで行い、App Explorerは独自のfile作成機能を持たない。

### Inspector

Selection Contextから生成する。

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
Kind Dispatch
    |
    v
Inspector
```

```text
Selected Row
Selected Entity
Selected Function
Selected Renderer
Selected Asset
        |
        v
Registry Driven Inspector
```

表示：

```text
Enemy_001

HP        [ 50        ]
Speed     [ 1.2       ]
Visible   [ checked   ]
Type      [ Goblin  v ]
Asset     [ goblin    ]
```

保存：

```text
table_uuid
row_uuid
column_uuid
```

表示：

```text
Enemy > HP
Enemy > Speed
Enemy > Type
```

UUIDはPrimary UIへ表示しない。

### Debug Viewer

```text
Debug Viewer
├─ Application Canvas
├─ Runtime State Projection
├─ Entity Selection
├─ Direct Manipulation
├─ Camera
└─ Preview
```

```text
Runtime Memory
      |
      v
Debug Viewer
      |
      v
Human Inspection
```

Debug ViewerはAuthoring DataのAuthorityではない。

```text
Debug Viewer
  -> selection / input / preview

Registry / Raw Data / Binding
  = Authority
```

### Bottom Panel

```text
Bottom Panel
├─ Console
├─ Build Log
├─ Runtime State
├─ Event Log
├─ Function Output
└─ Diagnostics
```

### Function Graph

```text
Function Binding
       +
Function Dependency
       |
       v
Function Graph
```

```text
Node
  = Function Binding

Edge
  = Dependency / function_output

Target
  = UUID Address

Merge
  = overwrite | overlay
```

### Working Directory Integration

```text
VS Code Workspace
       |
       v
Project Working Directory
       |
       +--> project.sqlite
       +--> functions/
       +--> assets/
       +--> scripts/
       +--> config/
       +--> build/
```

```text
Open Folder
    |
    v
Project Directory Resolve
    |
    v
App Editor Initialize
    |
    v
SQLite / Registry / Asset / Function Load
```

専用Project Container Fileを必須としない。

### Project Sqlite Bridge

Electron Workbenchのrendererはsandboxされ、Node側のproject.sqlite adapterへ直接到達できない。
rendererからNode側adapterへの到達はmain / shared processのbridgeが担当する。

```text
Renderer (sandbox)
  IProjectSqliteDatabaseFactoryService
        |
        v
main / shared process bridge
        |
        v
Node-side ProjectSqlite adapter
        |
        v
project.sqlite
```

```text
Project Open wiring / Status Bar open state = workbench.integration
Activity Bar / Side Bar / Inspector / Bottom Panel / Editor Area = workbench.views
project.sqlite bridge = workbench.project-bridge
```

- bridgeはproject.sqliteのAuthority・Schema・SQL契約を変更しない。
- bridge未登録のWorkbenchはProject: Failedを表示する(既存動作を維持する)。

```text
handle / transaction ownership
  = bridge channel call ctx (client identity = renderer Window)
```

- bridgeが保持するhandleと実行中transactionは、それを開いたclient(renderer Window)に所有される。
- handle表はclient単位で管理し、あるclientが操作できるのは自身が開いたhandleのみとする。
- clientの切断(close / reload / crash)を検出した場合、bridgeは当該clientのhandleについて、実行中transactionをrollbackしてからcloseする。他clientのhandleには影響しない。
- 回収によりproject.sqliteのlockを解放し、他Windowからの再オープンをブロックしない。
- 回収はbridge内部の寿命管理であり、project.sqliteのAuthority・Schema・SQL契約、およびrenderer向けbridge契約(command・JSON-safe引数)を変更しない。

```text
Folder
  = Project
```

### AI Development

VS Code系Extensionを利用可能なWorkbenchとする。

```text
Workbench
├─ App Editor
├─ Code Editor
├─ Git
└─ AI Coding Extension
```

```text
AI
  |
  v
Repository / Working Directory
  |
  +--> Code
  +--> Registry
  +--> Binding
  +--> Assets Reference
  +--> Build Definition
  |
  v
Debug Viewer
  |
  v
Human Review
```

AI専用のGame Authoring Protocolは必須としない。

```text
AI
  = Existing Repository / Code / Definitionを操作

App Editor
  = Human Authoring / Inspection / Debug
```

### Development Tooling

Primitive App Editorの開発工程で使用するToolはApp Editor Product機能と区別する。

```text
Development Tooling
├─ roadmap Agent Tool   (Agent tool.md)
└─ GUI Debug Tool       (GUI Debug Tool.md)

Development Tooling
  != App Editor Product Feature
  != Application Authority
  != Build Output
```

GUI Debug Toolは起動中のWorkbench GUIを外部から操作・検証する開発用Toolとする。

```text
Debug Viewer
  = Product / Runtime Inspection

GUI Debug Tool
  = Development / Workbench GUI Automated Verification
```

```text
GUI Debug Tool
  -> Workbench GUI (UI Marker経由の操作)
  -X-> Registry / Raw Data / Binding / project.sqlite直接変更
  -X-> Runtime Memory直接変更
  -X-> Code OSS本体の改変

Workbench UI
  != Application Authority
```

Development Toolingの実装言語はProduct Boundary (`Code OSS / App Editor = Node / TypeScript`) に含めず、各Tool仕様が定義する。Development ToolingはBuild / Application Outputへ含めない。

### Purpose

```text
Editor
  = Private Production Tool

Editor Output
  = Application / Game

Distribution Target
  = Build Artifact

Editor Distribution
  = Current Scope外
```

```text
Goal
  != General-purpose Game Engine販売

Goal
  = Application / Game Production Environment
```

### Boundary

```text
VS Code Fork
  = Workbench / File Editing / Tab / Panel / Extension Host

App Editor
  = Registry / Data / Function / Renderer / Debug / Build

Code OSS / App Editor
  = Node / TypeScript

Generated Application
  = C#

SQLite
  = Structured Authoring Storage
```

```text
Workbench UI
  != Application Authority

Registry
  = Schema Authority

Working Directory
  = Project Authority

Runtime Memory
  = Execution Authority

Build
  = Output
```

#### App Editor API / Application Language Boundary

App EditorはNode / TypeScript側で汎用APIを提供する。Resolver PrimitiveはApplication固有Functionではなく、App Editor API境界から利用可能な再利用可能Operationとする。

```text
App Editor API
  = Node / TypeScript
  = Generic API Provider

App Editor API
├─ create
├─ alter
├─ truncate
├─ drop
├─ insert
├─ delete
├─ update
├─ upsert
└─ select

Resolver Primitive
  = App Editor側のGeneric API
  != Application-specific Function
```

生成Application固有のFunctionとsemanticsはApplication側の責務とする。専用処理が必要な場合もApp Editor Coreに専用Resolverや専用Primitiveを追加することを前提とせず、Application側がC#で専用Functionを実装して必要なApp Editor APIを利用する。

```text
Generated Application
  = C#

Application-specific Function / Semantics
  = Application Responsibility

Application Function
       ↓
App Editor API
       ↓
Resolver Primitive
```

例えばApplication側の専用Functionは`upsert`、`update`、`insert`、`select`などを組み合わせて利用できる。具体的なFunction名やApplication semanticsはCore Specificationとして固定しない。

```text
App Editor
  = Generic API / Primitive Provider
  != Application Logic Authority

Application
  = Application-specific Function / Semantics Authority
  != Editor Internal Implementation Authority

C#
  = Application-side Logic Implementation Language
  != App Editor Backend Authority

Node API
  != Application-specific Semantics Authority
```

App Editorと生成Applicationの互換性境界は公開API Contractとする。Application側はEditor内部実装に直接依存せず、App Editor API Contractを利用する。Editor内部実装を変更する場合も、このContractを維持する限りApplicationへの影響を最小化できる構造とする。

```text
Editor Internal Implementation
          ↓
App Editor API Contract
          ↓
Generated Application

Editor Compatibility
  = App Editor API Contract Stability
```

App EditorはCode OSSをWorkbenchとして利用する既存Architectureを維持し、API ProviderはCode OSSと親和性のあるNode / TypeScript側に置く。C#は生成Application側のLogic実装言語であり、App Editor BackendのAuthorityではない。

```text
Code OSS / App Editor
  = Node / TypeScript
  = API Provider

Generated Application
  = C#
  = API Consumer
```

Core Primitive (§17 Function Catalog) の言語別実装は Application コードではなく Core が供給する Primitive Library (§17 Primitive Library) であり、Build が Execution Context ごとに統合する (§31 Primitive Library Integration)。Application 側が Core Primitive を C# 等で再実装することを前提としない。

```text
Core Primitive Library (TypeScript / C# / Dart)
  = Core Supplied Implementation
  != Application-specific Function
  != App Editor Backend Authority
```

Node側APIとC# Application間のTransport / Invocation方式は実装選択とし、HTTP、IPC、RPC、Process Bridge、Socketその他のいずれかをCanonical Architectureとして固定しない。

```text
API Provider
  = App Editor / Node

API Consumer
  = Application / C#

API Transport / Invocation
  = Implementation Choice
```

#### Application Code Boundary

Primitive App EditorはProduction Environmentであり、ノーコードツールではない。Application固有の処理・画面はApplicationコードとしてCode Editorで直接実装してよい。

```text
Application固有処理
  = C# Applicationコード (Working Directory)

Application固有Web UI
  = Next.js等の Applicationコード (Working Directory)

作成・編集
  = Code OSS標準 Explorer / Code Editor

統合
  = Build (§31 Application Code Integration)
```

```text
Registry / Function / Renderer / App Editor API
  = 汎用機能として必要な範囲で利用する

Application固有処理
  -X-> Function Registry / Function Graph / Core Primitive への組み込みを強制しない
  -X-> Application専用 executor / Resolver / Renderer を Core へ追加しない

Core実装要件にしないもの (Application Responsibility)
  = 認証 / 権限
  = 業務処理 (在庫管理等) / 状態遷移規則
  = 検索 / 集計 / dashboard / calendar / todo 等のApplication固有機能
  = idempotency / mutation記録 / logical delete 等のApplication固有API semantics
  = Application固有DTO付加情報
  = Previewと生成Web UIの表示一致
```

## Dynamic Resolve

Resolverは固定のApplication固有実装をAuthorityとしない。

Registry / Bindingから、必要な解決規則を動的に導出する。UIの配置先とInteractionは`Editor UI.md`のRegulationに従うEditor実装責務であり、独立したProject Persistent Authorityではない。

Resolverは導出物であり、Registry / Bindingが持つ意味論を重複して定義しない。

```text
Registry / Binding
        ↓
Dynamic Resolve
        ↓
Selection / Component / Action Mapping
```

### Resolve Principle

```text
Selection
   ↓
UUID Resolve
   ↓
Registry / Binding Resolve
   ↓
Kind / Surface Resolve
   ↓
Component / Action Resolve
```

```text
Kind Resolve
  = §25 Kind Dispatch

Surface Resolve
  = Editor UI.md Placement / Interaction Regulationに従うEditor実装

Component / Action Resolve
  = Registry-driven Component / Editor Action
  = MutationはResolver Primitiveへdispatch
```

```text
UI Placement / Interaction
  = Editor UI.md Regulation
  = Editor Implementation Responsibility
  != Project Persistent Authority

Resolver
  = Derived Mapping

Resolver
  != Application Authority
```

Resolverの具体的な生成方法は実装責務とする。

例：

```text
Registry / Binding
        ↓
Structured Definition
        ↓
Script
        ↓
Resolver / Mapping
```

Application固有のResolverを手書きで増殖させない。

### Boundary

```text
Registry / Binding
  = Authority

Editor UI Regulation
  = UI Placement / Interaction Regulation
  = Editor Implementation Responsibility

Resolver / Mapping
  = Derived

Generated Resolver
  -X-> Registry / Binding の意味論を再定義

Resolver
  -X-> UI Placement / InteractionをProject Persistent Authority化
```
