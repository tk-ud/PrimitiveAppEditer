# Host Storage Library

> **状態:** 採用（Issue #308 Owner決定。roadmap section "Host / Storage Library (Issue #308)" に登録。Bundle 配分は§11、決定事項は§12）  
> **Authority:** Host / Storage Library 仕様SSOT（Host Contract / Storage Contract、capability、Host Library Registry / Storage Library Registry、Build Target による Host / Storage 解決、依存方向、認証 / 認可・エラー・冪等性・scope 分離の責務、Host / Storage Conformance）  
> **対象:** `library.host-storage-contract` / `library.storage-postgresql-csharp` / `library.host-aspnetcore-csharp` / `library.host-browser-typescript` / `library.host-storage-build-integration`  
> **目的:** Function / Runtime / Renderer Library に加え、実行環境との接続（Host）と Storage 固有の操作（Storage）を独立した Library として整理する。既存の共通契約（Function Definition Contract / Runtime Contract / Save / Load 意味論）を維持したまま、AWS 等の実行環境・Storage を追加するときに純粋な演算や Runtime 本体を複製しない。

## 1. Purpose / Scope

```text
Application (事業 schema / 認可 policy / scope / 業務ロジック / Build Target・Lock による環境と版の選択)
   |
   v
Host Library  (実行環境の入口・Runtime lifecycle・Persistence Host・環境 capability)   <- 本書
   |        \
   |         \ Storage Port (storage-contract の言語 binding。§5.2)
   v          v
Runtime Library            Storage Library (Storage 固有の操作実装)                      <- 本書
   |                         (PostgreSQL / 将来 DynamoDB 等。Runtime / Function に依存しない)
   v
Function Library (Primitive)        Renderer Library (Projection / Presentation。Host / Storage に依存しない)
```

### Scope

- **対象:** Host / Storage の責務と境界、環境・言語・Storage・capability の4つの解決軸、`host-contract` / `storage-contract` の意味論と Conformance Vectors、Host Library Registry / Storage Library Registry、Storage Port、Build Target による解決表と capability 検証、Library Release Registry / Library Lock（Library Release.md）への接続、既存 PostgreSQL Web Application Output の Host / Persistence Host / Save Data Storage を Library として供給する再配置、追加 adapter の接続可能性の検証。
- **前提とする既存契約（変更しない）:** App Editer.md §17 Persistence Primitive / Primitive Library、§19 Execution Context（Host 能力）、§22 Persistence Request / Persistence Result Reflection / Runtime Contract、§27 Renderer Library、§31 Generated Function Runtime / Persistence Host（Storage Operation / Persistence Scope / Backend・Frontend Persistence Host の意味論と HTTP 契約）、§32 Runtime Save Data / Application Responsibility、Library Release.md（version / 互換性 / Release / Lock）。
- **対象外:** AWS Lambda / DynamoDB 等の個別環境実装（#309 以降の別 Issue。本書は接続点と検証方法のみ定義する。AWS Lambda / DynamoDB は AWS Lambda DynamoDB Library.md）、Application Table CRUD の Storage 非依存化（§6.3 で capability 名のみ予約）、Editor による Cloud 環境の直接操作、Context 間の状態同期、Editor Preview Host（project.sqlite）の Library 化。

## 2. Authority / Boundary

