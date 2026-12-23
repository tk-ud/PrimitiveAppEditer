# AWS Lambda DynamoDB Library

> **状態:** 採用（Issue #309 Owner承認の設計変更。roadmap section "AWS Lambda / DynamoDB Library (Issue #309)" に登録。Bundle 配分は§11、決定事項は§12）  
> **Authority:** AWS Lambda Host / DynamoDB Storage Library 仕様SSOT（host-lambda-csharp / storage-dynamodb-csharp、環境値 `aws-lambda`、External Composition `aws-lambda-dynamodb`、DynamoDB の key / 型 / 条件付き更新 / transaction / capability / limit、Lambda の実行入口・lifecycle・Instance scope、Host 起動時の capability 検証、外部 Build fixture、local / emulator / 実 AWS 検証の区別）  
> **対象:** `library.storage-dynamodb-csharp` / `library.host-lambda-csharp` / `library.aws-lambda-dynamodb-release-fixture` / `library.aws-lambda-dynamodb-real-environment`  
> **目的:** 最初の Cloud 実行環境として AWS Lambda / DynamoDB 向けの汎用 Host / Storage Library を、Host Storage Library.md（#308）の Port / Registry / capability / vectors と Library Release.md（#307）の固定版配布に従う Library 追加として定義する。Function / Runtime Library（csharp）と React Renderer / browser Host を再利用し、純粋関数・Runtime 本体を AWS 用に複製しない。

## 1. Purpose / Scope

```text
Application Repository (事業 schema / 認可 policy / Scope / 業務ロジック / Lock / AWS 構成 / 外部 Build workflow)
   |   project.sqlite = 設計入力。外部 Build が必要な定義のみ application.definition.json へ変換する (Application 側の責務)
   v
外部 Build (GitHub Actions 等。Editor 停止状態)
   = library-fetch (Library Release.md §7.2) で Lock の固定版を取得
   = frontend: runtime-typescript + host-browser-typescript + renderer-react  -> 静的配信 (S3 / CloudFront 等は Application 構成)
   = backend : primitive-csharp + runtime-csharp + host-aspnetcore-csharp + host-lambda-csharp
               + storage-port-csharp + storage-dynamodb-csharp                -> Lambda deployment package
   v
AWS Lambda (HTTP API payload 2.0: API Gateway HTTP API / Lambda Function URL)  ----Storage Port---->  DynamoDB
```

### Scope

- **対象:** `host-lambda-csharp`（host-aspnetcore-csharp を Lambda 実行入口へ接続する環境 adapter）、`storage-dynamodb-csharp`（csharp Storage Port の DynamoDB 実装）、環境値 `aws-lambda`、External Composition `aws-lambda-dynamodb`（Editor Build Target ではない組合せ定義、§7）、Lambda Host 起動時の capability 導出・検証（§8）、DynamoDB Table 定義・型写像・条件付き更新・transaction・冪等性・limit（§5）、Library Release / Lock への登録（§9）、汎用外部 Build fixture と手順（§10）、local / emulator / 実 AWS の検証区別（§11）。
- **前提とする既存契約（変更しない）:** Host Storage Library.md §4 host-contract / §5 storage-contract / §6 capability 名、App Editer.md §22 Runtime Contract / Persistence Request、§31 Generated Function Runtime / Persistence Host（Storage Operation / Persistence Scope / HTTP 契約 / Persistence Host Conformance Vectors）、§32 Runtime Save Data / Application Responsibility、Library Release.md（version / Release / Lock / library-fetch）。
- **対象外:** AWS 専用 Editor Build Target・Editor 内 AWS 操作・Editor による Deploy（§12-1）、Application Table CRUD の DynamoDB 投影（`table.crud`、Host Storage Library.md §6.3 の予約のまま）、project.sqlite から application.definition.json への変換 tool（Application 側。§10）、S3 / CloudFront / API Gateway / IAM / 認証基盤等の Application 構成、事業固有の課金 / 認証 / データ収集、typescript の Storage Port と Node.js Lambda Host（§12-2）、Flutter / SQLite（#310）、他 Cloud（#311）。

## 2. Authority / Boundary

