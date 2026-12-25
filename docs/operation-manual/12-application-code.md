# 12. Application コード制作 (Application Code / Function Declaration / unique・array / 依存宣言 / 認証)

[← 索引](README.md)

Editor の GUI で作る Authoring Data (Registry / Raw Data / Binding) だけでは表現できない Application 固有の処理・画面・依存・認証は、Working Directory に置く **手書きの Application コード** として制作し、Build が生成コードと統合します。本章はその制作手順をまとめます。生成物の起動手順は [B-10](08-build-deploy.md#b-10-生成物の実行-editor-外) を参照してください。

| 本章の前提 | 内容 |
| --- | --- |
| 仕様の正本 | DOC `App Editer.md` §31 Application Code Integration, §31 Application Dependency Declaration, §30 Function Definition Declaration, §8 Unique, §8 Array, §39 Application Code Boundary。本章は仕様の権威を持たない。 |
| 確認状況の表記 | 本章の多くは実機 GUI ではなく、実装の自動テスト (単体テスト・生成コード契約テスト・Deploy E2E) で確認した内容です。その記述は **【契約テスト】** と表記します (表記の定義は [README](README.md#位置づけ-必ず読むこと))。実機 GUI のスクリーンショットはありません。 |
| ファイルの作成・編集 | Application コードは Code OSS 標準の Explorer / Code Editor で作成・編集する。App Explorer にはファイル作成の操作は無い (現行契約どおり。DOC `App Editer.md` §39 Application Code Boundary)。 |
| 対象 Build Target | `PostgreSQL Web Application Output` (ASP.NET Core API + Next.js UI / PostgreSQL) |

略記: **DOC** = `docs/primitive-app-editor/`、**SRC** = `src/vs/workbench/contrib/primitiveAppEditor/`、**WD** = Project の Working Directory (Project フォルダ)、**Output** = Build の Output Path (既定 `build/output/`)。

---

## C-01 Application Code Integration

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | WD の手書きコード (`functions/` / `scripts/` / `config/`) を Build で Output に統合する。生成ファイルを編集せずに、C# API へ Application Function / 独自 API / service を、Next.js UI へ画面 / Renderer component を追加する。 |
| UI配置 | ファイルの作成は Code OSS 標準 Explorer。統合対象の選択は Build / Export Configuration の Functions / Scripts / Config のチェックボックス ([B-02](08-build-deploy.md#b-02-include--exclude))。 |
| 操作前提条件 | `Project: Ready` |
| 確認状況 | 【契約テスト】配置規則・衝突 reject・拡張点・再 Export (SRC `test/common/applicationCodeIntegration.test.ts`)。生成物の dotnet build / next build と API 呼び出しは Bundle `build.application-code-integration` の evidence。衝突 reject の文言は Step 6 再検証の GUI 再現で確認済 ([evidence p02](../verification/step6-reverification-51165eb/triage/evidence/screenshots/p02-probe-package-json-validation.png))。 |

### 配置規則 (WD → Output)

| WD のパス | Include | Output のパス | 扱い |
| --- | --- | --- | --- |
| `functions/ui/<rest>` | Functions | `ui/<rest>` | Next.js UI project に含まれる (`.cs` でもこちらが優先) |
| `functions/<rest>.cs` | Functions | `api/Application/<rest>.cs` | C# API project の compile 対象 |
| `functions/` のその他 (例 `functions/linear.ts`、`*.function.json`) | Functions | `application/functions/<rest>` | copy のみ |
| `scripts/<rest>` | Scripts | `application/scripts/<rest>` | copy のみ |
| `config/<rest>` | Config | `application/config/<rest>` | copy のみ |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Explorer で WD に上表のパスでファイルを作る。2. Build / Export Configuration で対象ファイルが `Included` であることを確認する (Exclude したファイルは Output に入らない)。3. Validation が `Valid.` なら `Build / Export / Scaffold` ([B-05](08-build-deploy.md#b-05-export))。 |
| 操作結果・状態変化 | 【契約テスト】Include したファイルは上表の Output パスへ copy される。WD のファイルは変更されない。WD を編集して再 Export すると Output の copy が更新される (再 Export で手書きコードは失われない)。 |
| 操作上の制約 | `build/` 配下 (生成物) を直接編集する制作は前提にしない。修正は必ず WD 側で行い再 Export する。【設計】生成 Dockerfile は API image に `api/` と `application.definition.json` のみ、UI image に `ui/` のみを入れるため、`application/` 配下 (scripts / config の copy) はコンテナ内に入らない (SRC `common/deployProjection.ts`)。 |

### 生成ファイルとの衝突 (Build Validation reject)

Output パスが生成ファイル (大文字小文字を区別せず比較) または Deploy Scaffold のファイル名と同じになる Application コードは Build Validation で reject され、Export できません。生成ファイルは上書きされません。

| 例 (WD) | 衝突する生成ファイル |
| --- | --- |
| `functions/ui/app/page.tsx` (`functions/ui/APP/Page.tsx` も同じ) | `ui/app/page.tsx` |
| `functions/ui/lib/api.ts` / `functions/ui/lib/application.ts` | `ui/lib/api.ts` / `ui/lib/application.ts` |
| `functions/ui/package.json` | `ui/package.json` (依存の追加は [C-04](#c-04-application-dependency-declaration) で宣言する) |
| `functions/ui/Dockerfile` (Deploy Template 選択時) | `ui/Dockerfile` |

表示: `Application code '<WD パス>' maps to '<Output パス>', which collides with the generated file '<生成ファイル>'`。2 つの WD ファイルが同じ Output パスになる場合は `Application code '<a>' and '<b>' map to the same output path '<path>'`。

### 拡張点 (生成コードの公開 Contract)

| 対象 | 拡張点 | 書き方 |
| --- | --- | --- |
| C# API | `IApplicationFunction` | `string Executor { get; }` と `Task<JsonElement> InvokeAsync(FunctionInvocation invocation, CancellationToken cancellation)` を実装する。API は全実装を登録し、Function Binding の function の executor 名で解決する。`POST /api/functions/<Function Binding UUID>` が呼び出す。 |
| C# API | `IApplicationModule` | `ConfigureServices(IServiceCollection, IConfiguration)` (service 登録。`builder.Build()` の前に呼ばれる) と `MapEndpoints(IEndpointRouteBuilder)` (独自 endpoint の追加) を必要な方だけ実装する。public な引数なし constructor が必要。生成 `Program.cs` が起動時に assembly を走査し、型の FullName 順に呼ぶ。 |
| C# API (`migrate`) | `IApplicationModule.CheckMigrationAsync` | 省略可能。`migrate --plan` / `--apply` が、未適用の Schema Release を適用する前に呼ぶ。`ApplicationMigrationContext` の `Connection` / `Transaction` (検査中は読み取り専用) で競合を調べ、reject する理由の一覧を返す (空 = 競合なし)。理由または例外があると migrate は非0終了し、DB は変わらない。理由はそのまま表示されるため、値・秘密情報を含めない。transaction を終了しない。service は登録されていないため、必要なものは `Configuration` から自分で作る。 |
| Next.js UI | `functions/ui/app/<route>/page.tsx` | App Router の画面になる。静的 route は生成トップページ (`/`) にリンク一覧として表示される (動的 `[x]`・private `_x`・parallel `@x` の route は一覧に出ない。route group `(x)` は除いて表示)。 |
| Next.js UI | `functions/ui/application/renderers.tsx` (または `.ts`) | `export const rendererComponents` (Renderer の executor → component) を登録すると、生成 UI の既定 component より優先して使われる。未登録の executor は汎用の JSON 表示。 |

C# の型は namespace `PrimitiveApplication.Api` にあります。例 (【契約テスト】のサンプル WD):

```csharp
// functions/Inventory/InventoryModule.cs -> api/Application/Inventory/InventoryModule.cs
using PrimitiveApplication.Api;

namespace Sample.Inventory;

public sealed class InventoryClock
{
	public string Now() => "application-clock";
}

public sealed class InventoryModule : IApplicationModule
{
	public void ConfigureServices(IServiceCollection services, IConfiguration configuration) => services.AddSingleton<InventoryClock>();

	public void MapEndpoints(IEndpointRouteBuilder endpoints) =>
		endpoints.MapGet("/api/application/inventory", (InventoryClock clock) => Results.Ok(new { module = "inventory", clock = clock.Now() }));
}
```

```csharp
// functions/Inventory/LinearFunction.cs: executor 'Linear' の Function Binding を Application が処理する
using System.Text.Json;
using PrimitiveApplication.Api;

namespace Sample.Inventory;

public sealed class LinearFunction : IApplicationFunction
{
	public string Executor => "Linear";

	public Task<JsonElement> InvokeAsync(FunctionInvocation invocation, CancellationToken cancellation) =>
		Task.FromResult(JsonSerializer.SerializeToElement(new { handledBy = "application", input = invocation.Input }));
}
```

```tsx
// functions/ui/application/renderers.tsx -> ui/application/renderers.tsx
import type { RendererComponent } from '../lib/renderers';

export const rendererComponents: Record<string, RendererComponent> = {
	Gauge: ({ values }) => <meter value={Number(values['value'] ?? 0)} />,
};
```

| 項目 | 内容 |
| --- | --- |
| 他機能との関係 | [B-02](08-build-deploy.md#b-02-include--exclude) (Include)、[B-04](08-build-deploy.md#b-04-build-validation) (Validation)、[C-02](#c-02-function-definition-declaration) (Function の登録)、[C-04](#c-04-application-dependency-declaration) (依存)、[C-05](#c-05-生成-endpoint-の保護-認証認可--cors) (認証)。 |
| 設計資料 | DOC `App Editer.md` §31 Application Code Integration, §39 Application Code Boundary |
| 実装 | SRC `common/webProgramProjection.ts` (`mapApplicationCodePath`, `rejectApplicationCodeCollisions`), `common/buildExportWriter.ts`, `test/common/applicationCodeIntegration.test.ts` |

---

## C-02 Function Definition Declaration

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Function (function_registry の entry) を登録する。Function は GUI では新規作成せず、WD の Declaration ファイル `functions/**/*.function.json` を Function Scan が登録する。登録した Function は Function Binding の候補になる ([F-02](05-function-binding-graph.md#f-02-function-binding-の作成))。 |
| UI配置 | ファイルの作成は Code OSS 標準 Explorer。登録結果は Side Bar `Functions` > `Function Registry`、診断は Bottom Panel `Build Log`。 |
| 操作前提条件 | `Project: Ready`。executor は Code の Function Primitive Catalog に実装されている名前 (例 `Linear` / `Save` / `Load`) であること。 |
| 確認状況 | 【契約テスト】登録・更新・reject・再 Open (SRC `test/node/functionDeclarationScan.test.ts`、`test/common/functionProgramScan.test.ts`)。実機 GUI は未確認。 |

例 `functions/speed.function.json` (【契約テスト】で登録を確認した Declaration):

```json
{
	"name": "speed",
	"label": "Speed",
	"executor": "Linear",
	"input": [{ "name": "x", "kind": "double" }],
	"constructor": [{ "name": "subtract_b", "kind": "bool" }],
	"parameters": [{ "name": "a", "kind": "double", "default": 1 }, { "name": "b", "kind": "double", "default": 0 }],
	"output": { "kind": "double" }
}
```

| 入力項目 | 内容 |
| --- | --- |
| `name` | 必須。空でない text |
| `label` | 任意。text |
| `executor` | 必須。Code Primitive の executor 名 |
| `input` / `constructor` / `parameters` / `output` | function_registry の契約 (DOC `App Editer.md` §14) どおり。executor の Code Primitive の契約と一致すること |
| その他のキー | 不可 (`uuid` / `index` / `source` / `created_at` も書かない。Registry が持つ) |

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. Explorer で `functions/` 配下に `<名前>.function.json` を作り保存する (サブフォルダ可)。2. Bottom Panel `Build Log` に `Function Scan: N function(s) registered, M updated.` が出ることを確認する。3. `Functions` > `Function Registry` に表示され、Bindings `+` の候補に出る。 |
| 操作結果・状態変化 | 【契約テスト】Scan は Project Open 時と、`functions/` の変更検知時 (約 300 ms 後) に動く。Identity は「Declaration のパス (`function_registry.source`) + `name`」: 同じパスと name の entry があれば UUID を保持して内容を更新、無ければ新しい UUID で登録する。Declaration ファイルには何も書き戻さない。 |
| reject | 不正な Declaration は登録・更新されず、`Build Log` に Warning `Function Declaration rejected: <理由>` が出る (Project は `Ready` のまま)。理由の例: `<path>: Declaration is not JSON (...)`、`<path>: name is required non-empty text`、`<path>: executor is required non-empty text`、未知のキー、executor が Code に無い (Missing executor)、Code Primitive の契約と不一致、同じパスで同じ name が重複 (`function '<name>' is declared more than once for the same path`)。 |
| 新規作成直後の空ファイル | 【契約テスト】Project を開いた後に新しく作った 0 byte の `*.function.json` は、Warning ではなく Info `Function Declaration is empty and not registered yet: <path>` を 1 回だけ `Build Log` に出す (登録はしない)。内容を保存すると通常どおり登録または reject される。Project Open 時から空のファイル、空白だけの内容、途中まで書いた JSON、一度内容を書いた後に空にしたファイル、同じパスの entry が function_registry にあるファイルは、従来どおり Warning になる。 |
| 操作上の制約 | `name` を変更すると別の Function として新規登録され、旧 entry は残る (Declaration に対応しない既存 entry は削除されない)。`*.function.json` 以外の `functions/` のファイル (C# コード等) は登録対象にならない。Function の振る舞いを Application が実装する場合は [C-01](#c-01-application-code-integration) の `IApplicationFunction`。 |
| 他機能との関係 | [R-09](02-registry.md#r-09-function-定義-function_registry)、[F-02](05-function-binding-graph.md#f-02-function-binding-の作成)、[N-06](09-internal-features.md#n-06-function-scan--function-primitive)。 |
| 設計資料 | DOC `App Editer.md` §30 Function Definition Declaration, §14 function_registry |
| 実装 | SRC `common/functionProgramScan.ts` (`parseFunctionDeclaration`), `common/registryService.ts` (`registerFunctionDeclarations`), `browser/primitiveAppEditorService.ts` |

---

## C-03 unique / array 列

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Table の列に「値の重複禁止 (`unique`)」と「値のリスト (`kind: array`)」を定義し、Raw Data と生成 API でその制約を守る。 |
| UI配置 | Registry Editor Tab の Add Column、Column の Inspector (`Element kind` / `Unique`)、Raw Data 行の Inspector (array editor)、Data Grid |
| 操作前提条件 | Table が作成済み ([R-02](02-registry.md#r-02-table-の新規作成)) |
| 確認状況 | 【契約テスト】Editor 側は SRC `test/node/columnUniqueArrayUi.test.ts` / `test/browser/primitiveAppEditorInspectorProperties.test.ts`、生成 API 側は Deploy E2E と生成コード契約テスト ([B-10](08-build-deploy.md#b-10-生成物の実行-editor-外) の run)。実機 GUI は未確認。 |

| 操作 | 手順と表示 |
| --- | --- |
| array 列の追加 | Registry Editor Tab の Add Column → `Add Column: select the kind` で `array` → `Add Column: select the kind of the array elements` で要素の kind (`uuid` / `text` / `int` / `double` / `bool` / `date` / `timestamp` / `enum`) → `enum` の場合 `Add Column: select the enum`。列一覧の説明は `array of int` / `array of enum <enum>`。 |
| unique の設定 | Column を選択 → Inspector の `Unique` をオン → Save。列一覧の説明に `unique` が付く。 |
| Inspector の検証 | `A json or array column cannot be unique.` / `An array column needs an element kind.` / `Only an array column has an element kind.` / `Select the enum the values are taken from.` (Save 不可)。既存 Raw Data に重複がある状態で unique をオンにすると Registry Service が拒否する (`table '<t>' column '<c>' cannot be unique: <値> is held by N rows`)。 |
| array の値の編集 | 行を選択 → Inspector の array editor で要素ごとに入力。ボタン `Add <列> element` / `Move <列> element N up` / `Move <列> element N down` / `Remove <列> element N`。要素の誤りは `Element N: <理由>`。要素が無い場合は not null 列なら `[]`、それ以外は値なし (absent)。Data Grid には `[3, 1]` のように要素の表示 label の一覧が出る (編集は Inspector)。 |
| unique の値の検証 | 他の行と同じ値を入力すると `Another row already has this value (unique).` が出て Save 不可 (行の編集・Add Row とも)。値なし (null) は重複とみなさない。 |

| 生成物での扱い | 内容 |
| --- | --- |
| PostgreSQL | array 列は `<要素型>[]`、unique 列は UNIQUE 制約 |
| API の検証 | 【契約テスト】要素の null・別 kind の要素・enum の値以外・入れ子の配列・配列でない値は 400 (`application/problem+json`、`errors.<列>`)。空配列 `[]` は値として受け付ける。 |
| API の unique 違反 | 【契約テスト】POST / PUT で重複値は 409 (`application/problem+json`、`errors.<列>`)。null への更新は重複にならない (204)。 |
| API の応答 | array は JSON 配列で返る (timestamp 要素は UTC `Z`)。 |

| 項目 | 内容 |
| --- | --- |
| 操作上の制約 | `json` / `array` 列は unique にできない。array の要素に array / json は使えない。 |
| 設計資料 | DOC `App Editer.md` §8 Array, §8 Unique / `Editor UI.md` §6 Inline Validation |
| 実装 | SRC `common/registryDefinitionProperty.ts`, `common/editorControls.ts`, `common/inspectorProperty.ts`, `browser/primitiveAppEditorInspectorProperties.ts`, `common/registryEditor.ts` |

---

## C-04 Application Dependency Declaration

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | Application コードが使う外部 package (C# API: NuGet / Next.js UI: npm) を宣言し、Build が検証して生成 project file / `package.json` に統合する。 |
| UI配置 | 宣言ファイルの作成は Code OSS 標準 Explorer。選択は Build / Export Configuration の Config、統合結果は同画面の `Dependencies` 一覧。 |
| 操作前提条件 | `Project: Ready` |
| 確認状況 | 【契約テスト】schema / version / 名前 / 生成依存との衝突 / 投影 (SRC `test/common/applicationDependencies.test.ts`)。宣言した依存を含む Docker image build (Deploy E2E) は未実行 (Bundle `build.application-dependency-declaration` の evidence では dotnet build / npm install で解決を確認)。実機 GUI は未確認。 |

例 `config/application.dependencies.json` (このパスのファイルだけが宣言として扱われる):

```json
{
	"nuget": { "Humanizer.Core": "2.14.1" },
	"npm": {
		"dependencies": { "left-pad": "1.3.0" },
		"devDependencies": {}
	}
}
```

| 項目 | 内容 |
| --- | --- |
| 操作手順 | 1. WD に `config/application.dependencies.json` を作る。2. Build / Export Configuration の Config で同ファイルを `Included` にする。3. `Dependencies` 一覧に `nuget · Humanizer.Core 2.14.1 · declared`、`npm · dependencies · left-pad 1.3.0 · declared` のように宣言分が生成依存 (`generated`) の後に並ぶことを確認する。4. Export。 |
| 入力規則 | top-level キーは `nuget` / `npm` のみ、`npm` のキーは `dependencies` / `devDependencies` のみ (各キーは省略可)。version は exact のみ (NuGet `MAJOR.MINOR.PATCH[.REVISION][-prerelease]`、npm `MAJOR.MINOR.PATCH[-prerelease][+build]`)。範囲 (`^` `~` `*` `x` `>` `<` `=` `\|\|`)、NuGet の区間表記、tag (`latest` 等)、URL / git / file / workspace 参照は不可。 |
| 操作結果・状態変化 | NuGet は `<PackageReference Include="<id>" Version="[<version>]" />` (区間表記で 1 点に固定) として C# project に、npm は宣言どおりの version で `ui/package.json` に追加される。宣言ファイル自体も config として `application/config/` へ copy される。 |
| 未選択時 | ファイルがあっても Config で Exclude していると統合されず、`The dependency declaration (config/application.dependencies.json) is not selected.` と表示される。 |
| reject | Build Configuration Validate のエラーになり Export できない。表示は `config/application.dependencies.json: key '<key>': <理由>`。例: `duplicate JSON key`、`unknown key (allowed: ...)`、`version '^1.0.0' is a version range; only an exact version (...) is accepted`、NuGet の大文字小文字違いの重複、npm の `dependencies` と `devDependencies` の両方に同名、生成依存と同名 (`'<name>' is a generated dependency; remove it from the declaration`)。 |
| 生成依存 (宣言不可) | NuGet `Npgsql` / npm `next`, `react`, `react-dom`, `@types/node`, `@types/react`, `typescript` (version 変更も不可)。 |
| 操作上の制約 | Build は registry に接続しない。存在しない package / version は Build では検出されず、Docker image build (`docker compose build`) 等の restore / install で失敗する。private feed の設定、lock file の生成は対象外。 |
| 設計資料 | DOC `App Editer.md` §31 Application Dependency Declaration / `Editor UI.md` §13 Export / Build Configuration |
| 実装 | SRC `common/applicationDependencies.ts`, `common/buildValidation.ts`, `common/buildExportConfiguration.ts` (`dependencySurfaceNodes`), `common/webProgramProjection.ts` |

---

## C-05 生成 endpoint の保護 (認証・認可 / CORS)

| 項目 | 内容 |
| --- | --- |
| 目的・責務 | 生成 API の endpoint (`/api/definition`、`/api/tables/...`、`/api/functions/...`) と Application の endpoint を、Application が選んだ認証・認可で保護する。認証方式・権限は Application の責務で、Core は方式を選ばず設定も検証しない。 |
| UI配置 | なし (C# の Application コード。[C-01](#c-01-application-code-integration) の `IApplicationModule`) |
| 確認状況 | 【契約テスト】生成コード契約テスト `tools/primitive-app-editor/e2e/contract.ts` (CI `Deploy E2E` で実行。下記の run ですべて PASS)。 |

| 生成コードの契約 | 内容 |
| --- | --- |
| 既定 (何も登録しない) | 生成 endpoint は認証を要求しない (誰でも全列を読み書きできる)。**公開する Application では必ず保護を登録すること。** |
| 登録のタイミング | `IApplicationModule.ConfigureServices` は `builder.Build()` の前に呼ばれる。ここで認証 scheme と Authorization FallbackPolicy を登録する。 |
| 適用範囲 | 生成 endpoint は自身で `AllowAnonymous` / 認可 metadata を付けないため、FallbackPolicy は生成 endpoint と Application endpoint の両方に適用される。匿名にしたい Application endpoint (ログイン等) には Application 側で `.AllowAnonymous()` を付ける。 |
| middleware 順序 | CORS → 認証 → 認可 → endpoint。CORS preflight (`OPTIONS`) は認可より前に CORS が応答する (204)。 |
| CORS の許可 origin | 設定 `Ui:Origin`、未設定時は `http://localhost:3000`。【設計】生成 compose は設定しないため、UI を別の origin で公開する場合は API の環境変数 `Ui__Origin` を利用者が compose に追加する (ASP.NET Core の設定規則。実行は未確認)。 |

例 (契約テストの Module。framework 同梱の BearerToken を使うため追加 package 不要):

```csharp
// functions/ContractAuthModule.cs -> api/Application/ContractAuthModule.cs
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Authorization;

namespace PrimitiveApplication.Api.Application;

public sealed class ContractAuthModule : IApplicationModule
{
	public void ConfigureServices(IServiceCollection services, IConfiguration configuration)
	{
		services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme).AddBearerToken();
		services.AddAuthorization(options => options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
	}

	public void MapEndpoints(IEndpointRouteBuilder endpoints)
	{
		// 例示用: 誰にでも token を発行する。実際の Application では資格情報を検証すること。
		endpoints.MapPost("/api/application/token", () => Results.SignIn(
			new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Name, "contract")], BearerTokenDefaults.AuthenticationScheme)),
			authenticationScheme: BearerTokenDefaults.AuthenticationScheme)).AllowAnonymous();
		endpoints.MapGet("/api/application/me", (ClaimsPrincipal user) => Results.Ok(new { name = user.Identity?.Name }));
	}
}
```

| 項目 | 内容 |
| --- | --- |
| 確認された結果 | 【契約テスト】Module あり: 未認証の `GET /api/definition`、`POST` / `PUT` / `GET` / `DELETE /api/tables/items/...`、`POST /api/functions/...`、Application endpoint はすべて 401。token 付きの要求は各 endpoint に到達 (200 / 400 / 404)。`OPTIONS` preflight は 204 と CORS ヘッダ。Module なし: 生成 endpoint は認証なしで応答し、preflight は 204。 |
| 操作上の制約 | JwtBearer など framework に同梱されない認証 package は [C-04](#c-04-application-dependency-declaration) で NuGet 依存として宣言する。【設計】生成 UI (`ui/lib/api.ts`) は API 要求に認証情報を付けない。FallbackPolicy で生成 endpoint を保護すると、生成トップページ (`/`) の API 要求も 401 になり表示できない (実行は未確認)。保護した API を使う画面は Application の UI コード ([C-01](#c-01-application-code-integration)) で token を扱って作る。 |
| 設計資料 | DOC `App Editer.md` §31 Application Code Integration (Authentication / Authorization Extension), §39 Application Code Boundary |
| 実装 | SRC `common/webProgramProjection.ts` (`PROGRAM_CS`, `APPLICATION_MODULE_CS`), `tools/primitive-app-editor/e2e/contract.ts` |
