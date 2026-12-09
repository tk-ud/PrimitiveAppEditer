# Step 7 Core 修正契約案 (提案)

[README.md](README.md) で Core の修正が必要と判定した発見事項について、修正契約の案を示す。

> **確定 (Step 7 design_change, PR #264):** Owner は B-01〜B-06 の採用と C-1〜C-9 を決定した (§4)。確定した契約は設計SSOT (App Editer.md §3 / §31、Editor UI.md §9 / §13、Deploy Configuration.md 3.2、GUI Debug Tool.md §17) と roadmap.yaml section "Step 6 Re-verification Fixes (51165eb)" に反映した。**以後の正は設計SSOTと roadmap.yaml であり、本書は提案時点の記録として残す。** 提案からの変更は次のとおり。
>
> - B-01: 選択を `<Project>/build.configuration.json` に永続化する (C-2)。新しく現れた Raw Data table は Excluded、その他は Included (C-1)。Deploy Selection も同じ file に含める。
> - B-04: 宣言の配置は `config/application.dependencies.json` (include.config で選択, C-3)、exact version のみ (C-4)、統合結果を Validation に一覧表示する (C-5)。生成fileの決定性 (Build の保証) と、間接依存を含む依存解決結果の再現性 (Build の保証外) を区別した。
> - B-05: 採用 (C-6)。B-06: 行順 (N-10) は含めない (C-7)。
> - 追加 Bundle: `docs.operation-manual-application-code` (マニュアル, C-9)、`tooling.gui-fixtures-step6-reverification-fixes`、`tooling.gui-maps-step6-reverification-fixes`。
> - 独立監査 (head 364d9acb) による訂正: B-01 は未保存 (file なし、全項目 Included、file を書かない) と保存済み (新しく現れた Raw Data table を Excluded) を区別し、既定値の項目を `default_items` として永続化した。Deploy Configuration.md 3.3 を永続化と整合させた。B-02 は明示値と absent を区別し、Reset to Default (key の削除) を定めた。B-04 は宣言した NuGet 依存を `Version="[x]"` へ投影し、生成依存と同じ名前の宣言を version が同じでも reject とした (§2 B-04 の「version が同じなら no-op」は採用しない)。NuGet id の大文字小文字違いの重複も reject とした。
> - 下記の「本書は提案であり…」は提案時点の記述である。
- Application 固有の要件 (サンプル仕様の業務・ライブラリ名) を Core の実装要件にしない。B-04 も特定の Application やライブラリを Core にハードコードしない汎用契約とする。
- Bundle ID は案である。roadmap.yaml の既存 ID と重複しないことを確認した。

## 1. Bundle 一覧

| 案 | Bundle ID | 対象 | 分類 | 優先 | depends_on (既存) |
|---|---|---|---|---|---|
| B-01 | `build.export-configuration-selection-lifecycle` | N-01 | Core実装不良 | 高 (意図しない seed の配布) | `build.deploy-selection-lifecycle`, `build.deploy-ui-conformance` |
| B-02 | `editor.function-binding-constructor` | N-04 | Core実装不良 | 中 | `editor.inspector-surface`, `function.registry`, `binding.function` |
| B-03 | `editor.registry-editor-relation-inline-validation` | N-09 | Core実装不良 | 中 | `editor.registry-editor`, `editor.relation-identity-ui`, `editor.inspector-inline-validation` |
| B-04 | `build.application-dependency-declaration` | N-05 / OQ-01 | Core汎用機能不足 | 高 (サンプル仕様の Stack の前提) | `build.application-code-integration`, `build.web-program`, `build.validation`, `build.deploy` |
| B-05 | `build.application-auth-extension-contract` | N-03 | Core操作性改善 (契約の明文化) | 中 (Owner 判断で採否) | `build.application-code-integration` |
| B-06 | `editor.registry-editor-enum-value-display` | N-08 (N-10 を含めるかは Owner 判断) | Core操作性改善 | 低 | `editor.registry-editor` |

保留 (Bundle 化しない): N-12 (原因未確定。GUI 再現後に判断)、N-14 / N-07 / N-02 (現行契約どおり。変更するなら Owner の design_change)。

## 2. 各 Bundle の契約案

### B-01 `build.export-configuration-selection-lifecycle`

- **scope**: Build / Export Configuration の選択全体 (seed include、raw_data.tables、exclude_rows、include.assets / functions / scripts / config、output_path) を、Project を開いている間 Service が保持する。Surface を描き直しても、Working Directory や Authoring Data が変わっても、利用者の明示した選択を戻さない。
- **reference**:
  - implementation: Editor UI.md §13、App Editer.md §31 Build Configuration
  - boundary: App Editer.md §31 Build Target Filter / Build Validation、Deploy Configuration.md 3.2 Selection
- **実装契約**:
  - 選択の保持者は Service (`DeploySelectionHolder` と同じ lifetime)。Project の切替と Close で reset し、同じ Project の re-Ready では保持する。
  - 既存の項目は、利用者の選択 (Included / Excluded) を保持する。
  - Authoring Data から消えた項目は選択から除き、Build Validation の対象にもしない。
  - **新しく現れた項目の既定値は Owner 判断** (案 A: 現行と同じ Included。案 B: Raw Data table のみ Excluded)。既定値で追加されたことを Surface で区別して表示する。
  - **Project を閉じた後も保持するか (Working Directory への永続化) は Owner 判断。** §31 は保存位置と serialization を Build 実装の責務とする。永続化する場合も Registry / Raw Data / Binding には保存しない。
- **Authority / Boundary**: Build Configuration は Build / Export Selection であり、Authoring Authority ではない。Registry / Raw Data / Binding を変更しない。
- **完了条件**: 上の各規則が単体テストで成立する。Surface の再生成後も除外が保持され、除外した table が Export の `002_seed_data.sql` に出力されない。
- **テスト**:
  - 単体: model の再生成で選択が保持される。新規項目の既定値。消えた項目の除去。Project の切替 / Close での reset。
  - 統合: Working Directory の変更通知 → Surface の再描画 → preview / Export に除外が反映される。
  - 契約: Build Configuration から Registry / Raw Data への書き込みがない。
- **Evidence**: テスト結果、CI、GUI Regression (UI Map の Checkpoint。新しい Checkpoint の要否は GUI Map 設計で判断する)。

### B-02 `editor.function-binding-constructor`

- **scope**: 既存 Function Binding の constructor 値を、Registry Driven Inspector で function_registry の constructor 定義 (name / kind / default) に従って Kind Dispatch で編集する。
- **reference**:
  - implementation: Editor UI.md §11 Binding Section Authoring、§6 Component Dispatch / Inline Validation
  - boundary: App Editer.md §14 function_registry、§15 Registry Conformance、§17 Catalog Primitive Rules (text の選択値は Primitive が列挙した値のみ)、§19 Function Binding
- **実装契約**:
  - `IFunctionBindingComponentPatch` に constructor を加える。値は function_registry entry の constructor 定義の name に限る。
  - kind に従って検証する。text で Primitive が値を列挙している場合は select にする。
  - default との関係は §15 に従う。未入力のときは default を表示し、保存値にしない (§6 Empty Value)。
  - 定義に無い name は拒否し、Inline Message を出す。
  - Binding Section の主要 Mutation (INSERT / DELETE) は変えない。
- **背景**: 既存 Bundle `editor.inspector-surface` の scope は execution / inputs / parameters / merge の UPDATE を挙げ、constructor を含んでいない。Editor UI.md §11 との差分を本 Bundle で埋める。既存 Bundle の status / evidence は変更しない。
- **完了条件**: constructor 値の編集・保存・再読込。Conformance 違反の拒否。Build の Application Definition に反映される。
- **テスト**:
  - 単体: patch の適用、kind ごとの検証、列挙値、未知 name の拒否、default の扱い。
  - 統合: Inspector の保存 → function_binding の UPDATE → Definition の projection。
- **Evidence**: テスト、CI、GUI Regression (`cp.inspector.function-binding-component` の拡張要否は GUI Map 設計で判断する)。

### B-03 `editor.registry-editor-relation-inline-validation`

- **scope**: Registry Editor Tab の Relation join 編集で、Registry Service の Save 時 Validation (型の合う join か等) を保存前に同じ規則で評価する。不正な組み合わせには Inline Message を出し、Save を無効にする。保存前に判定できない reject は、理由を対象 Control の近傍に利用者向けの文言で出す。UUID は表示しない。
- **reference**:
  - implementation: Editor UI.md §6 Inline Validation、§9 Registry Definition Creation
  - boundary: App Editer.md §10 relation_registry Validate、Editor UI.md §19
- **実装契約**:
  - 検証規則は Registry Service の既存規則のみを使う。UI 独自の規則は持たない。
  - 候補から除くか Inline で示すかは §6 に従う。少なくとも、選択した時点で理由が見えること。
  - Diagnostics への出力は残してよいが、Primary UI の唯一の表示手段にしない。
- **完了条件 / テスト**:
  - 型不一致の join で Inline Message と Save disabled になる。
  - Save 時に reject されたとき、理由が Control の近傍に出る。
  - UUID が表示されない。
- **Evidence**: テスト、CI、GUI Regression (`cp.registry.definition-edit`)。

### B-04 `build.application-dependency-declaration`

Application が自身の NuGet / npm 依存を宣言し、Build がそれを生成 Application へ統合する汎用契約。

- **scope**:
  - Working Directory 上の依存宣言ファイルの schema と配置。
  - Build Configuration による選択。
  - Build Validation による検証。
  - 生成 csproj / package.json への統合。
  - 再 Build の決定性。
  - 誤りの扱い。
- **reference**:
  - implementation: App Editer.md §31 Application Code Integration (追加する節)、§31 Build Validation
  - boundary: App Editer.md §31 Build Configuration / Build Target Filter / Web Application Program、§39 Application Code Boundary、Deploy Configuration.md §2 / §5
- **設計の論点と案** (Owner 判断の対象):

| 論点 | 案 |
|---|---|
| Authority | 依存宣言の正本は Working Directory の宣言ファイル (Application の Authoring Authority)。Build は読むだけで変更しない。Registry / project.sqlite には保存しない |
| 配置 | 案 A: `functions/application.dependencies.json` (include.functions で選択する)。案 B: `config/` 配下 (include.config)。どちらでも、Build Configuration で Include されていない宣言は統合しない (§31「列挙されない content は含めない」と一致する) |
| schema | `{ "nuget": { "<package id>": "<version>" }, "npm": { "dependencies": { "<name>": "<version>" }, "devDependencies": { ... } } }`。ecosystem ごとの key を固定する。未知 key は reject する |
| version | 再現性のため exact version のみとする (範囲指定 `^` `~` `*`、タグ、URL / git / file 参照は reject)。lockfile の扱いは別論点 (現行の配置規則で `functions/ui/package-lock.json` は `ui/package-lock.json` へ copy でき、生成ファイルとは衝突しない) |
| 名前の検証 | NuGet id と npm package name の構文規則で検証する。存在確認 (network 照会) は Build で行わない。restore は Deploy の image build で行われる |
| 既存依存との競合 | 生成コードが持つ依存 (Npgsql, next, react, react-dom, typescript, @types/*) と同名の宣言は、version が同じなら no-op、違えば Build Validation で reject する。生成依存の削除・上書きはできない |
| 統合 | 生成 csproj に `PackageReference` を追加し、生成 package.json の dependencies / devDependencies に merge する。順序は名前順で、生成ファイルの内容は宣言から決定的に導出する |
| 決定性 | 同じ Authoring Data、Build Configuration、宣言からは byte 単位で同じ出力になる。再 Build / 再 Export で宣言は失われない (Working Directory が正本) |
| 誤りの扱い | JSON 不正、schema 違反、version 規則違反、名前不正、競合は、Build Configuration Validate の段階で reject する。メッセージはファイル path と key を示す。部分的な出力はしない (既存の Build Validation と同じく書き込みの前に止める) |
| UI | Build / Export Configuration の Functions (または Config) の一覧に宣言ファイルが出る。統合される依存を Validation の結果に表示するかは Owner 判断 |
| 範囲外 | private feed / registry の設定、認証情報、native 依存、Dockerfile の変更。Dockerfile の編集を依存追加の代替にしない |

- **完了条件**:
  - 宣言した依存が、生成 csproj / package.json に決定的に統合される。
  - 不正な宣言と競合が Build Validation で reject される。
  - 生成ファイルとの衝突を禁止する既存規則 (`ui/package.json` の copy 禁止) は維持される。
  - 特定のパッケージ名が Core コードに現れない (生成コード固有の既存依存を除く)。
- **テスト**:
  - 単体: schema / version / 名前の検証、競合、merge の順序、決定性、未 Include 時の不統合。
  - 統合: Working Directory の宣言 → Build / Export → 生成ファイルの内容。再 Export での保持。
  - 契約: Application Code Integration の既存テスト (衝突 reject) が引き続き成立する。
- **Evidence**:
  - テスト、CI。
  - Deploy E2E で、宣言した依存を含む生成物の image build が成功すること。network を要するため、実行環境の前提をテスト記述に明記する。
  - GUI Regression。

### B-05 `build.application-auth-extension-contract` (Owner 判断で採否)

- **scope**: 既存の `IApplicationModule.ConfigureServices` で登録した認証・認可が、生成 endpoint (`/api/tables/...`, `/api/definition`, `/api/functions/...`) にも適用されることを、生成コードの公開 Contract として明文化し、契約テストで固定する。CORS preflight が認可より先に処理されるよう、生成 `Program.cs` の middleware 順序を定める (`UseCors` を認証・認可の前に置く)。
- **背景**: probe で、既存の拡張点で保護できることを確認した (triage/README.md §2.3 N-03)。現状でも Application 側で対応できるため、本 Bundle は不具合修正ではない。Core 内部が変わっても拡張点が壊れないよう契約で保証するための改善である。
- **reference**:
  - implementation: App Editer.md §31 Application Code Integration (Extension Point)
  - boundary: §39 (認証・権限は Application の責務。Core は認証方式を持たない)
- **実装契約**:
  - Core は認証方式・ライブラリを選ばず、既定で認証を有効にしない。
  - Application が登録した認可 policy (FallbackPolicy を含む) を生成 endpoint が尊重する。
  - preflight は CORS で処理される。
- **完了条件 / テスト**: 生成プロジェクトに test 用 Module (framework 標準の認証 handler のみ) を加えて、次を確認する契約テスト。
  - 未認証で 401。
  - 認証後に到達する。
  - preflight が 204 と CORS ヘッダを返す。
  - Module が無い場合は現行と同じ挙動。
- **Evidence**: テスト、CI、マニュアルの更新 (§3)。

### B-06 `editor.registry-editor-enum-value-display`

- **scope**: Registry Editor の Enum 値一覧で、label と value を区別して表示する。行順 (N-10) を含めるかは Owner 判断。
- **reference**:
  - implementation: Editor UI.md §9 / §10
  - boundary: App Editer.md §7 Human Identity
- **完了条件 / テスト**: label と value の間に視覚的な区切りがある (DOM 構造のテスト)。value は label と異なる場合のみ表示する現行規則を維持する。

## 3. 操作マニュアル (N-15)

マニュアルは仕様 Authority を持たない (README.md Documentation の manual)。Core の Bundle が完了した後、実機で確認した手順として次を追記する。

1. Application Code Integration (`functions/*.cs` → `api/Application/`、`functions/ui/**` → `ui/`、IApplicationModule / IApplicationFunction / rendererComponents / routes、生成ファイルと衝突する path の reject)
2. Function Declaration (`*.function.json`)
3. unique / array 列
4. 生成物の Deploy 手順 (08 §10 の「未確認」を実行結果で置き換える)
5. B-04 の依存宣言
6. 生成 endpoint の保護 (B-05、または現行の拡張点の使い方)

マニュアルの更新を roadmap の Bundle にするか、別の docs PR にするかは Owner 判断。

## 4. Owner 判断が必要な Core 側の事項

| # | 事項 | 選択肢 |
|---|---|---|
| C-1 | B-01: 新しく現れた項目の既定値 | Included (現行) / Raw Data table のみ Excluded |
| C-2 | B-01: 選択の永続化 | Project を開いている間のみ / Working Directory に保存 |
| C-3 | B-04: 宣言ファイルの配置 | `functions/application.dependencies.json` / `config/` 配下 |
| C-4 | B-04: version 規則 | exact のみ (提案) / 範囲を許す |
| C-5 | B-04: 依存を Validation の結果に表示するか | 表示する / しない |
| C-6 | B-05 の採否と CORS 順序の変更 | 採用 / マニュアル記載のみ |
| C-7 | B-06 に N-10 (行順) を含めるか、行順の規則 | 含めない / index 順 / 追加順 |
| C-8 | N-14 (Scaffold の連番) / N-07 (Primitive Program) / N-02 (Authoring 時の writable) を改善対象にするか | 対象外 (現行契約どおり) / design_change で検討 |
| C-9 | マニュアル更新の管理方法 | roadmap Bundle / docs PR |