| 対象 | Authority / 責務 |
|---|---|
| host-lambda-csharp | Lambda 実行入口（HTTP API payload 2.0 → host-aspnetcore-csharp の HTTP 契約）、Lambda INIT 時の Load、実行環境判定、Host 起動時の capability 導出・検証（§8）。frame / Persistence Host / Scope / HTTP 契約の意味論は host-aspnetcore-csharp が持つ |
| storage-dynamodb-csharp | §5 の DynamoDB Table 定義・型写像・save の transaction・load / state.initial_read の point read・エラー写像・limit 宣言 |
| Host / Storage Library Registry | Core（Host Storage Library.md §7）。本書の Library・環境値・External Composition を登録する |
| Application | 事業 schema、認証 / 認可 policy（ASP.NET Core の認証・認可登録、API Gateway authorizer 等の構成）、Persistence Scope、DynamoDB Table の作成・IAM 権限・暗号化・課金モード・backup、Lambda の concurrency / timeout / memory、Application Row（§5.4）の書込み、project.sqlite からの定義変換、外部 Build / Deploy workflow、AWS 認証情報 |
| GitHub Actions 等 | Application 側の Build / Test / Deploy（Core は fixture と手順を提供するのみ、§10） |

```text
依存方向 (Host Storage Library.md §2 に従う。本書で追加する辺)
  host-lambda-csharp       -> host-aspnetcore-csharp (同一 language の汎用 Host の拡張。§12-3)
  host-lambda-csharp       -> Storage Port (具体 Storage へ依存しない)
  storage-dynamodb-csharp  -> Storage Port (+ AWSSDK.DynamoDBv2。external_dependencies)

  host-lambda-csharp      -X-> storage-dynamodb-csharp / AWSSDK.DynamoDBv2
  storage-dynamodb-csharp -X-> Runtime / Function / Host Library、Lambda API、Persistence Scope の決定、認可判断
  Function / Runtime / Renderer -X-> AWS SDK / Lambda API (変更なし)
  Host / Storage          -X-> project.sqlite / Editor
```

```text
行わないこと
  -X-> Lambda 外 (AWS_LAMBDA_RUNTIME_API 不在) での Kestrel 起動等、別実行環境への暗黙 fallback (§4)
  -X-> DynamoDB 不在・Table 不在・権限不足時の in-memory / PostgreSQL / no-op Storage への fallback (§8)
  -X-> PostgreSQL の SQL / join / 範囲 query / Scan の仮定 (storage-contract は key / address 単位の point 操作のみ)
  -X-> DynamoDB Table / IAM / Lambda 関数の作成・変更 (Library は既存 Table を使うのみ。構成は Application)
  -X-> Save の Host 層での自動再試行 (§5.3 の SDK 内再試行は idempotency token で 1 Request = 高々1 Save Event を保つ)
```

## 3. 解決軸

```text
環境 (environment)  = aws-lambda を追加する (Host Storage Library.md §3 の「当該環境の Issue の design_change で追加」)
                      aws-lambda は .NET 実行環境上の Host 環境であり、Function / Runtime Library は environment dotnet の実装を使う
                      (language_runtime: dotnet。Primitive / Runtime Library の Registry と environments は変更しない)
言語 (language)     = csharp (Lambda backend Context)。frontend は既存 typescript / react
Storage (storage)   = dynamodb を追加する
capability          = 既存名のみ (Host Storage Library.md §6)。本書で新しい capability 名を追加しない
version             = Library Release.md の Lock。Lambda / DynamoDB の Library も他 Library と同じ規則で固定する
.NET target         = C# Library の Conformance を検証している target framework と同一 (現行 net8.0、§12-4)
Lambda runtime      = provided.al2023 + self-contained publish (Amazon.Lambda.RuntimeSupport bootstrap)。§12-4
```

## 4. Lambda Host（host-lambda-csharp）

host-lambda-csharp は host-aspnetcore-csharp（Host Storage Library.md §4 / §7、App Editer.md §31 Backend Runtime Host / Backend Persistence Host）を Lambda の実行入口へ接続する環境 adapter であり、host-contract の意味論を変えない。

