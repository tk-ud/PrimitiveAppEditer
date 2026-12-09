# Step 6 発見事項の確定 (main 51165eb)

PR #264 の発見事項 N-01〜N-19 (`docs/verification/step6-production-51165eb/README.md` §8) と、実装前監査の Owner 判断事項 OQ-01〜OQ-19 (`../contract/owner_questions.json`) を、Core設計契約・Evidence・コードと照合して確定した。

- 前回の Evidence と実装前監査の資料は変更していない。訂正は本書 §5 に記す。
- Core・roadmap.yaml・diagnostics は変更していない。Core の修正は提案 ([core-fix-contracts.md](core-fix-contracts.md)) に留め、design_change の承認前には実装しない。
- Application 側の未定義事項は Core から分離し、[application-decisions.md](application-decisions.md) に整理した。

## 1. 分類の結果

| 分類 | 件数 | 発見事項 |
|---|---|---|
| Core実装不良 | 3 | N-01, N-04, N-09 |
| Core汎用機能不足 | 1 | N-05 = OQ-01 |
| Core操作性改善 | 5 | N-03 (契約の明文化と CORS preflight), N-08, N-10, N-12 (原因未確定), N-14 |
| 現行契約どおり (修正不要。改善するなら Owner 判断の design_change) | 5 | N-02, N-07, N-11, N-13, N-06 |
| 操作マニュアル不足 | 1 | N-15 |
| Application固有実装不良 | 3 | N-16 (修正済み), N-17, N-18 (いずれも前回の設計不適合 D-01〜D-05 に起因し、再制作では作り直す) |
| Application要求仕様不足 | 18 | OQ-02〜OQ-19 |
| 実行環境問題 | 1 | N-19 |

N-06 は、前回 Application の reg を App Editor の Definition で代替した設計不適合 (D-01) から生じた観測である。サンプル仕様は reg を Application 側の DB として定義しているため、Core への要求は成立しない。

## 2. 発見事項の確定

列の意味: **観測** = Evidence で確認した事実。**原因** = コードまたは再現で確認した原因 (未確定の場合はそう記す)。**契約** = 対象となる設計契約。**要否** = 修正の必要性。

### 2.1 Core実装不良

| ID | 観測 | 原因 | 契約 | Authority / Boundary | 要否 / 修正対象 / 方針 | 検証条件 |
|---|---|---|---|---|---|---|
| N-01 | Build / Export Configuration で Raw Data table を Excluded にした後、Working Directory のファイルを作成・編集すると Included に戻る。3回再現 (前回 Evidence 41〜43, 46, s67〜s69)。1回目の Export では除外したテーブルが `002_seed_data.sql` に出力された | `browser/primitiveAppEditorSurfaces.ts` の `renderBuildExport` が、Surface を描き直すたびに `BuildExportConfigurationModel` を Authoring Data から作り直している。constructor は seed include / tables / include.* を全件選択で初期化する (`common/buildExportConfiguration.ts` の constructor)。Service が保持しているのは Deploy Selection (template / host) のみ (`build.deploy-selection-lifecycle`) | Editor UI.md §13 (Seed / Raw Data / Functions 等の inclusion / exclusion を明示的 Control で選択する)。App Editer.md §31 Build Configuration (列挙されない Table の Raw Data は Seed へ含めない) と Build Target Filter | Core (Build Configuration = Build / Export Selection)。Registry / Raw Data は変更しない | 要。Build Configuration の選択全体を、Project を開いている間保持する。新しく現れた項目の既定値と、Project を閉じた後の永続化は Owner 判断。B-01 | Surface を作り直しても、Working Directory の変更後も、明示した除外が保持される。除外したテーブルが Export に出力されない (単体テストと GUI) |
| N-04 | Function Binding の constructor を編集する UI がない。Definition の constructor は `{}` のまま (前回 Evidence 28, 29) | Inspector の patch 型 `IFunctionBindingComponentPatch` が execution / inputs / parameters / merge しか持たない。`applyFunctionBindingPatch` は `constructor: entry.constructor` をそのまま引き継ぐ (`common/inspector.ts`) | Editor UI.md §11 Binding Section Authoring (既存 Function Binding の constructor / execution / input / parameter / target / merge 等の詳細値は Registry-driven Component で編集する)。App Editer.md §15 Registry Conformance (constructor の default は Registry 側で指定可)、§17 (text の選択値は Primitive が列挙した値のみ) | Core (Editor / Inspector)。Application の Function 意味論は持たない | 要。constructor を function_registry の constructor 定義に従って Kind Dispatch で編集できるようにする。B-02 | constructor 値の保存・再読込・Conformance 違反の拒否・Build Definition への反映 (単体テストと GUI) |
| N-09 | Relation editor で型の合わない join 列が選択肢に出る。保存は拒否されるが editor 上は反応がなく、理由は App Editor > Diagnostics にのみ内部文言と relation UUID 付きで出る (前回 Evidence 17, 17b) | 保存拒否の理由を Control 近傍に返す経路がない (Inline Validation 未適用)。コード上の箇所は B-03 の実装時に特定する | Editor UI.md §6 Inline Validation (Registry 定義 Table / Column / Enum / Relation / Renderer の Save 時 reject 理由を対象 Control 近傍に利用者向け文言で表示)。§19 (UUID を Primary UI に出さない) | Core (Registry Editor) | 要。保存前検証と reject 理由の Inline 表示。B-03 | 型不一致の join で、Control 近傍の Inline Message と Save disabled を確認する。UUID を出さない (単体テストと GUI) |