| 対象 | Authority / 責務 |
|---|---|
| Function Library | 言語別の共通演算契約（§17）。Cloud SDK・Storage・Host に依存しない |
| Runtime Library | Binding / Execution Plan / State / Merge / Persistence Request・Result 契約（§22）。Storage を読み書きしない |
| Renderer Library | Projection / Presentation（§27）。Host / Storage に依存しない |
| **Host Library** | 実行環境との接続: 実行入口（frame loop / HTTP / in-process）、Runtime の lifecycle（Load / Instance / 直列化）、Persistence Host（Request Order・Scope 付与・Result 受渡し、§31 Persistence Host）、環境 capability の宣言 |
| **Storage Library** | Storage 固有の操作実装: Save Data Storage の Save / Load（§31 Storage Operation）、Initial State の参照 row 読取り、型変換・transaction・Storage 接続 |
| Storage Port | `storage-contract` の言語 binding（interface / 型 / capability 名）。Host と Storage が共有する唯一の接点 |
| Host / Storage Library Registry | Core（`common/hostLibrary/registry.ts` / `common/storageLibrary/registry.ts`）。Library と capability の唯一の正本 |
| Build Target 解決表 | Core（§7）。(Build Target, Execution Context) -> Host / Storage Library |
| Application | 事業固有 schema、認証 / 認可 policy、Persistence Scope の決定（§31 Persistence Scope）、業務ロジック、Build Target と Library Lock による実行環境・依存版の選択、接続情報（connection string 等）の供給 |
| GitHub Actions 等 | Application 側の Build / Deploy。Editor による Cloud の直接操作は必須としない |

```text
依存方向 (矢印 = 依存してよい。逆方向・記載外は禁止)
  Host Library     -> Runtime Library -> Function Library
  Host Library     -> Storage Port
  Host Library     -> 同一 language の汎用 Host Library (環境 adapter が汎用 Host を拡張する場合のみ。cycle 禁止。
                      依存元の requires_storage ⊇ 依存先の requires_storage。例: host-lambda-csharp -> host-aspnetcore-csharp、#309)
  Storage Library  -> Storage Port (+ Storage SDK: Npgsql 等。§5.3 external_dependencies に宣言)
  Renderer Library -> (Projection のみ。Host / Storage へ依存しない)
  Application      -> Host / Storage / Runtime / Renderer の公開 interface

  Function / Runtime / Renderer -X-> Host / Storage / Cloud SDK / 環境 API
  Host Library    -X-> 具体 Storage Library (adapter の型・symbol を参照しない。Port 経由でのみ結合)
  Storage Library -X-> Runtime / Function / Host Library、Persistence Scope の決定、認証 / 認可判断
  Host / Storage  -X-> project.sqlite / Editor への接続 (稼働 Application は Editor DB を参照しない)
```

```text
Host / Storage が行わないこと
  -X-> 別環境・別 Storage・別 language への暗黙 fallback (capability 不足は §8 で明示 reject)
  -X-> 全 Storage 共通の SQL / join / 範囲 query の仮定 (storage-contract は key / address 単位の操作のみ)
  -X-> Save / Load の意味論 (§22 / §31 Storage Operation / §32) の Host・Storage 別の変更
  -X-> Application の schema / 認可 policy / Scope の推測・上書き
```

## 3. 解決軸

```text
環境 (environment)      = Host Library が動作する実行環境。既存値 browser / dotnet (§17 Primitive Library Registry)
                          新しい環境値 (例 AWS Lambda) は当該環境の Issue の design_change で追加する
                          (aws-lambda: AWS Lambda DynamoDB Library.md §3。Function / Runtime Library は language_runtime の environment を使う)
言語 (language)         = typescript / csharp (/ dart は Host / Storage を持たない)。Host と同一 Context の Storage は同じ language
Storage (storage)       = Storage の種類。本書で定義するのは postgresql のみ。追加は個別 Issue の design_change
                          (dynamodb: AWS Lambda DynamoDB Library.md §5)
capability              = Host / Storage が提供する操作の名前 (§6)。Application Definition から必要集合を導出し (§8)、
                          提供集合に含まれない場合は Build reject
version                 = Library Release.md の Contract / Library version (§9)。Application が Lock で固定する
```

- 4軸は独立に解決する。環境を決めても Storage は決まらず、Storage を決めても version は決まらない。
- 解決の入力は Build Target（環境・言語・Storage、§7）と Library Lock（version、Library Release.md §6.2）のみ。range / latest / 既定環境から推測しない。

## 4. Host Contract（host-contract）