```text
公開登録 API
  = IServiceCollection.AddPrimitiveLambdaHost()  (host-aspnetcore-csharp の既存登録と併用。Amazon.Lambda.AspNetCoreServer.Hosting の
    HTTP API payload 2.0 event source を登録する)
  = Application は Storage Port の登録 (AddPrimitiveDynamoDbStorage 等)・認証 / 認可・IPersistenceScopeProvider を従来どおり登録する

実行環境判定
  = AWS_LAMBDA_RUNTIME_API が無い -> 起動失敗 (Kestrel 等の別入口で起動しない)
  = Lambda Runtime Interface Emulator (RIE) は AWS_LAMBDA_RUNTIME_API を与えるため local / emulator 検証に使える (§11)

入口 (event source)
  = HTTP API payload format 2.0 (API Gateway HTTP API と Lambda Function URL が共通に使う形式) のみ
  = event.version != "2.0" (REST API payload 1.0 / 直接 invoke の任意 JSON 等) -> 当該 invocation は 400 ProblemDetails を返し Runtime を実行しない
  = path / method / status code / body は App Editer.md §31 の HTTP 契約と同一
      POST /api/runtime/frame・GET /api/runtime/state・POST /api/runtime/persistence と既存 400 / 403 / 422 / ProblemDetails
  = API Gateway の stage 名・base path の扱いは Application の構成 (Host は payload の rawPath を HTTP 契約の path として扱う)

Load (INIT phase)
  = Lambda execution environment の初期化時に host-aspnetcore-csharp の Load (backend Plan 構築・state.initial_read) と §8 の検証を行う
  = Load reject / capability 不足 / Storage Port 未登録 -> INIT 失敗 (invocation を処理しない。理由を CloudWatch Logs へ出力し、
    接続情報・secret を含めない)
  = application.definition.json は deployment package 内の固定 path (既定: 実行 directory の application.definition.json。
    PrimitiveHost__DefinitionPath で変更可) から読む。S3 等からの動的取得をしない

Runtime Instance (instance_scope: execution_environment)
  = Runtime State は execution environment の process memory に置く transient state (§24 / §32)。Storage へ書き戻さない
  = 1 execution environment は同時に1 invocation のみ処理するため、同一 Instance の frame は直列 (host-contract を満たす)
  = 複数の execution environment が並行に存在し得る。各 environment は独立した既定 Instance を持ち、互いに同期しない
    (GET /api/runtime/state は応答した environment の Instance の状態)。cold start は Initial State から再 Load (API 再起動と同じ)
  = 単一 Instance の意味論が必要な Application は reserved concurrency 等を Application 構成で行う (§31 Runtime Instance の
    Application Responsibility。Host は concurrency を設定・推測しない)

認証 / 認可
  = host-aspnetcore-csharp と同じく Application が登録する ASP.NET Core の認証・認可 policy に従う
  = API Gateway authorizer / Function URL の AuthType 等の構成は Application の責務。Host は認可を緩める既定値を持たない

時間・制限
  = time は Instance Load からの経過秒 (monotonic、既存契約)。凍結 (freeze) 中の経過も含む
  = Lambda の timeout / payload 上限超過は Lambda service が応答する。Save 中の timeout で commit 有無が不明な場合は
    既存契約どおり failed として扱い、確認は Application の Load で行う (§31 Frontend Persistence Host)

外部依存 (external_dependencies、版は Registry に固定)
  = Amazon.Lambda.AspNetCoreServer.Hosting、Amazon.Lambda.RuntimeSupport (依存として取得)
```

## 5. DynamoDB Storage（storage-dynamodb-csharp）

### 5.1 Table 定義

Core 所有の Save Data Storage（App Editer.md §32 Runtime Save Data の論理 Model）を DynamoDB へ投影する。Table 名は Application が構成で与え、Library は Table を作成しない。Table 定義（key schema / attribute 型）は `common/storageLibrary/dynamodb/tables.json` を正本とし、Application の IaC / Deploy が参照できる形で Release Artifact に含める。