### 2.2 Core汎用機能不足

| ID | 観測 | 原因 | 契約 | Authority / Boundary | 要否 / 修正対象 / 方針 | 検証条件 |
|---|---|---|---|---|---|---|
| N-05 / OQ-01 | 指定 Stack (EF Core, bcrypt, JwtBearer, MUI, Tailwind) の依存を Application から追加できない。**本工程で GUI 再現した**: 新しい空 Project で `functions/ui/package.json` を作成すると、Build Validation が `Application code 'functions/ui/package.json' maps to 'ui/package.json', which collides with the generated file 'ui/package.json'` を表示する ([p02](evidence/screenshots/p02-probe-package-json-validation.png)) | 生成 csproj は `Npgsql 8.0.3` 固定、生成 package.json は next / react / react-dom 固定 (`webProgramProjection.ts` の `CSPROJ` / `UI_PACKAGE_JSON`)。Application コードの配置規則 (`mapApplicationCodePath`) では、csproj のディレクトリにもその親にも置けない | App Editer.md §31 Application Code Integration (Extension Point に依存宣言の契約がない)。既存契約への違反ではない | Core (Build) が統合を担い、依存の内容は Application が持つ | 要。Application 依存宣言の汎用契約を新設する。B-04 | 宣言した依存が生成 csproj / package.json に決定的に統合される。不正な宣言と競合は Build Validation で拒否される |

### 2.3 Core操作性改善 (既存契約への違反ではない)