Host は Runtime Contract（§22）と Persistence Host の意味論（§31 Persistence Host）を実行環境へ接続する。意味論は既存仕様が正であり、本節は Host を差し替えても変わらない点を契約として固定する。

```text
Load
  = Application Output の application.definition.json から Context の Execution Plan を構築する (§31 Generated Function Runtime)
  = Initial State は Storage の state.initial_read (backend) または Application が与える loader (frontend) で1回だけ読む
  = Load reject / 必要 capability の不足 -> Runtime を開始しない (起動失敗・endpoint 非公開・Application へ error 通知)
Frame
  = 入口 (entry) ごとに §31 Generated Function Runtime の Frame 契約に従う
      frame_loop   : 表示 frame ごとに 1 frame (browser)
      http         : POST /api/runtime/frame・GET /api/runtime/state (dotnet)
      in_process   : ExecuteFrame(frameInput) / step(frameInput)
  = 同一 Instance の frame は直列。frame reject で Runtime State 不変・Request 破棄 (§22)
Persistence Host
  = frame commit 後に Request Order で Storage Port の save / load を呼び、Result を次 frame の Input Capture で渡す (§22 / §31)
  = Persistence Scope (application / named) の stored key 生成は Host が行う。Storage は stored key を不透明な文字列として扱う
  = remote persistence (browser) は §31 Frontend Persistence Host の POST /api/runtime/persistence を client として呼ぶ
Lifecycle
  = Runtime State は transient (§24 / §32)。Host は Runtime State を Storage へ書き戻さない
```

Host Conformance Vectors は App Editer.md §31 Persistence Host の Persistence Host Conformance Vectors をそのまま `host-contract` の vectors とする（case の追加は MINOR、Library Release.md §3.3）。加えて Load 時の capability 不足 reject と、同じ Host を2つの Storage adapter（PostgreSQL と §10 の reference adapter）で実行して同じ Result / 同じ Storage 状態になることを case に含める。

## 5. Storage Contract（storage-contract）

### 5.1 操作

```text
savedata.save(stored_key, data)          (§31 Storage Operation の Save と同一意味論)
  = 1 atomic 単位で Save Event 1件の追加と current の key UPSERT (新規 key: 新 uuid / 既存 key: uuid 維持、saveId・data 更新)
  -> ok | failed  (failed では Save Event も current の変更も残らない)
savedata.load(stored_key)
  -> ok (value = data) | not_found | failed
state.initial_read(addresses)
  = address = (table の Machine Identity, row uuid, column の Machine Identity) の集合。Application Table の物理配置は Build の Projection に従う
  -> ok (address -> 値) | not_found (address 一覧) | failed
  = point read のみ。範囲 / join / 任意 query を契約に含めない
```

```text
型
  data / value = JSON 値 (§32 Save Payload)。Storage 内の型表現 (jsonb / attribute map 等) は Storage Library の責務とし、
                 load で同じ JSON 値に戻る (object key 順は意味に含めない、数値は binary64、text は code point 列)
  stored_key   = 1..512 code point の text。Storage は分割・正規化・大文字小文字の同一視をしない
エラー
  = Storage 固有の例外・制約違反・接続失敗は failed に写像し、diagnostics に Storage 名と理由を含める (接続情報・secret を含めない)
  = 値を補完・切り詰めて ok を返さない。部分的に書いた状態で failed を返さない (atomic 単位が保てない Storage は savedata.save capability を提供しない)
冪等性
  = load / state.initial_read は副作用を持たない
  = save は Request ごとに Save Event を1件作る (非冪等)。Host / Storage は failed や通信断の Save を自動再試行しない
    (§31 Frontend Persistence Host: commit 有無不明は failed、確認は Application が Load で行う)
  = Storage 固有の冪等性 token を使う場合も「1 Request = 高々1 Save Event」を保つこと
scope 分離
  = stored key 単位で完全に分離する。key prefix による一覧・横断読取りを契約に含めない
  = named scope の key 生成 (scope + "/" + key) は Host の責務 (§31 Persistence Scope)。Storage は scope を解釈しない
```

