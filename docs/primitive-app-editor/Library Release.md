# Library Release

> **状態:** 採用（Issue #307 Owner決定。roadmap section "Library Version Management (Issue #307)" に登録。Bundle配分は§10、決定事項は§11）  
> **Authority:** Library Version Management仕様SSOT（Contract / Library の version と互換性、Library Release Registry、Release Artifact、Library Lock と解決、外部Buildからの取得、Release検証）  
> **対象:** `library.release-registry` / `library.lock-build-integration` / `library.release-distribution`  
> **目的:** Primitive App Editor Core が供給する Library（Function / Runtime / Renderer、および #308 で追加する Host / Storage）を、Editor Release から独立した version で配布し、Application ごとに固定した版を Editor 内 Build と GitHub Actions 等の Editor 外 Build の両方から同じ内容で取得・検証できること。

## 1. Purpose / Scope

```text
Core source (common/primitiveLibrary / runtimeLibrary / rendererLibrary)
   + Library Resource (embedding / drift check。既存)
   + Library Release Registry (id / version / contract / dependency。本書 §4)
        |
        v
Release Artifact (決定的 tar + library.json。§5)  ---- Release 検証 (共通 vector 全件。§8)
        |
        +--> Editor 内 Build : 同梱 (bundled) 版を Resource から使用 (§7.1)
        |
        +--> GitHub Release (immutable 配布先。§6)
                 |
                 v
         Library Lock (config/library.lock.json。Application が固定。§6.2)
                 |
                 v
         library-fetch (Editor 外 Build。取得・整合性検証・展開。§7.2)
```

### Scope

- **対象:** Contract version と Library version の区別・対応・互換性規則、Library 間依存、Library Release Registry と Release Ledger、決定的な Release Artifact、GitHub Release による immutable 配布、Application ごとの Library Lock、Editor Build での Lock 検証と同梱版の記録、Editor 外 Build 用の取得 CLI、Release 時の共通 vector 検証と version bump 検査。
- **前提とする既存契約:** App Editer.md §17 Primitive Library / Primitive Library Registry / Primitive Library Conformance、§22 Runtime Contract / Runtime Conformance、§27 Renderer Library / Renderer Library Registry / Renderer Conformance、§31 Primitive Library Integration / Generated Function Runtime / Renderer Library Integration / Application Dependency Declaration。これらの意味論・Registry Authority・Resource embedding / drift check は変更しない。
- **対象外:** Host / Storage Library の定義（Host Storage Library.md、#308。本書の version / Release / Lock 規則は Host / Storage にも適用する）、AWS Lambda / DynamoDB 等の環境別実装（#309 以降）、npm / NuGet / pub 等の package registry への publish、private 配布・認証付き mirror、Editor 本体の Release 手順、Application の Deploy。

## 2. Authority / Boundary

| 対象 | Authority / 責務 |
|---|---|
| Library source / Contract data / 共通 vector | Primitive App Editor Core（既存 `common/<library>/`。§17 / §22 / §27） |
| 言語別 / framework 別 Registry | Core の既存 Registry（Primitive Library Registry / Renderer Library Registry）。本書は変更しない |
| Library Release Registry / Release Ledger | Core（`common/libraryRelease/`、§4）。version・contract 対応・依存・公開済み版の digest の唯一の正本 |
| Release Artifact / GitHub Release | Registry と Library Resource からの Derived Output（配布用 Projection）。Authority を持たない |
| Library Lock (`config/library.lock.json`) | Application。どの版を使うかの選択。Working Directory が正本 |
| Application Output の `library.lock.json` | Build の Derived Output（実際に統合した版の記録） |
| Editor 外 Build（GitHub Actions 等） | Application 側の Build / Deploy。Lock に従い Artifact を取得して使う |

```text
Core
  -X-> Application の Lock / Application コード / 外部 Build 定義を取り込む・書き換える
  -X-> GitHub Release の内容を Registry の入力として逆読込みする (Release は Projection)
  -X-> 公開済み version の内容・digest を変更する (§6.1 immutability)

Editor Build
  -X-> network へ接続して Library を取得する (同梱版のみ使用。§7.1)
  -X-> Lock を生成・更新する (Lock は Application の Authority)
  -X-> 同梱版と異なる Lock の版へ暗黙に置換・fallback する

library-fetch / Lock 解決
  -X-> 暗黙の latest 取得、range からの自動選択、互換性のない版への fallback
  -X-> sha256 不一致・欠落の Artifact を使用する
```