| ID | 観測 | 原因 | 契約 | 要否 / 方針 | 検証条件 |
|---|---|---|---|---|---|
| N-03 | 生成 API (`/api/tables/...`, `/api/definition`, `/api/functions/...`) は Application が何もしなければ認証なしで応答し、pass_hash を含む全列を返した (前回 R-41) | **本工程の probe で、既存の拡張点で保護できることを確認した** ([probe-result.txt](evidence/probe-n03/probe-result.txt))。`IApplicationModule.ConfigureServices` は `builder.Build()` の前に呼ばれる。Application が認証 scheme と `FallbackPolicy` を登録すると、ASP.NET Core 8 が認証・認可 middleware を自動で追加し、生成 endpoint は認証なしで 401 になる。ただし生成 `Program.cs` の `app.UseCors()` が自動追加の認可 middleware より後に置かれるため、CORS preflight (OPTIONS) も 401 になる。Application 側の policy で OPTIONS を通せば回避できる (variant 2: 204 と CORS ヘッダ) | App Editer.md §39 (認証・権限は Application の責務)、§31 Extension Point。生成 endpoint の保護方法は契約に書かれておらず、操作マニュアルにもない | Core の不具合ではない。拡張点を公開 Contract として明文化し、契約テストで固定する。CORS と認可の順序を生成コード側で整えるかは Owner 判断。B-05 (任意) と N-15 のマニュアル | 認証 policy を登録した Module で、生成 endpoint の未認証 401 と preflight 成功を生成コードの契約テストで確認する |
| N-08 | Enum 値一覧で label と value が連結して表示される (`Adminadmin`) | Registry Editor の値一覧が `.pae-tree` / `.pae-inspector` の外にあり、`span.pae-description` に style がなく、隣接 span として表示される (`browser/primitiveAppEditorRegistryEditor.ts`, `media/primitiveAppEditor.css`) | 明示の表示契約なし | 改善候補。B-06 | label と value が区別して表示される |
| N-10 | Raw Data grid の行が UUID 順で表示され、追加直後の行を見失う | 行順の規定がない | 明示の契約なし (§8 index は table / column の順序) | 改善候補。行順の規則は Owner 判断 (B-06 に含めるか別にする) | 規則どおりの順で表示される |
| N-12 | 空の Declaration を一時保存した後に正しい内容で保存しても、`Declaration is not JSON` がその後の Export ログに残る | **未確定**。Build Log は追記型の Bottom Panel 出力であり、履歴が残っているだけなのか、Export のたびに再報告されているのかを区別できていない | App Editer.md §30 (Declaration 変更の検知時に Scan)、Editor UI.md §14 Bottom Panel | GUI 再現で原因を確定してから判断する。Bundle 化は保留 | 再現手順で、正しい保存後の Scan 結果と Export 時のログ内容を確認する |
| N-14 | Export のたびに `compose-00N.yml` などの Scaffold が連番で増える | Deploy Configuration.md §5 の規則どおり (既存ファイルを上書きせず連番名で出力する) | 現行契約どおり | 変更する場合は §5 の design_change (例: 内容が同一なら出力しない)。Owner 判断。初期提案には含めない | — |

### 2.4 現行契約どおり (Core 修正不要)