```text
current table (論理 registry.current)
  key schema = partition key "key" (S)            sort key なし
  attributes = uuid (S, UUID 文字列) / saveId (S, UUID 文字列) / key (S) / data (S, §5.2 の canonical JSON text)
log table (論理 logs.savedata)
  key schema = partition key "uuid" (S)
  attributes = uuid (S) / timestamptz (S, RFC 3339 UTC、小数秒 6 桁固定 "YYYY-MM-DDThh:mm:ss.ffffffZ")
rows table (Application Row、§5.4。必須。参照 row が無い Application では空でよい)
  key schema = partition key "t" (S, Application Table の Machine Identity) + sort key "r" (S, row uuid)

構成 (Application が環境変数で与える。secret を含めない)
  PrimitiveStorage__DynamoDb__CurrentTable / __LogTable / __RowsTable
  PrimitiveStorage__DynamoDb__ServiceUrl  (DynamoDB Local 等の endpoint。local / emulator 専用。未指定時は AWS の regional endpoint)
  region / 認証情報 = AWS SDK の既定 chain (Lambda では AWS_REGION と実行 role)。Library は access key を受け取らない

公開登録 API
  = IServiceCollection.AddPrimitiveDynamoDbStorage()  (ISaveDataStorage / IStateReader / StorageDescriptor を登録)
  = StorageDescriptor.Capabilities = [savedata.save_load, state.initial_read] (3 Table すべての構成が前提。§8)
  = 構成値の検証時点は Host Storage Library.md §5.3 と同じ Storage 生成時 (Issue #374)。3 Table 名のいずれかが不足、または
    ServiceUrl が http(s) URL でない場合は Storage を生成せず例外とし、不足した環境変数名を示す (設定値は含めない)
```

### 5.2 型写像

```text
data / value (JSON 値)
  = canonical JSON text を S 属性に格納する (DynamoDB の M / L / N へ分解しない)
    canonical = object key は UTF-16 code unit 順、数値は binary64 の最短 round-trip 表現、空白なし、文字列は JSON escape 最小形
  = load は格納 text を JSON として parse した値を返す (Host Storage Library.md §5.1 の型の同一性: key 順は意味に含めない、
    数値は binary64、text は code point 列)
  = 理由: DynamoDB N は 38 桁 10 進で binary64 と一致しない値域・表現を持ち、M / L は入れ子 32 段の制限を持つため (§12-5)
stored_key
  = 1..512 code point の text をそのまま partition key に使う (UTF-8 で最大 2048 byte = DynamoDB partition key 上限内)
  = 分割・正規化・大文字小文字の同一視をしない (storage-contract)
Application Row の値 (§5.4)
  = 列ごとに canonical JSON text の S 属性 (属性名 = column の Machine Identity)
```

### 5.3 操作・条件付き更新・transaction・冪等性

```text
savedata.save(stored_key, data)
  = TransactWriteItems 1回 (1 atomic 単位):
      Put    log table     { uuid: saveId, timestamptz }            ConditionExpression attribute_not_exists(uuid)
      Update current table key = stored_key
             SET saveId = :saveId, data = :data, uuid = if_not_exists(uuid, :newUuid)
             (新規 key -> 新 uuid、既存 key -> uuid 維持・saveId / data 更新。§31 Storage Operation と同一)
  = ClientRequestToken = saveId。AWS SDK の再試行は同じ token で行われ、DynamoDB の idempotency により 1 Request = 高々1 Save Event
    (Host Storage Library.md §5.1「Storage 固有の冪等性 token を使う場合も…」)。Library 自身は failed の save を再試行しない
  = 成功 -> ok / TransactionCanceled・ConditionalCheckFailed・Throttling (SDK 再試行後)・ValidationException・権限不足・
    Table 不在・通信失敗 -> failed (transaction のため Save Event も current も残らない)
  = 応答不明 (timeout 等で commit 有無が不明) -> failed。Host / Storage は確認・再試行をしない (Application が Load で確認)
savedata.load(stored_key)
  = GetItem (ConsistentRead = true) -> ok (value = data の parse 結果) / item なし -> not_found / 例外 -> failed
state.initial_read(addresses)
  = BatchGetItem (ConsistentRead = true) で (t, r) の row を point read し、各 address の column 属性を返す
  = UnprocessedKeys は同一呼出し内で読み切る (読取りのため副作用なし)。読み切れない -> failed
  = row なし / column 属性なし -> not_found (address 一覧)。Scan / Query / 範囲読取りをしない
Request Order / scope 分離
  = Host (host-aspnetcore-csharp) の Request Order・Scope 付与をそのまま受ける。Storage は stored key を不透明に扱い、
    key prefix による一覧・横断読取りを持たない (Scan を使わない)
```

### 5.4 Application Row（state.initial_read の入力）

```text
= backend Plan が参照する state / target address の Initial State を DynamoDB から読むための Core 固定の読取り投影
= item = { t: Application Table の Machine Identity, r: row uuid, <column Machine Identity>: canonical JSON text ... }
= 書込み (Seed 相当・業務データ) は Application の責務 (外部 Build / Application コード)。Library は rows table を書かない
= Application Table の CRUD API・Query・Index・業務 schema の DynamoDB 設計は本書の対象外 (table.crud 予約のまま、§12-6)
= 参照 row / column が rows table に無い -> state.initial_read は not_found -> Load reject (§31 Backend Runtime Host の既存規則。
    暗黙に空 State で開始しない)
```