Editor 内 Registry（言語別 Registry / Library Release Registry）と外部配布は二重 Authority にならない。GitHub Release は Core の Registry と Resource から決定的に生成した Projection であり、同じ id / version の Artifact は Editor の同梱版と byte 単位で同じである（§5.3）。

## 3. Version Model

### 3.1 Contract / Library の区別

```text
Contract (共通契約。言語・framework 非依存)
  function-contract  = Function Definition Contract (primitiveLibrary/contract.ts) + vectors (§17 Primitive Library Conformance)
  runtime-contract   = Runtime Contract の Conformance Vectors (runtimeLibrary/vectors、§22 Runtime Conformance)
  renderer-contract  = Renderer Contract (rendererLibrary/contract.ts) + vectors (§27 Renderer Conformance)
  host-contract / storage-contract = Host Storage Library.md §4 / §5 (Issue #308)

Library (Contract の実装。言語 / framework 別)
  id                              kind      language / framework   implements          depends_on
  primitive-typescript            function  typescript             function-contract   -
  primitive-csharp                function  csharp                 function-contract   -
  primitive-dart                  function  dart                   function-contract   -
  runtime-typescript              runtime   typescript             runtime-contract    primitive-typescript
  runtime-csharp                  runtime   csharp                 runtime-contract    primitive-csharp
  renderer-projection-typescript  renderer  typescript             renderer-contract   -
  renderer-react                  renderer  react                  renderer-contract   renderer-projection-typescript
```

- Contract と Library はそれぞれ独立した version を持つ。Library の version は Contract の version と一致させない（例: `primitive-csharp 1.4.2` implements `function-contract 1.2.0`）。
- Library の id 集合は既存の言語別 Registry の (language / framework) 集合と一致する。id の追加・削除は design_change で行う。Host / Storage の id（`host-aspnetcore-csharp` / `host-browser-typescript` / `storage-port-csharp` / `storage-postgresql-csharp`）は Host Storage Library.md §7 の Host / Storage Library Registry を照合先とし、§9 に従い `library.host-storage-build-integration` が本 Registry へ登録する。 AWS Lambda / DynamoDB の id（`host-lambda-csharp` / `storage-dynamodb-csharp`）も同じ照合先とし、AWS Lambda DynamoDB Library.md §9 に従い、id を Host / Storage Library Registry へ追加する Bundle（`storage-dynamodb-csharp` は `library.storage-dynamodb-csharp`、`host-lambda-csharp` は `library.host-lambda-csharp`）が同じ Bundle 内で本 Registry へも登録し、その Release conformance runner を追加する。Ledger への追加（公開）は `library.aws-lambda-dynamodb-release-fixture` が行う（Issue #309 / #375）。
- Library の kind は `function | runtime | renderer | host | storage`（`host | storage` は Host Storage Library.md、Issue #308）。

### 3.2 version 形式

```text
version = MAJOR.MINOR.PATCH   (各要素は 0 または先頭 0 なしの 10 進整数。pre-release / build metadata は持たない)
比較    = MAJOR, MINOR, PATCH の数値順
初版    = 全 Contract / Library とも 1.0.0
```

### 3.3 変更区分（version bump 規則）

| 対象 | MAJOR | MINOR | PATCH |
|---|---|---|---|
| Contract | 既存 case の expect 変更・case 削除・executor / input / parameter の削除や型変更・default 変更・既存の異常を正常へ変える等、既存実装が不適合になる変更 | executor / renderer の追加、default を持つ parameter の追加、新しい case の追加（既存 case の結果を変えない） | 説明・schema 記述の修正のみ（case / data の意味が変わらない） |
| Library | 公開 symbol / path / namespace の削除・改名、実装する Contract の MAJOR 変更、依存の MAJOR 変更 | 実装する Contract の MINOR 追従（executor 追加等）、公開 symbol の追加 | 公開 interface を変えない修正 |