Storage Conformance Vectors（`common/storageLibrary/vectors/`）は Host 非依存の Storage 初期状態 / 操作系列 / 期待 Result / 期待 Storage 状態（論理 Model: registry.current / logs.savedata と Application Table の参照 row）で構成し、§31 Persistence Host Conformance Vectors の Storage 層の case（新規 key / 同一 key 更新で uuid 維持・saveId 更新 / 別 key / not_found / Save 失敗時に Save Event が残らない / 同一 key 複数 Save の最終値）、JSON 値の round trip（object / array / 数値境界 / Unicode）、stored key の境界（scope 付き key と非 scope key の分離）、state.initial_read の ok / not_found を含める。case の書換え・skip・Storage 別期待値を禁止し、未実行を成功に数えない。

### 5.2 Storage Port

```text
Storage Port Library (kind storage、role port。言語ごとに1つ)
  storage-port-csharp     = namespace PrimitiveAppEditor.Storage
      interface ISaveDataStorage   { SaveAsync(storedKey, data, ct) / LoadAsync(storedKey, ct) -> SaveDataResult }
      interface IStateReader       { ReadAsync(addresses, ct) -> StateReadResult }
      record    StorageDescriptor  { Storage, Capabilities }            (adapter が自身の capability を宣言する)
      enum      SaveDataStatus     { Ok, Failed, NotFound }
  = .NET 標準ライブラリのみに依存する。Storage SDK を参照しない
  = typescript の Port は Node 等の server-side typescript 環境を追加する Issue で定義する (本書では browser Host が remote persistence を使うため不要)
```

### 5.3 Storage Library（adapter）

```text
storage-postgresql-csharp
  = Storage Port (csharp) の PostgreSQL 実装。§31 Persistence Host の Save Data Storage (PostgreSQL) と Storage Operation を実装する
  = 接続情報は Application / Deploy が環境変数 ConnectionStrings__Application で供給する (既存 §31 と同じ)。Library は secret を持たない
  = external_dependencies: Npgsql (version は Registry に固定し、生成 C# API project の既存 Npgsql 参照と一致すること)
  = 公開登録 API: IServiceCollection.AddPrimitivePostgreSqlStorage() (ISaveDataStorage / IStateReader / StorageDescriptor を登録)
  = 既存の Save Data Storage DDL (001_init_postgresql.sql の registry.current / logs.savedata) / Schema Migration の Core 固定 Identity は変更しない

構成値の検証時点 (全 adapter 共通、Issue #374)
  = 公開登録 API (AddPrimitive...Storage()) は service の登録だけを行い、構成値を読まない (構成は DI container の IConfiguration から解決する)
  = 構成値の不足・不正は、Storage が最初に解決・生成される時点で例外とする。別 Storage / no-op Storage へ fallback しない
  = Host は Load で Storage Port を解決するため、構成値の不足・不正は Host 起動失敗になる (endpoint を公開しない。§8 Host 起動時)
```

## 6. Capability

### 6.1 Host capability

| capability | 意味 |
|---|---|
| `runtime.frame_loop` | 表示 frame ごとの frame 実行（§31 Frontend Runtime Host） |
| `runtime.http` | `POST /api/runtime/frame` / `GET /api/runtime/state`（§31 Backend Runtime Host） |
| `runtime.in_process` | `ExecuteFrame` / `step` の明示 frame 実行 |
| `persistence.host` | Persistence Request を Storage Port で処理する Persistence Host |
| `persistence.remote` | §31 Frontend Persistence Host（`POST /api/runtime/persistence` の client） |
| `persistence.endpoint` | `POST /api/runtime/persistence` の server 側（Validation・Scope・認可 policy 適用） |
| `persistence.scope.named` | `IPersistenceScopeProvider` による named Persistence Scope |

### 6.2 Storage capability