### 5.5 Limit

```text
Registry の limits (Storage 固有。storage-contract の意味は変えない)
  max_data_bytes = 400 KB item 上限から key / uuid / saveId / 属性名を除いた canonical JSON text の UTF-8 byte 上限 (Library が定数で宣言)
  = 超過 save -> failed (diagnostics に limit 名と byte 数)。切り詰め・分割保存をしない
= Storage Conformance Vectors は全 adapter 共通であり、limit 超過 case を vectors に入れない (Storage 別期待値の禁止)。
  limit 超過は storage-dynamodb-csharp の adapter 固有 test で検証する
```

## 6. Capability

| Library | capability | 備考 |
|---|---|---|
| host-lambda-csharp | `runtime.http`、`runtime.in_process`、`persistence.host`、`persistence.endpoint`、`persistence.scope.named` | host-aspnetcore-csharp と同じ集合。`runtime.http` は HTTP API payload 2.0 経由で同じ HTTP 契約を提供する |
| storage-dynamodb-csharp | `savedata.save_load`、`state.initial_read` | host-aspnetcore-csharp の requires_storage を満たす。実行時集合は StorageDescriptor（§8） |

- `table.crud` は提供しない。新しい capability 名を追加しない。

## 7. Registry / External Composition

```yaml
host_library_registry:            # Host Storage Library.md §7 への追加
  - id: host-lambda-csharp
    language: csharp
    environment: aws-lambda
    language_runtime: dotnet       # Function / Runtime Library の environment
    instance_scope: execution_environment   # host-aspnetcore-csharp は process
    capabilities: [runtime.http, runtime.in_process, persistence.host, persistence.endpoint, persistence.scope.named]
    requires_storage: [savedata.save_load, state.initial_read]   # host-aspnetcore-csharp と同じ (起動時検証を共有)
    depends_on: [host-aspnetcore-csharp, storage-port-csharp]
    external_dependencies: { Amazon.Lambda.AspNetCoreServer.Hosting: "<固定版>" }
storage_library_registry:
  - id: storage-dynamodb-csharp
    role: adapter
    language: csharp
    storage: dynamodb
    capabilities: [savedata.save_load, state.initial_read]
    limits: { max_data_bytes: <定数> }
    depends_on: [storage-port-csharp]
    external_dependencies: { AWSSDK.DynamoDBv2: "<固定版>" }
external_compositions:            # Editor Build Target ではない (Editor Build は解決・出力しない)
  aws-lambda-dynamodb:
    frontend: { host: host-browser-typescript, persistence: remote, remote_context: backend }
    backend:  { host: host-lambda-csharp, storage: storage-dynamodb-csharp }
```

```text
Registry Validate (Host Storage Library.md §7 の規則に以下を加える)
  = environment ∈ { §17 Primitive Library Registry の許容値, aws-lambda }。aws-lambda は language csharp のみ・language_runtime dotnet
  = instance_scope ∈ { process, execution_environment }
  = Host -> Host 依存は同一 language・cycle なし・依存先も具体 adapter へ依存しないこと
  = Host -> Host 依存では依存元の requires_storage ⊇ 依存先の requires_storage (依存先の起動時検証を緩めない)
  = external_compositions は build_target_resolution と同じ整合規則 (Registry 存在・同一 Context の language 一致・remote_context の
    persistence.endpoint) を満たす。id は build_target_resolution の Build Target id と重複しない
  = limits の名前は既知のもののみ (max_data_bytes)

External Composition の意味
  = Registry に登録された「Editor 外 Build で使う Host / Storage の組合せ」。Editor の Build Target 一覧・Build Configuration・
    Build 出力は変更しない (AWS 専用 Editor Build Target を追加しない)
  = 外部 Build は Lock に composition の Library を含めることで選択する。Core は外部 Build を実行・検査しない。
    組合せの正しさは Registry Validate、実行時の不足は §8 の Host 起動時検証で reject する
```

## 8. Capability 検証（Host 起動時）