```text
bump 検査 (Release 時、§8)
  = 直前の公開版 Artifact と比較し、検出した変更区分以上の bump でなければ Release を reject する
  Contract: vector case の削除 / expect 変更 -> MAJOR 必須、case / executor 追加 -> MINOR 以上
  Library : library.json の symbols から削除 -> MAJOR 必須、追加 -> MINOR 以上、implements / depends_on の MAJOR 変更 -> MAJOR 必須
  = 内容 (Artifact sha256) が同じで version だけ上げる Release は reject (空 Release を作らない)
```

「既存の異常を正常へ変える」は、Contract（仕様または vector case）が異常と定めた結果を変えることをいう。Contract の仕様が正常と定める入力を実装が誤って拒否しており、その入力の case が無かった場合、case の追加は既存 case の結果を変えないため MINOR とし、修正した Library は同じ MINOR へ追従する（§11 Decisions #8）。

### 3.4 互換性

```text
Library L が Contract C の version V を満たす (satisfies)
  = L.implements.contract == C かつ L.implements.version.MAJOR == V.MAJOR かつ L.implements.version >= V
  (MINOR は追加のみのため、新しい MINOR の実装は古い MINOR の利用者を満たす)

依存 range (library.json の depends_on)
  = "^X.Y.Z" のみ = MAJOR が X で、かつ >= X.Y.Z
  = 範囲の和・上限指定・tag (latest 等)・"*" は使用しない (Registry Validate reject)

Lock の一貫性 (§6.2 Validate)
  = 各 Contract は Lock 内で 1 version のみ
  = Lock 内で同じ Contract を実装する全 Library が、その Contract version を満たす
    (frontend / backend など複数言語の実装が同じ Contract MAJOR で同じ結果を返すことを保証する)
  = 各 Library の depends_on は Lock 内の当該 Library version が range を満たす
  = 解決は Lock の検証のみ。range から版を探索・選択しない (同一 Lock から同一実装)
```

## 4. Library Release Registry / Release Ledger

```text
<contrib>/common/libraryRelease/        (<contrib> = src/vs/workbench/contrib/primitiveAppEditor)
├─ registry.ts        Library Release Registry (Contract / Library の現在 version・implements・depends_on・source 選択)
├─ ledger.json        Release Ledger (公開済み版の id / version / sha256 / status。追記のみ)
├─ artifact.ts        決定的 Artifact 生成 (tar + library.json、§5)。self-contained (Primitive Library typescript と同じ依存制約)
└─ lock.ts            Library Lock の parse / Validate / 解決 (§6.2)。self-contained。Editor Build と library-fetch が同じ source を使う

tools/primitive-app-editor/library-release/
├─ fetch/             library-fetch CLI (Node 20+、npm 依存なし。lock.ts / artifact.ts を build して単一 file にする)
└─ release/           Release 用 script (Artifact 生成・bump 検査・conformance runner 集約。GitHub Actions workflow から呼ぶ)
```

```yaml
library_release_registry:
  contracts:
    - id: function-contract
      version: 1.0.0
      sources:                        # Artifact に含める file (Core source の相対 path。Library Resource / Contract data / vectors)
        - primitiveLibrary/contract.json      # contract.ts から決定的に生成する JSON (drift check 対象)
        - primitiveLibrary/vectors/
  libraries:
    - id: runtime-csharp
      kind: runtime
      language: csharp
      version: 1.0.0
      implements: { contract: runtime-contract, version: 1.0.0 }
      depends_on: { primitive-csharp: "^1.0.0" }
      resource: runtimeLibrary/csharp       # Library Resource の選択 (既存 *Resources.ts の entry と一致)
```

```text
Registry Validate (unit test、および Build の Library Version Validate 前提)
  = id 一意、version 形式、kind / language / framework は既存言語別 Registry の値と一致
  = implements.contract が Registry の contract に存在し、implements.version <= 当該 contract の現在 version (同 MAJOR)
  = depends_on の id が存在し range 形式が正しく、現在 version が range を満たす。依存に cycle がない
  = sources / resource が指す file が Library Resource / Contract data に存在する (Resource 外の loose file を読まない)
  = 言語別 Registry の (language / framework) 集合と Library id 集合が一致する (欠落・余剰 reject)
    (kind host / storage は Host / Storage Library Registry の id 集合と照合する。Host Storage Library.md §7 / §9)

Ledger Validate
  = entry = { id, version, sha256, status: active | deprecated | withdrawn, reason? }。(id, version) 一意
  = Registry の現在 version が Ledger に存在する場合、現在 source から生成した Artifact の sha256 = Ledger の sha256
      -> 公開済み version のまま source を変えると test fail (version を上げなければ変更できない)
  = Ledger の既存 entry の id / version / sha256 は変更・削除しない (Release workflow が公開済み Artifact と照合して検出、§8)
  = status の変更 (deprecated / withdrawn) と reason の追記のみ許可する
```