| capability | 意味 |
|---|---|
| `savedata.save_load` | §5.1 savedata.save / savedata.load（atomic save を含む） |
| `state.initial_read` | §5.1 state.initial_read |

### 6.3 予約

- `table.crud`（Application Table の CRUD 接続）は名前のみ予約する。PostgreSQL Web Application Output の Table API は従来どおり Build が生成する Program（§31 Web Application Program）が提供し、本書では Storage Library へ移さない。他 Storage での定義は当該環境 Issue の design_change で行う。
- capability 名の追加は Contract の MINOR、意味の変更・削除は MAJOR（Library Release.md §3.3）。Registry に無い capability 名は Registry Validate reject。

## 7. Registry / Build Target 解決

```yaml
host_library_registry:
  - id: host-aspnetcore-csharp
    language: csharp
    environment: dotnet
    capabilities: [runtime.http, runtime.in_process, persistence.host, persistence.endpoint, persistence.scope.named]
    requires_storage: [savedata.save_load, state.initial_read]   # persistence.host / Load に Storage Port を使う
    depends_on: [runtime-csharp, storage-port-csharp]
  - id: host-browser-typescript
    language: typescript
    environment: browser
    capabilities: [runtime.frame_loop, runtime.in_process, persistence.remote]
    requires_storage: []                                          # Storage を直接持たない (remote persistence)
    depends_on: [runtime-typescript]
storage_library_registry:
  - id: storage-port-csharp
    role: port
    language: csharp
  - id: storage-postgresql-csharp
    role: adapter
    language: csharp
    storage: postgresql
    capabilities: [savedata.save_load, state.initial_read]
    depends_on: [storage-port-csharp]
    external_dependencies: { Npgsql: "<generated API と同じ固定版>" }
build_target_resolution:
  postgresql-web-application:                    # §31 PostgreSQL Web Application Output
    frontend: { host: host-browser-typescript, persistence: remote, remote_context: backend }
    backend:  { host: host-aspnetcore-csharp, storage: storage-postgresql-csharp }
```

```text
Registry Validate (unit test、および Build の Library Version Validate 前提)
  = id 一意、language / environment は §17 Primitive Library Registry の許容値、storage は定義済み値
  = capabilities は §6 の名前のみ。requires_storage ⊆ 同一 language の adapter が宣言しうる Storage capability
  = depends_on の id が存在し、Host -> 具体 adapter の依存がない (§2 依存方向)。cycle がない
  = Library Resource に path が存在する (Resource 外の loose file を読まない。drift check)
  = build_target_resolution の host / storage が Registry に存在し、同一 Context の host と storage の language が一致する
  = remote_context は同じ Build Target 内で persistence.endpoint を提供する Context を指す
  -> 違反は Build reject (Registry 自身の不整合を Application 側で補わない)

Build Target 解決
  = (Build Target, Execution Context) -> build_target_resolution の entry。無い -> unsupported execution context (§19、既存)
  = Build Target の定義に無い Host / Storage を Application が指定する経路は持たない
    (新しい組合せ = Build Target の追加 = 個別環境 Issue の design_change)
  = Editor Build Target を追加しない Editor 外 Build 専用の組合せは external_compositions として Registry に登録する
    (Editor Build は解決・出力しない。整合規則は build_target_resolution と同じ。AWS Lambda DynamoDB Library.md §7)
  = 別 Build Target / 別 Host / 別 Storage へ fallback しない
```

## 8. Capability 検証