Editor Build を経由しない外部 Build では Build Validation の capability 検証（Host Storage Library.md §8）が実行されないため、host-lambda-csharp は INIT 時に Application Definition から必要集合を同じ規則で導出して検証する。

```text
導出 (Host Storage Library.md §8 と同じ規則。backend Context のみ)
  backend Context に Binding がある                      -> runtime.http / runtime.in_process (Host が提供)
  backend Context に Save / Load Binding がある           -> persistence.host -> Storage に savedata.save_load
  backend Plan が state / target address を参照する       -> Storage に state.initial_read
  frontend が remote persistence を使う                   -> persistence.endpoint (Host が提供)
  named Persistence Scope                                 -> 実行時 (IPersistenceScopeProvider の登録有無。既存 403 契約)
検証
  = 必要集合 ⊄ (Host capabilities ∪ 登録済み StorageDescriptor.Capabilities) -> INIT 失敗
    (message: "host capability unavailable" + context / capability / library。既存 message と同じ語彙)
  = Storage Port 未登録 / StorageDescriptor.Storage が Registry に無い -> INIT 失敗
  = 構成値 (3 Table 名) 不足・DescribeTable で Table 不在 / key schema 不一致 -> INIT 失敗 (Table を作成しない)
  = Definition の parse / Load Validate 失敗 -> INIT 失敗 (§31 Load Validate と同じ規則)
```

## 9. Library Release / Lock への接続

```text
Library Release Registry (Library Release.md §4) へ登録
  host-lambda-csharp       kind host     implements host-contract     depends_on host-aspnetcore-csharp ^1.0.0、storage-port-csharp ^1.0.0
  storage-dynamodb-csharp  kind storage  implements storage-contract  depends_on storage-port-csharp ^1.0.0
  初版 1.0.0。external_dependencies (固定版) は library.json に記録する
担当 Bundle (Issue #375。id 集合の一致検証 (Library Release.md §4 Registry Validate) は緩和しない)
  library.storage-dynamodb-csharp              = storage-dynamodb-csharp の登録と、その Release conformance runner
  library.host-lambda-csharp                   = host-lambda-csharp の登録と、その Release conformance runner
  library.aws-lambda-dynamodb-release-fixture  = 両 Library の Ledger 追加 (公開)、外部 Build fixture、手順書、その検証
  = Ledger に無い version は公開しない (Library Release.md §8)。登録だけでは GitHub Release を作成しない
Release Verification (Library Release.md §8)
  = storage-contract の runner に DynamoDB Local (service container) を加え、storage-dynamodb-csharp で Storage Conformance Vectors 全件
  = host-contract の runner に Lambda RIE + DynamoDB Local の組合せを加える (§11)
  = 未実行 runner は fail (成功に数えない)
Editor 同梱
  = Editor Build はこれらを統合しない (External Composition のため)。Release Artifact は他 Library と同じく Core Resource から決定的に生成する
```

## 10. 外部 Build fixture / 手順

```text
fixture (tools/primitive-app-editor/aws-lambda-dynamodb-fixture/。test 専用、Library Release に含めない)
  = application.definition.json : 既存 fixture project の Editor Build 出力を commit し、drift test (Core の Build Projection で再生成して
                                  一致) で同一性を保つ。外部 Build は project.sqlite / Editor を参照しない
  = library.lock.json           : aws-lambda-dynamodb composition の Library と依存・Contract を固定版で列挙
  = backend project              : library-fetch で取得した source を組み込む Lambda project (Application 領域は Storage / Host の登録と
                                  認可 policy のみ。Execution Plan / Merge / Storage 操作を手書きしない)
  = frontend                     : host-browser-typescript + renderer-react の静的 build。remote persistence の base URL は構成値
  = tables.json に従う Table 作成 script (DynamoDB Local / 実 AWS 共通。fixture 専用)
workflow (GitHub Actions、fixture の CI)
  = Editor を起動せずに library-fetch -> dotnet publish (provided.al2023, self-contained) -> RIE container + DynamoDB Local で
    Host Conformance Vectors と frame / persistence の E2E を実行
  = 手順書 (fixture の README) は Application Repository が自身の workflow / IaC へ写す手順として提供する。Core は Application の
    workflow・IaC を所有しない (Library Release.md §7.2 外部 Build との境界)
project.sqlite の扱い
  = Application Repository の project.sqlite は設計入力。必要な定義の application.definition.json への変換は Application 側の外部 Build が行う
  = 稼働 Application (Lambda / DynamoDB) は project.sqlite / Editor へ接続しない
```