## 5. Release Artifact

### 5.1 内容

```text
<id>-<version>.tar
  library.json      manifest (下記)
  <source files>    Library Resource / Contract data / vectors の内容 (Resource の path のまま)

library.json
  { "schema": 1, "id", "kind": "contract" | <library kind>, "version",
    "language"? , "framework"?, "environments"?,          # Library のみ。言語別 Registry と同値
    "implements"?: { "contract", "version" },             # Library のみ
    "depends_on"?: { "<id>": "^X.Y.Z" },                  # Library のみ
    "symbols"?: [ { "executor", "path", "symbol" } ],      # Library のみ。言語別 Registry の該当 entry (code point 順)
    "files": [ { "path", "sha256" } ] }                    # Artifact 内 file の一覧 (library.json を除く、code point 順)
```

- Library Artifact には vectors / conformance runner を含めない（既存 Resource 規則どおり）。vectors は Contract Artifact に含む。
- `symbols` は Build / library-fetch が executor の実装有無を検証する根拠であり、言語別 Registry の Projection である。

### 5.2 決定性

```text
tar = POSIX ustar、非圧縮
  entry 順 = library.json、続いて path の code point 順
  mtime 0 / uid 0 / gid 0 / uname・gname 空 / mode 0644 / regular file のみ (directory entry なし)
  path は "/" 区切りの相対 path。".." / 絶対 path / symlink を含まない
library.json / contract.json = UTF-8、key 順固定、2 space indent、LF、末尾改行 1
=> 同じ source から同じ byte 列。sha256 = tar 全体の SHA-256 (hex 小文字)
```

### 5.3 Editor 同梱版との同一性

- Editor の Library Resource は、Registry の現在 version の Artifact と同じ file 内容を持つ（既存 drift check + Ledger Validate）。
- Editor Build は Resource から artifact.ts で同じ Artifact sha256 を計算できる。Editor の同梱版 = (Registry の現在 version, その sha256)。

## 6. Distribution / Library Lock

### 6.1 GitHub Release（immutable 配布先）

```text
配布先     = 本 Repository の GitHub Release
tag        = lib-<id>-v<version>            (例 lib-runtime-csharp-v1.0.0。1 Artifact 1 Release)
asset      = <id>-<version>.tar のみ
URL        = <source>/<tag>/<id>-<version>.tar
             <source> 既定値 = https://github.com/<owner>/<repo>/releases/download
発行       = main への merge で Ledger に追加された (id, version) のみを Release workflow が発行する (§8)
immutability
  = 公開済み tag / asset を再作成・置換・削除しない。既存 tag があり asset の sha256 が Ledger と異なる -> workflow fail
  = 内容の正しさは Lock の sha256 で検証する (配布先の改変は取得側で reject)
deprecated / withdrawn
  = Ledger の status のみで表す。Artifact は削除しない (既存 Lock の再現性を保つ)
  = library-fetch lock (新規 Lock 作成) は withdrawn を reject、deprecated を warning とする
  = 既存 Lock の fetch は status によらず再現する (更新は Application が Lock を変更して行う)
```

package registry（npm / NuGet / pub）を採用しない理由は §11 Decisions #3。

### 6.2 Library Lock

```json
{
  "schema": 1,
  "source": "https://github.com/<owner>/<repo>/releases/download",
  "contracts": {
    "function-contract": { "version": "1.0.0", "sha256": "<hex>" }
  },
  "libraries": {
    "primitive-csharp": { "version": "1.0.0", "sha256": "<hex>" }
  }
}
```