```text
必要 capability の導出 (Build Target Filter 後の Application Definition から決定的に求める)
  Context C に Binding がある                        -> C の Host に runtime.* (Build Target の既定 entry)
  Context C に Save / Load Binding がある            -> persistence.host (C が storage を持つ) または persistence.remote (remote_context の Host に persistence.endpoint)
  persistence.host を使う                            -> C の Storage に savedata.save_load
  backend Context の Plan が state / target address を参照する -> C の Storage に state.initial_read
  Application Module が named Persistence Scope を使う  -> 実行時に persistence.scope.named (Build は Application コードを解釈しないため Host 起動時に検証)

検証
  = Build Validation (stage FunctionExecutor の既存 host capability unavailable を拡張):
      必要集合 ⊄ 提供集合 -> host capability unavailable (context / capability / library を message に含める)。Build / Export を実行しない
  = Host 起動時: Storage Port に登録された StorageDescriptor の capabilities が requires_storage を満たさない、
      または Storage Port 未登録 -> 起動失敗 (endpoint を公開しない)。別 Storage / no-op Storage へ fallback しない
  = 実行時に提供されない操作が呼ばれた場合 (Registry 不整合等) -> 当該 Request は failed + diagnostics。暗黙成功にしない
```

既存の `host capability unavailable`（§19 Host 能力 / §31 Function Executor Validate）の reject 条件は、PostgreSQL Web Application Output については結果を変えない（frontend / backend とも Persistence Host を供給する）。

## 9. Library Release / Lock への接続

```text
Contract   host-contract    = §4 (vectors = §31 Persistence Host Conformance Vectors + §4 の追加 case)
           storage-contract = §5 (vectors = common/storageLibrary/vectors)
Library    kind host    : host-aspnetcore-csharp (implements host-contract)、host-browser-typescript (implements host-contract)
           kind storage : storage-port-csharp / storage-postgresql-csharp (implements storage-contract)
           depends_on   : Library Release.md §3.4 の "^X.Y.Z" range で §7 Registry の depends_on を表す
           external_dependencies : library.json に記録する (version 固定。Lock の解決対象ではない)
初版       = 全 1.0.0
```

- Library Release Registry の Library id 集合の照合先（Library Release.md §4 Registry Validate）に Host / Storage Library Registry の id 集合を加える。
- Editor Build が統合する Library 集合 U（Library Release.md §7.1）に、Build Target 解決（§7）で選ばれた Host / Storage / Port を加える。Application Output の `library.lock.json` にそれらと `host-contract` / `storage-contract` の版を記録する。
- Editor 外 Build は `library-fetch`（Library Release.md §7.2）で Host / Storage Artifact を Lock の固定版で取得する。外部 Build 向けの project.sqlite 抽出・変換は Application 側で行い、Host / Storage は application.definition.json と Storage のみを入力とする。

## 10. PostgreSQL 既存実装との適合 / 追加 adapter の接続可能性

```text
再配置 (既存 Output の意味論を変えない)
  = §31 Generated Function Runtime の Backend / Frontend Runtime Host と §31 Persistence Host の Host / Save Data Storage の実装を
    Host / Storage Library の Library Resource へ移し、Build はそこから Application Output へ出力する
  = 出力 path
      backend : api/PrimitiveHost/ (host-aspnetcore-csharp)、api/PrimitiveStorage/Port/ (storage-port-csharp)、
                api/PrimitiveStorage/PostgreSql/ (storage-postgresql-csharp)
      frontend: ui/lib/primitive-host/ (host-browser-typescript)
      api/RuntimeCore/ / ui/lib/runtime/ は Runtime Library (Runtime Contract 実装) の出力とし、その path・内容は変更しない。
      出力条件は Host Library の depends_on に従う: backend Host を出力する Build は runtime-csharp (api/RuntimeCore/) と
      その依存の api/PrimitiveLibrary/Support.cs も出力する。frontend のみの Save / Load でも backend Host が persistence endpoint を
      提供するため同じ (Issue #371)。出力は実行・公開の条件ではない (App Editer.md §31 Generated Function Runtime)
      #287 / #290 の実装が api/RuntimeCore/ / ui/lib/runtime/ に出力した Host 部分 (Load・Instance・Frame 入口・endpoint・Persistence Host・
      Save Data Storage) のみを上記 Host / Storage の path へ移す。api/PrimitiveLibrary/ / ui/lib/primitive-library/ は
      上記の Support.cs の出力条件を除き変更しない
      Application コードの出力 path と衝突 -> 既存規則どおり Build Validation reject
  = Application コードが参照する公開型・名前 (IPersistenceScopeProvider / Runtime Instance の ExecuteFrame / Frontend の Application Contract
    start・stop・step・setInput・clearInput・emit・setProgress) と HTTP 契約 (frame / state / persistence endpoint) は
    §31 実装時の名前・namespace・意味を維持する (Host Library が提供する)
  = 001_init_postgresql.sql / Seed / Schema Migration / Table API / Deploy 構成 / Deploy E2E は変更しない

追加 adapter の接続可能性
  = tools/primitive-app-editor/storage-library-conformance/ に reference adapter (in-memory、csharp、Storage Port 実装) を置く
    (test 専用。Library Resource / Release に含めない)
  = Storage Conformance Vectors を reference adapter と storage-postgresql-csharp (実 PostgreSQL) の両方で全件通過する
  = host-aspnetcore-csharp を変更せずに Storage Port の登録だけを差し替え、Host Conformance Vectors が両 adapter で同じ Result になる
  = 個別環境 (AWS 等) の Host / Storage は、本書の Port / Registry / capability / vectors に従う Library 追加として別 Issue で行う
```