## 11. Bundle / Verification

| Bundle | 内容 | 依存 |
|---|---|---|
| `library.storage-dynamodb-csharp` | §5 adapter・tables.json・§5.5 limit・§7 Registry 追加（storage）、§9 `storage-dynamodb-csharp` の Release Registry 登録・Release runner、DynamoDB Local での Storage vectors | `library.host-storage-contract` |
| `library.host-lambda-csharp` | §4 Lambda Host・§7 Registry 追加（host / 環境値 / External Composition）・§8 INIT 時検証、§9 `host-lambda-csharp` の Release Registry 登録・Release runner、RIE での Host vectors（reference adapter / DynamoDB adapter） | `library.storage-dynamodb-csharp`、`library.host-aspnetcore-csharp` |
| `library.aws-lambda-dynamodb-release-fixture` | §9 Ledger 追加（公開）、§10 外部 Build fixture と手順、Editor 停止状態での外部 Build → 実行 E2E（emulator） | `library.host-lambda-csharp`、`library.host-storage-build-integration`、`library.release-distribution` |
| `library.aws-lambda-dynamodb-real-environment` | 許可された実 AWS 検証環境で fixture を Deploy し、Host / Storage vectors と frontend → Lambda → DynamoDB の E2E を実行・後片付け | `library.aws-lambda-dynamodb-release-fixture` |

### 検証契約

```text
library.storage-dynamodb-csharp
  = Storage Conformance Vectors を DynamoDB Local (GitHub Actions service container) で全件通過。DynamoDB Local 不在は未実行 (成功に数えない)
  = adapter 固有 test: canonical JSON round trip (数値境界 / Unicode / 入れ子)、stored_key 512 code point (4 byte 文字含む)、
    max_data_bytes 超過 -> failed かつ Storage 不変、ClientRequestToken による SDK 再試行で Save Event が1件、
    Table 不在 / 権限不足 (DynamoDB Local では Table 不在で代替し、権限不足は実 AWS で検証) / 通信失敗 -> failed、diagnostics に secret なし、
    Table 構成値不足で Storage 生成時に失敗すること (§5.1)、Scan / Query を呼ばないこと
  = Release Registry Validate (id 集合の一致 / kind / depends_on / external_dependencies) と、Release dry run での DynamoDB runner の成功。
    Ledger は変更しない
library.host-lambda-csharp
  = Host Conformance Vectors (§31 Persistence Host Conformance Vectors + Host Storage Library.md §4 の追加 case) を Lambda RIE 上で
    reference adapter と storage-dynamodb-csharp (DynamoDB Local) の両方で通過し、Result と Storage 状態が host-aspnetcore-csharp の結果と一致
  = HTTP 契約 (frame / state / persistence、400 / 403 / 422) を payload 2.0 event で検証。payload 1.0 / 任意 JSON -> 400、Runtime 不変
  = INIT 失敗: AWS_LAMBDA_RUNTIME_API 不在 / Storage 未登録 / capability 不足 (state.initial_read を宣言しない test adapter) / Table 不在・
    key schema 不一致 / 参照 row 不在 / Definition 不正
  = 2 execution environment で Instance が独立し、cold start で Initial State から再 Load されること
  = Release Registry Validate (id 集合の一致 / kind / depends_on / external_dependencies) と、Release dry run での Lambda runner の成功。
    Ledger は変更しない
library.aws-lambda-dynamodb-release-fixture
  = Ledger Validate (両 Library の sha256 = 現在 source から生成した Artifact) と、両 Library を公開対象に含む Release dry run の成功
    (DynamoDB / Lambda runner を含む。未実行は fail)
  = Editor を起動せず GitHub Actions 上で library-fetch -> publish -> RIE + DynamoDB Local で frame (依存 Chain・Target Merge) と
    Save -> Load・環境再起動後の Load 保持を実行し、同じ Definition / Initial State / Frame Input の Editor Runtime 結果と一致
  = definition drift test、既存 PostgreSQL Web Application Output・Build / Deploy E2E が回帰しないこと
library.aws-lambda-dynamodb-real-environment
  = Owner が許可した AWS 検証環境 (account / region / GitHub OIDC role / 費用上限 / 後片付け方針) でのみ実行する
  = 実 Lambda (Function URL または HTTP API) + 実 DynamoDB で Host / Storage vectors と frontend 経由の Save -> Load、named scope 分離、
    IAM 権限不足時の failed を実行し、作成した resource を削除する
  = 検証環境が提供されていない -> 実行しない (未実行を成功としない)。roadmap には remaining として「実 AWS 検証環境未提供」を記録し、
    Owner へ必要な権限・構成を報告する
共通
  = evidence に local / CI (emulator: RIE・DynamoDB Local) / 実 AWS の結果を区別して記録する。emulator の成功を実 AWS の成功として扱わない
```