| ID | 観測 | 判定根拠 | 扱い |
|---|---|---|---|
| N-02 | writable: false の列は Raw Data で入力できない。Application Definition に writable が含まれない | 入力拒否は実装済み Bundle `editor.data-ui` の契約と evidence どおり (editCell / insertRow で非 writable を拒否)。Definition の項目に writable を含める契約はない。サンプル仕様の writable は Application の reg.table_registry の列であり (D-01 の是正後)、App Editor の Definition は不要 | Core 修正不要。Authoring 時の writable の意味 (Raw Data に初期値を入れられないこと) を明確にするかは、Owner の判断で改善候補とする |
| N-06 | Definition に enum_registry の name / group_tags 等がない | サンプル仕様の enum は Application の reg.enum_registry (D-01)。Definition の内容は §31 の定義どおり | 撤回 (前回の Application 設計不適合に起因) |
| N-07 | Core Primitive (Aggregate) を Binding で使うと、executor の Program を Application が用意しないと Build できない | App Editer.md §17 Catalog Primitive Rules (Build は Code Primitive Program を生成せず、executor Program は include.functions で含める) | 現行契約どおり。負担軽減は改善候補 (Owner 判断)。サンプル仕様の aggregate 自体が未定義 (OQ-16) |
| N-11 | Build / Export の Raw Data 行ラベルが `Row N` | Bundle `build.deploy-row-label` (Issue #133 の design change) の決定どおり | 現行契約どおり |
| N-13 | App Explorer からファイルを作成できない | App Editer.md §39 Application Code Boundary (作成・編集 = Code OSS 標準 Explorer / Code Editor) | 現行契約どおり。マニュアルに記載する (N-15) |

### 2.5 操作マニュアル不足

| ID | 観測 | 根拠 | 方針 |
|---|---|---|---|
| N-15 | `docs/operation-manual/` に次の記載がない: Application Code Integration (`functions/*.cs`, `functions/ui/**`, IApplicationModule / IApplicationFunction / rendererComponents / routes)、Function Declaration (`*.function.json`)、unique / array 列、生成物の実際の Deploy 手順 (08 §10 は「未確認」)、生成 API の保護 (N-03) | `grep` による確認 (08-build-deploy.md L257 は「未確認」と明記) | マニュアルの更新。B-04 / B-05 の後に依存宣言と認証拡張点を含めて行う (core-fix-contracts.md §3) |

### 2.6 Application固有実装不良 / 実行環境

| ID | 分類 | 内容 | 扱い |
|---|---|---|---|
| N-16 | Application固有実装不良 | 追加完了メッセージを直後の再検索が消していた | 前回制作中に修正済み。再制作ではコードを流用しない |
| N-17 | Application固有実装不良 | dto join が join 先の全列 (pass_hash を含む) を返した | 前回の Application コードの欠陥。再制作では JSON Contract (IU-13 / IU-14) と OQ-08 の判断に従う |
| N-18 | Application固有実装不良 | 一般ユーザが role を変更できた | 前回の Application コードの欠陥。再制作では OQ-04 / OQ-07 の判断に従う |
| N-19 | 実行環境問題 | Playwright 同梱の headless shell が無く、Edge は即終了した | 検証環境のみ。ローカルの chromium-1228 を executable_path で指定する |

## 3. OQ-01〜OQ-19 の振り分け

| ID | 区分 | 行き先 |
|---|---|---|
| OQ-01 | Core汎用機能不足 | B-04 (Core roadmap) |
| OQ-02〜OQ-19 | Application要求仕様不足 | Core の roadmap から分離し、[application-decisions.md](application-decisions.md) で区分 (既存資料から確定可 / 技術判断 / Owner 判断) |

## 4. 本工程で取得した Evidence

| Evidence | 内容 |
|---|---|
| [evidence/screenshots/p01-probe-empty-project.png](evidence/screenshots/p01-probe-empty-project.png) | 再現用 Project (`probe-oq01-dependency`、制作用ではない) を GUI の Open Folder で作成 |
| [evidence/screenshots/p02-probe-package-json-validation.png](evidence/screenshots/p02-probe-package-json-validation.png) | Explorer の New File で `functions/ui/package.json` を作成し、Docker Compose (default) を選択したときの Build Validation の reject |
| [evidence/automation/](evidence/automation/) | 上記の GUI 操作スクリプト s80〜s85 (前回の `pae.py` / `lib*.py` で実行) |
| [evidence/probe-n03/](evidence/probe-n03/) | N-03 の probe。前回 Export 時の生成 API (`build/output/api`、Application コードを除く。生成ファイルの hash は `generated-files.sha256`) に probe 用 Module を1つ加えて local の .NET 8 SDK で実行した。`ProbeAuthModule.cs` は variant 2 (OPTIONS を通す policy)。variant 1 との違いは FallbackPolicy の1行 (`RequireAuthenticatedUser()`) のみ。probe コードは検証専用で、Application の制作物ではない |

## 5. PR #264 の監査指摘への対応 (旧報告の訂正)

前回の報告ファイル (`docs/verification/step6-production-51165eb/`) は観測 Evidence として変更せず、訂正をここに記す。

| 監査指摘 | 訂正 |
|---|---|
| 1. N-07 は §17 どおり | §2.4 で「現行契約どおり」に訂正 |
| 1. N-06 / Q-07: reg は Application 実行時 DB | §2.4 で N-06 を撤回。Q-07 は見落としと確定 (実装前監査 §8) |
| 1. 観測と未証明の Core 義務を区別 (N-02 / N-03 / N-05) | N-02 は現行契約どおり。N-03 は probe で既存の拡張点による保護を確認し、操作性改善に訂正した。前回の「ミドルウェア追加手段もない (推測)」は誤り。N-05 は GUI 再現で確定 |
| 1. Q-04 の未定義範囲 | 実装前監査 §8 で、未定義は log の start / end / status 列の対応のみと訂正 |
| 2. 未認証拒否の passed は custom API / page のみ | 旧 §6.1 の「private 未認証拒否 passed」は、custom API と page に限った部分的な成功。生成 API は R-41 で未認証のまま公開されており、失敗として扱う |
| 2. DB 定義 passed は過大 | 旧 §6.1 の「DB 定義 passed」は誤り。reg (EF Core) と trigger は未実装、bcrypt / JwtBearer / MUI / Tailwind は代替 (D-01〜D-03)。要求仕様としては failed (代替) / not_executed |
| 2. 観測テストを要求の成功にしない (R-10 / R-21 / U-20 / R-41 / R-42) | これらは blocked 挙動または不具合の再現の確認であり、要求の充足ではない。Raw 結果 (JSON) はそのまま保持する |
| 2. §6.2 の lost / 承認 / ユニーク品 | R-30 は承認のない lost の拒否、R-31 は status のみを確認した。losted の記録と、承認済み await stock の lost は未確認。aggregate は count のみ (constructor を変更できない N-04)。Q の暫定選択に依存する項目は暫定であり、要求の充足ではない |
| 2. §7.4 の説明 | `runtime-ui-verify-run1.log` は2回目 (18/20、U-15 / U-19 失敗) の記録である。U-09 で停止した1回目のログは保存されていない (**unavailable**)。Q-15 の 409 は暫定モデル下での観測された不一致であり、単なるテスト期待値の誤りではない |
| 3. 再現性 | Application の commit は `a169997ce0f7c4505746dc4284c118508be9d975` (tk-ud/business-management-app、branch `step6-production-51165eb`)。<br>テスト用認証情報ファイルの schema は `{ "purpose": str, "admin": { "id": str, "password": str, "pass_hash": str } }`。置き場所はリポジトリ外 `E:/User/AppEditer/pae-step6-r2/seed-config/test-credentials.json` で、検証者ごとに置き換える。<br>admin の pass_hash は Raw Data に GUI で入力した (s33)。値はリポジトリ外で Application の PasswordHash 形式で作成したが、**作成手順は記録しておらず unavailable**。<br>author.py は `author-list.txt` だけを読む。全 18 ファイルを作成するときは `author-list-all.txt` の内容を `author-list.txt` に置いて実行する。修正したファイルだけを再作成するときは、その path だけを `author-list.txt` に置く (前回の最終状態は `ui/application/CrudSearch.tsx` の1行)。author.py の BASE / PROJ は検証者の path に置き換える。<br>DB の初期化は `docker compose -p step6r2 -f compose.yml down -v` の後に up。 |

開始条件の逸脱 (GUI 作業開始時に main CI の一部が実行中だった) は、前回報告の開示をそのまま維持する。

## 6. 次工程

> **更新 (Step 7 design_change):** 1 と 2 は PR #264 で実施した。Owner 決定 C-1〜C-9 に従い、修正契約を設計SSOTと roadmap.yaml section "Step 6 Re-verification Fixes (51165eb)" に追加した (9 Bundle、status not started)。N-12 は原因未確定のため Bundle に含めず、観測事実を本書 §2.3 に保持する。OQ-02〜OQ-19 は本PRの対象外。

1. 本書と [core-fix-contracts.md](core-fix-contracts.md) / [application-decisions.md](application-decisions.md) の独立監査と、Owner 判断を待つ。
2. 承認後、Core 修正契約を design_change PR で設計資料と roadmap.yaml に追加する (本PRでは追加しない)。
3. design_change のマージ後、Tool First (roadmap.next → 実装 → テスト → roadmap.complete) で 1 Bundle ずつローカルで実装する。
4. 修正後に Step 4 の GUI Regression Run を行い、確定した Application 要求仕様と JSON Contract に従って空の Project から Step 6 を再実施する。