## 11. Bundle / Verification

| Bundle | 内容 | 依存 |
|---|---|---|
| `library.host-storage-contract` | §4 / §5 / §6 の contract data・capability 名・Storage Conformance Vectors、§7 Registry と Registry Validate、`storage-port-csharp`、reference adapter と csharp Storage runner | `runtime.persistence-host-conformance` |
| `library.storage-postgresql-csharp` | §5.3 PostgreSQL adapter（§31 Save Data Storage / Storage Operation の実装を Library Resource へ）、実 PostgreSQL での Storage vectors | `library.host-storage-contract`、`build.persistence-host-backend` |
| `library.host-aspnetcore-csharp` | §4 / §7 の dotnet Host（Backend Runtime Host・Persistence Host・persistence endpoint・Scope）を Library へ、2 adapter での Host vectors | `library.storage-postgresql-csharp` |
| `library.host-browser-typescript` | §4 / §7 の browser Host（Frontend Runtime Host・remote persistence）を Library へ | `library.host-storage-contract`、`build.persistence-host-frontend` |
| `library.host-storage-build-integration` | §7 Build Target 解決・§8 capability 検証・§10 出力 path、§9 Release Registry / Lock / Release workflow への登録、既存 E2E 回帰 | `library.host-aspnetcore-csharp`、`library.host-browser-typescript`、`library.lock-build-integration`、`library.release-distribution` |

### 検証契約