```text
位置 / Authority
  = Application の Working Directory: config/library.lock.json (この path のみ)
  = Build Configuration の include.config に含まれる場合のみ Editor Build が読む (§31 Application Dependency Declaration と同じ扱い)
  = Lock の内容 (どの版を使うか) は Application が Authority を持つ。Editor / Build は書き換えない

schema
  = top-level key は schema / source / contracts / libraries のみ。schema = 1
  = source 省略時は既定値。https:// の URL のみ (末尾 / なし)。認証情報を含む URL は reject
  = contracts / libraries の値 = { version, sha256 }。未知 key / 重複 key / 型違反 reject
  = 各 Library の implements.contract が contracts に存在する (欠落 reject)

Validate / 解決 (lock.ts。Editor Build と library-fetch で同一)
  1. schema Validate
  2. 各 Artifact を取得 (Editor Build = 同梱 Resource から生成、library-fetch = source / cache) し sha256 一致を確認
  3. library.json の id / version が Lock の key / version と一致
  4. §3.4 Lock の一貫性 (Contract 1 版・satisfies・depends_on range)
  5. 利用者が要求する executor / renderer が symbols に存在する (Build: Application が使う executor、fetch: --require 指定時)
  -> いずれかの違反は reject (id / version / 理由を表示)。部分的な展開・出力をしない
  -X-> range からの版選択、別版・別言語・別 framework への fallback

reject 種別
  lock schema invalid / artifact missing / artifact sha256 mismatch / manifest mismatch /
  contract version conflict / contract not satisfied / dependency not satisfied / missing dependency /
  missing implementation (executor) / version not bundled (Editor Build のみ)
```

- 複数の Application はそれぞれの Lock で異なる版を使用できる。版の共有・global install を前提にしない。
- Lock は Application コードの依存宣言（`config/application.dependencies.json`）とは別 file とし、互いの規則を変更しない。

## 7. Build からの利用

### 7.1 Editor 内 Build

```text
Library Version Validate (Build Configuration Validate の一部、Function Executor Validate / Renderer Validate の前)
  = Library Release Registry Validate / Ledger Validate
  = Build が統合する Library 集合 U を既存の解決順序から求める
      (§31 Primitive Library Integration / Generated Function Runtime / Renderer Library Integration。例: backend -> primitive-csharp + runtime-csharp)
  = config/library.lock.json が include.config に含まれない
      -> 同梱版を使う。Validation 結果に「Library Lock 未選択 (同梱版を使用)」と表示する
  = 含まれる
      -> §6.2 Validate (Artifact は同梱 Resource から生成)
      -> U の各 Library が Lock に存在する (missing dependency)
      -> Lock の version / sha256 が同梱版と一致する。不一致 -> version not bundled
         (「この Editor が同梱する版: <id> <version>。Lock の版は Editor 外 Build で使用する」を表示)
  = 違反は stage LibraryVersion の BuildValidationError。Build / Export を実行しない (部分出力なし)

出力 (Application Output)
  = 出力 root に library.lock.json を出力する (U と、U が実装する Contract の 同梱版 version / sha256。§6.2 schema、source は既定値)
  = 統合する file の内容は従来どおり Library Resource から copy する (出力 path・内容は既存規則のまま変更しない)
  = Build は network に接続しない。同じ入力から同じ library.lock.json
```

Editor 内 Build は同梱版のみを使う。異なる版で Build する Application は、その版を同梱する Editor Release を使うか、Editor 外 Build で Lock の版を取得する。

### 7.2 Editor 外 Build（library-fetch）

```text
library-fetch fetch --lock <path> --out <dir> [--cache <dir>] [--offline] [--require <id>:<executor>...]
  = Lock を §6.2 で解決し、各 Artifact を <out>/<id>/ に展開する (library.json を含む)
  = cache: <cache>/<sha256>.tar。cache の内容も sha256 を再検証する。--offline は cache のみを使い、無ければ reject
  = 展開先に既存 file がある場合は reject (上書きしない)
  = 成功時に <out>/library.lock.json として入力 Lock を正規化して書く。exit code 0 / reject 1 / 使用法誤り 2

library-fetch lock --out <path> [--source <url>] [--ledger <path|url>] <id>@<version>...
  = 指定した全 (id, version) の Artifact を取得し sha256 を記録した Lock を書く (依存・Contract も明示指定が必要)
  = 版を推測・自動選択しない。不足する依存 / Contract は必要な range を表示して reject
  = --ledger 指定時: withdrawn reject、deprecated warning

配布 (bootstrap)
  = library-fetch 自身も Library と同じ方式の Release (tag lib-library-fetch-v<version>、asset library-fetch-<version>.mjs) とする
  = 外部 Build は URL と sha256 を固定して取得し、sha256 を検証してから実行する (例: curl + sha256sum -c)
  = Node 20 以上の標準 module のみを使う (npm install 不要)
```