## 12. Decisions

1. **AWS 専用 Editor Build Target を追加せず、External Composition として Registry に登録する**（§7）。Issue #309 は Editor 内 AWS 操作・AWS 専用 Build Target を追加しないことを求め、Host Storage Library.md §7 は Host / Storage の組合せを Registry で決めることを求める。両立のため、組合せの正本は Registry（External Composition）に置き、選択は Application の Lock、検証は Registry Validate と Host 起動時検証（§8）で行う。Editor Build の Build Target 一覧と出力は変更しない。
2. **Lambda backend の言語は csharp とする**。比較: (a) csharp — primitive-csharp / runtime-csharp / storage-port-csharp / host-aspnetcore-csharp を再利用でき、HTTP 契約・認可・Persistence Scope を含む Host 実装を複製しない。(b) typescript (Node.js) — runtime-typescript は再利用できるが、typescript の Storage Port と server-side Host（HTTP 契約・Persistence endpoint・Scope）を新規に定義・実装する必要があり Host 実装を二重化する。(a) を採用し、(b) は Node.js 環境の実利用要件が生じた時点で別 Issue とする。
3. **host-lambda-csharp は host-aspnetcore-csharp を拡張する環境 adapter とする**（§2 / §4）。Amazon.Lambda.AspNetCoreServer.Hosting により同じ ASP.NET Core pipeline を payload 2.0 から駆動し、frame / persistence / Scope / 認可の実装を 1 つに保つ。そのため Host -> 同一 language の汎用 Host への依存を Host Storage Library.md §2 に追加する。Lambda 外で Kestrel に fallback する同 package の既定挙動は禁止し、実行環境判定で起動失敗とする。
4. **Lambda runtime は provided.al2023 + self-contained publish とし、.NET target は C# Library の検証 target（現行 net8.0）に揃える**。managed .NET runtime の提供・廃止時期に Library を結び付けず、target framework の更新は全 C# Library（生成 API を含む）に共通する判断として別 Issue で扱う（.NET 8 の support 期限を踏まえた更新は Owner 判断事項として PR に記録する）。
5. **JSON 値は canonical JSON text の S 属性で保持する**（§5.2）。DynamoDB の N（38 桁 10 進）と binary64、M / L の入れ子制限との差によって storage-contract の型同一性が崩れることを避ける。DynamoDB 上での部分 query 性は失うが、storage-contract は point 操作のみであり影響しない。
6. **state.initial_read は Core 固定の Application Row 投影（rows table）の point read とし、書込みと Application Table CRUD は対象外とする**（§5.4）。Application の DynamoDB 業務 schema 設計を Core に持ち込まず、Initial State の読取りだけを共通契約で満たす。rows table は常に必須とし、capability を条件付きにしない（host-aspnetcore-csharp と同じ requires_storage で起動時検証を共有する）。参照 row 不在は既存の Load reject とする（空 State での暗黙開始をしない）。
7. **save は TransactWriteItems 1 回 + ClientRequestToken = saveId**（§5.3）。atomic（Save Event と current の同時 commit / 同時不在）と uuid 維持を条件式で保証し、SDK の自動再試行を idempotency token で 1 Request = 高々1 Save Event に抑える。Library / Host は failed を再試行しない。
8. **Runtime Instance は execution environment 単位とし、registry の instance_scope で明示する**（§4 / §7）。Lambda の並行実行で既定 Instance が複数になる差を暗黙にせず、単一 Instance が必要な場合の concurrency 構成を Application Responsibility とする。
9. **実 AWS 検証は独立 Bundle とし、許可された検証環境が無い場合は未実行として残す**（§11）。emulator（RIE / DynamoDB Local）の結果と実 AWS の結果を区別し、費用・権限を伴う実行を Owner の許可範囲に限定する。