```text
library.host-storage-contract
  = Registry Validate の正常・各違反 (未知 capability / Host -> adapter 依存 / language 不一致 / remote_context 不正 / cycle / Resource 欠落)
  = Storage Conformance Vectors を reference adapter (dotnet test) で全件通過。Port が Storage SDK を参照しないこと
library.storage-postgresql-csharp
  = Storage Conformance Vectors を実 PostgreSQL (GitHub Actions の service container) で全件通過。PostgreSQL 不在は未実行 (成功に数えない)
  = 異常系: 接続失敗 / 制約違反 / transaction 失敗で failed かつ Storage 不変、diagnostics に接続情報を含めない
library.host-aspnetcore-csharp
  = Host Conformance Vectors (§31 Persistence Host Conformance Vectors + §4 追加 case) を reference adapter / PostgreSQL adapter の両方で通過し結果が一致
  = 起動時 reject: Storage Port 未登録 / requires_storage 不足 / named scope 不在の 403 / persistence body 指定の 400 (既存契約の維持)
library.host-browser-typescript
  = Frontend Runtime Host の frame / step / persistence batch 順序 / 通信失敗 failed の unit test、§31 Persistence Host Conformance Vectors の Frontend 経路
library.host-storage-build-integration
  = Build Target 解決と capability 検証の Build test (正常 / 各 reject、Build / Export の部分出力なし)、Application Output の決定性、
    library.lock.json に Host / Storage / Port と host-contract / storage-contract が記録されること
  = Save / Load Binding の contexts が frontend のみ / backend のみ / 混在 の各 Build で、次の出力条件と公開条件を別々に検証すること (Issue #371)
      出力: 3構成とも api/RuntimeCore/ と api/PrimitiveLibrary/Support.cs を含む。backend Host を必要としない Build は api/RuntimeCore/ を含まない
      公開: frontend のみ -> backend Plan を Load せず frame / state は 404、persistence は公開
            backend のみ  -> Load し frame / state を公開、persistence は 404
            混在          -> Load し frame / state / persistence を公開
  = 既存 Primitive / Runtime / Renderer / Persistence Host の出力内容 (Host / Storage 以外の path・内容) と Build / Deploy E2E
    (Deploy Configuration.md 7.2、step 13 の Save -> Load・再起動後保持を含む) が回帰しないこと
  = Release workflow の dry run が host-contract / storage-contract の runner (PostgreSQL service を含む) を実行し成功すること
  = local / CI / 実環境の結果を区別して evidence に記録する。未実行を成功としない
```

## 12. Decisions

1. **Host と Storage を別 Library kind とし、Storage Port で結合する**（§2 / §5.2）。Host が具体 Storage を知らないことで、環境（Lambda 等）と Storage（DynamoDB 等）の組合せを Library の追加だけで構成でき、Runtime / Function を複製しない。Port を Runtime Library に置かないのは、Runtime Library を Storage の存在から独立させる（§22 Runtime は Storage を読み書きしない）ため。
2. **storage-contract は key / address 単位の操作のみを持つ**（§5.1）。PostgreSQL の SQL・join・範囲 query を共通契約にすると key-value 型 Storage で実装できず、暗黙の機能差を生むため。Application Table CRUD は `table.crud` として予約し、既存 PostgreSQL Table API は Build 生成 Program のまま維持する（§6.3）。
3. **capability は Build 時（Application Definition から導出）と Host 起動時（adapter の宣言）の2段で検証し、実行時 fallback を持たない**（§8）。Build は Application コードを解釈しない既存原則（§31）を維持し、コードに依存する部分のみ起動時に判定する。
4. **Host / Storage の組合せは Build Target 解決表でのみ決まる**（§7）。Application が任意の Host / Storage を指定する経路を設けず、新しい組合せは Build Target の追加として design_change で定義する。Application の選択は Build Target と Lock（版）で表す。
5. **既存 PostgreSQL 実装は意味論・公開名・HTTP 契約・DDL を変えずに Library へ再配置する**（§10）。#287 / #290 の Bundle の契約と完了条件は変更せず、再配置は本書の後続 Bundle が行う。出力 path は Host / Storage 部分のみ追加・移動し、Runtime / Primitive の出力 path・内容は変更しない。
6. **save は非冪等とし、自動再試行を禁止する**（§5.1）。Save Event を Request ごとに1件作る既存意味論（§32）を維持し、commit 有無不明時の判断を Application（Load による確認）に残す。
7. **認証 / 認可は Application policy、Scope 決定は Application、Scope 付与は Host、Storage は stored key のみを扱う**（§2 / §4 / §5.1）。Storage に認可判断を置かないことで、Storage 追加時に認可の実装差が生じない。
8. **Runtime Library の出力条件は Host Library の依存関係に従い、実行・公開条件と分離する**（§10、Issue #371 Owner承認）。frontend のみの Save / Load でも persistence endpoint を提供する `host-aspnetcore-csharp` が `runtime-csharp` に依存するため、`api/RuntimeCore/` を出力する。backend Binding がなければ backend Runtime の Load と frame / state endpoint の公開は行わない。persistence endpoint だけを別 Library に分割しない。