```text
外部 Build との境界
  = 取得した source の Application project への組込み (copy 先・project file への追加) は Application 側の Build の責務
    Editor Build と同じ配置にする場合は Application Output の配置規則 (§31) を参照してよいが、Core はその workflow を所有しない
  = 外部 Build は project.sqlite / Editor へ接続しない。Editor が稼働していなくても取得・Build・実行できる
  = 外部 Build の Application コード・workflow を Core Repository に取り込まない
```

## 8. Release Verification

```text
Release workflow (本 Repository の .github/workflows/library-release.yml)
  trigger  = main への push (Ledger 変更時) と workflow_dispatch (dry run)。PR では dry run のみ (publish しない)
  steps
    1. Registry / Ledger Validate、drift check
    2. Ledger にあり tag が未作成の (id, version) について Artifact を生成し sha256 = Ledger を確認
    3. bump 検査 (§3.3): 同じ id の直前公開版 Artifact を取得し変更区分と bump を比較
    4. 共通 vector 検証: 公開対象の Contract version の vectors を、その Contract を実装する全 Library の runner
       (typescript mocha / dotnet test / dart test / react npm test、runtime / renderer runner) で全件実行する
       = 公開対象 Library は Lock 一貫性 (§3.4) を満たす組合せで実行する
       = runner の toolchain 不在・未実行は fail (成功に数えない)。case の書換え・skip を禁止
    5. 既存 tag の asset が Ledger sha256 と一致することを確認 (immutability)
    6. publish (main のみ): GitHub Release を作成し asset を 1 件添付。既存 tag は再作成しない
  permissions = contents: write (publish job のみ)。他 job は contents: read
```

- Release は Editor Release（Code OSS build）から独立して行う。Library の Release に Editor の Build を必要とせず、Editor の Release に Library の新版公開を必要としない。
- 初回の実公開（GitHub Release の作成）は main への Ledger 追加 merge を契機とする。実公開の結果（Release URL / asset sha256）はその PR または後続の検証で記録し、dry run・local での成功を実公開の成功として扱わない。

## 9. Validation / Error Summary

| 検査 | 実施箇所 | 結果 |
|---|---|---|
| Registry / Ledger Validate | unit test、Editor Build、Release workflow | reject（Build: stage LibraryVersion、Release: fail） |
| Artifact 決定性 / sha256 | unit test、Release workflow | 不一致で fail |
| bump 検査 | Release workflow | 不足で fail |
| Lock schema / 解決 | Editor Build、library-fetch | §6.2 reject 種別 |
| 同梱版一致 | Editor Build | version not bundled |
| 共通 vector | Release workflow | 1 件でも不一致・未実行で fail |

## 10. Bundle / Verification

| Bundle | 内容 | 依存 |
|---|---|---|
| `library.release-registry` | §4 Registry / Ledger、§5 Artifact 生成と決定性、§3 version・bump・互換性判定の module、§6.2 lock.ts（解決ロジック） | 全既存 Library 実装 Bundle（Primitive csharp / dart、Runtime typescript / csharp、Renderer react） |
| `library.lock-build-integration` | §7.1 Editor Build の Library Version Validate と `library.lock.json` 出力 | `library.release-registry`、既存 Build 統合 Bundle（Primitive / Runtime / Renderer Library Integration）、`build.application-dependency-declaration` |
| `library.release-distribution` | §7.2 library-fetch、§8 Release workflow、外部 Build fixture | `library.lock-build-integration` |

### 検証契約

```text
library.release-registry
  = Registry / Ledger Validate の正常・各違反、Artifact の byte 決定性 (2 回生成で同一、entry 順 / header 値)、
    Resource と Artifact の file 内容一致、公開済み version のまま source を変えた場合の fail、
    bump 判定 (case 削除 / expect 変更 / 追加 / symbol 削除・追加)、satisfies / range / Lock 一貫性の正常・各 reject
library.lock-build-integration
  = Lock なし (同梱版、表示、library.lock.json 出力)、同梱版と一致する Lock、version not bundled、missing dependency、
    sha256 mismatch、contract conflict の各 Build reject (部分出力なし)、library.lock.json の決定性、
    既存 Primitive / Runtime / Renderer 統合の出力 (path・内容) と既存 Build / Deploy E2E が回帰しないこと
library.release-distribution
  = library-fetch: 固定版の再現取得 (2 回 / 別 directory で同一 byte)、cache / offline、欠落・改変 (sha256 / manifest 不一致)・
    Contract 不整合・依存不足・withdrawn (lock) の reject、展開先既存 file の reject、2 つの Application Lock で異なる版を取得
  = Release workflow: PR の dry run が GitHub Actions 上で全 runner を実行し成功すること (未実行 runner は fail)、bump 不足 / 既存 tag 改変の fail
  = 外部 Build fixture: Editor を起動せず、GitHub Actions 上で dry run の Artifact を local source として library-fetch で取得し、
    取得した Library で Contract vectors (少なくとも primitive-typescript と primitive-csharp) を実行して成功すること
  = local / dry run / 実 GitHub Release の結果を区別して evidence に記録する。未実行を成功としない
```

## 11. Decisions

1. **Contract と Library の version を分離する**（§3.1）。同じ Contract を複数言語が実装し、各言語の修正を他言語の版に波及させないため。互換性は「Library が満たす Contract version」で判定する。
2. **SemVer 形式の MAJOR.MINOR.PATCH、pre-release なし**（§3.2）。Lock は exact version と sha256 で固定するため pre-release 表記を必要としない。
3. **配布先は本 Repository の GitHub Release（1 Artifact 1 Release、非圧縮 ustar）**。比較: (a) GitHub Release — 追加の registry 権限・名前空間が不要で、既存の「Library Resource の source を copy する」統合方式をそのまま外部 Build に提供でき、sha256 で immutability を検証できる。(b) npm / NuGet / pub — 言語ごとに publish 経路・名前空間・認証が必要で、C# / Dart / TypeScript の Contract を跨ぐ一貫性検証と Lock を言語別 lock file に分散させる。(c) git tag + source path — 取得に Repository 全体の clone が必要で、Artifact 単位の sha256 を持たない。(a) を採用し、(b) は将来の追加配布形式（本書の Lock を Authority とし registry を mirror とする）として別 design_change で扱う。
4. **Lock は全 Artifact を exact version + sha256 で列挙し、解決は検証のみ**（§6.2）。range から探索しないことで「同一入力から同一実装」を Build・外部 Build の両方で保証する。新しい版への更新は Application が `library-fetch lock` で明示的に行う。
5. **Editor Build は同梱版のみを使い network に接続しない**（§7.1）。既存の Build 決定性（§31 Application Dependency Declaration）を維持し、Editor Release と Library Release の独立性は「同梱版の記録 (library.lock.json) + 外部 Build での任意版取得」で満たす。
6. **公開済み版は削除・置換しない。deprecated / withdrawn は Ledger の status のみ**（§6.1）。既存 Lock の再現性を優先し、withdrawn は新規 Lock 作成でのみ reject する。
7. **Host / Storage は kind / contract id を予約し、定義は #308 の design_change に委ねる**（§3.1）。本書の Bundle は Function / Runtime / Renderer の既存 Library のみを Registry に登録する。#308 の定義は Host Storage Library.md とし、Host / Storage の Registry 登録は同書 §9 / `library.host-storage-build-integration` が行う。
8. **null の Target への overwrite の修正は `runtime-contract` 1.1.0 とする**（App Editer.md §21 Null Base State、Issue #399）。§21 overwrite は当初から Target Value Replace であり、null の現在値を理由とする拒否は仕様・1.0.0 の vector case のいずれにも定義されていない。既存 case の expect を変えずに case を追加するため MINOR とし、`runtime-typescript` / `runtime-csharp` も 1.1.0（implements `runtime-contract` 1.1.0）とする。公開済みの 1.0.0 は変更せず、1.0.0 を固定した既存 Lock は従来どおり再現できる。依存する Library の range `^1.0.0` は 1.1.0 を満たすため変更しない。
