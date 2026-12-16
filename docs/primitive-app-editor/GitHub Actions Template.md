# GitHub Actions Template

> **状態:** 採用（Issue #293 Owner決定。roadmap section "GitHub Actions Template (Issue #293)" に登録。Bundle配分は§10、決定事項は§11）  
> **Authority:** GitHub Actions Template仕様SSOT（GitHub Actions Template Definition / Editor共通GitHub Actions Template Registry / Workflow Scaffold / 組込みTemplate Directory Tree Projection / 検証契約）  
> **対象:** `github-actions.template-registry` / `github-actions.template-document-boundary-fix` / `github-actions.directory-tree-concurrency-fix` / `github-actions.template-ui` / `github-actions.directory-tree-verification` / `tooling.gui-maps-github-actions-template`  
> **目的:** Application制作時に、Editor共通Template Registryに登録されたGitHub Actions Workflow Templateを選択し、Project Working Directoryの`.github/workflows/`へ明示的にScaffoldできること。初期の組込みTemplateとして、AIによるApplication Repository探索を補助するDirectory Tree Projection（単一の`directory.json`）を提供する。

## 1. Purpose / Scope

```text
GitHub Actions Template (Editor共通GitHub Actions Template Registry)
                  +
     Scaffold Selection (Template ID + Workflow file名)
                  |
                  v
              Validate
                  |
                  v
  Workflow Scaffold (<Working Directory>/.github/workflows/<file>.yml。既存fileを上書きしない)
                  |
                  v
  利用者が通常のCode Editorで編集 / git commit / push   <- Editorは関与しない
                  |
                  v
  GitHub Actions (Application Repository上で実行)
                  |
                  v
  directory.json (組込みTemplateの場合。最新Directory Tree参照用Projection)
```

### Scope

- **対象:** Editor共通GitHub Actions Template Registry（組込み / 利用者定義Templateの一覧・登録・編集・複製・削除・Validation）、Templateの選択と明示的なWorkflow Scaffold、組込みTemplate Directory Tree Projectionの定義と検証。
- **参考にする既存契約:** `Deploy Configuration.md` §3.3 Editor共通Template Registry / §4 Template Registrar の責務分離・操作体系（一覧・選択・Inspector・Validation表示、組込みは読取専用、id予約、Service経由の原子的書込み）。Deploy Template契約自体は変更しない。
- **対象外（Issue #293 Scope外）:** Editor内のDirectory Scan / Directory Registry / SQLiteへのDirectory情報保存、Finder / 専用MCP / 独自差分管理・履歴・ログ、GitHub操作（commit / push / API）・Workflow実行のEditor内統合、Directory Template Registry / Agent Tool Template Registry等の追加、Application READMEの自動生成・上書き、Directoryの内容・責務をAIで推測する機能。

## 2. Authority / Boundary

| 対象 | Authority / 責務 |
|---|---|
| Editor共通GitHub Actions Template Registry | プロジェクト横断のWorkflow Template管理（§4）。Deploy Template Registry・Application Registry（`table_registry`等）・`project.sqlite`・`build.configuration.json`とは保存先・Authority・id空間を共有しない |
| Editor Scaffold | 登録済みTemplateからWorkflow fileを1件生成する（§6）。生成までを担当する |
| Scaffold済みWorkflow file | Application RepositoryのfileでありDerived Outputではない。生成後は利用者が通常のCode Editorで編集してよく、Editorは再生成・上書き・追跡しない |
| Application Repository | 実際のDirectory構造の正本（Git管理下のtree） |
| GitHub Actions | pushを契機にDirectory Treeを取得し、JSONへ投影・更新する（§7） |
| `directory.json` | 1 Projectにつき1個の最新Directory Tree参照用Projection。正本ではない |
| Git / GitHub | 差分・履歴・Workflow実行ログ |
| Application README | Projectionの保存先・JSON構造・Bash / jqによる探索方法の案内。記載は利用者が行う（§8） |

```text
Editor
  -X-> git add / commit / push、GitHub API呼出し、Workflowの実行・監視
  -X-> Working DirectoryのDirectory Scan結果をRegistry / project.sqliteへ保存
  -X-> 既存Workflow fileの上書き・削除・改名
  -X-> Application READMEの生成・上書き
  -X-> Scaffold済みfileをTemplateのAuthorityとして逆読込み

GitHub Actions Template / Scaffold
  -X-> table_registry / Build Configuration / Deploy Selectionの再定義・書き戻し
  -X-> <Project>/build/ (Application Output) への出力
```

**既存仕様との整合:** `.github/`はApplication Repositoryのfileであり、`App Editer.md` §3 Project Working DirectoryのFunction Scan / Asset Scan対象（`functions/` / `scripts/` / `assets/`）にも、§32 Persistence BoundaryのAuthoring Persistent（Registry / Raw Data）にも含めない。Build / Export（`App Editer.md` §31）は`.github/`を出力・参照しない。

## 3. Definition Schema

### 3.1 GitHub Actions Template Definition Schema

組込みTemplate・利用者定義Templateに共通の確定Schema。Validation（§9）、Scaffold（§6）、Template EditorのControl（§5.2）はこのSchemaのみを根拠とする。Templateは固定のWorkflow本文を持ち、Scaffold時の値上書き（パラメータ・変数置換）を持たない。詳細設定はScaffold後に利用者が生成fileを直接編集する（`Deploy Configuration.md` §3.1 旧契約の廃止と同じ方針）。

```yaml
github_actions_template:
  id: directory-tree-projection
  label: Directory Tree Projection
  description: Push to the default branch updates directory.json with the Git tree
  workflow_file: directory-tree-projection.yml
  workflow: |
    name: Directory Tree Projection
    on:
      push:
      ...
  readme_example: |
    ## Directory Tree
    ...
```

#### Key定義

| Path | 必須 | 型 / 許容値 |
|---|---|---|
| `github_actions_template` | 必須 | mapping。文書rootの唯一のkey |
| `github_actions_template.id` | 必須 | string。`^[a-z][a-z0-9-]{0,62}$` |
| `github_actions_template.label` | 必須 | string。1〜128文字、改行なし |
| `github_actions_template.description` | 任意 | string。省略時は空 |
| `github_actions_template.workflow_file` | 必須 | string。既定のScaffold file名。`^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}\.(yml\|yaml)$`（このpatternのみで判定する）。patternがpath区切り（`/` `\`）を許さず先頭を英数字に限るため、`.` / `..`等のpath segment・隠しfileにはならない。file名中の連続`.`（例 `a..b.yml`）はpath traversalにならないため許可する |
| `github_actions_template.workflow` | 必須 | string。Workflow本文（§3.2）。Scaffoldはこの文字列をそのまま書く |
| `github_actions_template.readme_example` | 任意 | string（Markdown）。Application READMEへの記載例（§8）。省略時は空 |

#### 未知Key / 文書形式の境界

- 上表に無いkeyは、root・`github_actions_template`のすべての階層でValidation reject（無視・保持しない）。型不一致・必須keyの欠落も同様にrejectし、該当Pathを診断に含める。
- Template文書はUTF-8のYAML 1.2単一文書とする。複数文書、anchor / alias / merge key、明示tagはreject。commentは書き出し時に保持しない。
- anchor（`&`）/ alias（`*`）/ 明示tag（`!`）の判定はnodeの開始位置のtokenのみを対象とする。nodeの開始位置は、行頭（indent後）、mapping値の`:`+空白の後、block sequenceの`-`+空白の後、explicit key `?`+空白の後、flow collectionの`[` / `{` / `,`（後続空白を含む）の後であり、そこから始まる`&name` / `*name` / `!tag`（`!!type`・`!<...>`を含む）をrejectする。quote外のplain scalarの途中に現れる`&` / `*` / `!`（例 `description: R & D tools`、`description: Update *.md files`、`label: Hello !`）は値の一部であり、YAML 1.2上も有効なのでrejectしない（Issue #350）。quoted scalar・literal / folded block scalar・comment内の文字は判定しない。
- 書き出しは上表のkey順・2 space indent、`workflow` / `readme_example`はliteral block scalar（`|`）、省略可能keyは空でない場合のみ出力し、同じDefinitionから同じbyte列を生成する。
- `origin`（builtin / user）はTemplate本体に保存しない導出値である（§4）。

### 3.2 Workflow本文の検証

EditorはGitHub Actionsの完全なSchema検証・実行可能性の保証を行わない。Scaffoldの安全性と最小構造のみを検証する。

- `workflow`はUTF-8のYAML 1.2単一文書として解析でき、rootがmappingである。
- rootに`on`・`jobs`・`permissions`の3 keyがある。`jobs`は1件以上のmapping。`permissions`を必須とするのは、Repository設定ごとに既定値が異なる`GITHUB_TOKEN`の権限をTemplate側で明示させるためである（最小権限）。
- 改行はLFに正規化し、末尾は改行1つで終わる（Scaffoldの決定性）。
- 機密値（token・password・秘密鍵）をTemplateに書かない。Secretが必要なWorkflowは`${{ secrets.<NAME> }}`参照のみを使い、値の設定は利用者がGitHubで行う。

## 4. Editor共通GitHub Actions Template Registry

```yaml
editor_github_actions_template_registry:
  scope: Editor共通（プロジェクト横断）
  authority: Editor GitHub Actions Template Registry
  persistence: "<Editor global storage (IUserDataProfilesService.defaultProfile.globalStorageHome)>/primitive-app-editor/github-actions-templates/<id>.yml"
  separation:
    - Deploy Template Registry（deploy-templates/）と保存先・id空間を共有しない（同じidが両Registryに存在してよい）
    - Application Registry・project.sqlite・build.configuration.json・プロジェクト固有config/を保存先としない
    - 構造・共通処理機構（YAML文書検証・temp file + moveによる原子的書込み・unsafe名の拒否）の再利用は許容する
  entry: §3.1に従う1 Template
  id:
    rule:
      - Registry内で一意
      - 組込みTemplateのidは予約済み。同じidの利用者定義Templateはreject（上書き・shadowingしない）
  origin: builtin | user   # 保存しない導出値。Editor同梱 = builtin（読取専用、保存先に書かない）、利用者登録 = user
  builtin:
    - directory-tree-projection   # §7
```

- **選択肢:** Scaffoldに使えるのはRegistryに登録され、かつValidなTemplateのみ。Registry外のfile・Project内のWorkflow fileをTemplateとして参照しない。
- **名前解決:** 同一idの共存を許さないため優先順位は存在しない。idは完全一致で1件に解決する。組込みTemplateを変更したい場合は「複製」で新しいidの利用者定義Templateを作る。
- **Invalid:** §3 / §9を満たさないTemplate（保存先で直接書き換えられた文書等）は一覧に`Invalid`として表示し、Scaffoldに選べない。操作は削除のみ。
- **Mutation経路:** 作成・編集・複製・削除はGitHub Actions Template Service経由で行い、Validationを通過した内容のみ原子的に書き込む。UIから保存先を直接書き換えない。保存失敗時はRegistryを変更しない。Mutationは直列化する。編集でidは変更できない。組込みTemplateの編集・削除はrejectする。
- **既存Scaffoldへの影響:** Templateの編集・削除はScaffold済みfileに影響しない（Editorは生成fileを追跡しない）。Scaffold Selectionは永続化しないため（§6.1）、削除で参照切れになる永続状態はない。

## 5. UI / Registrar Integration

### 5.1 UI配置

UI Placementは`Editor UI.md` §3 / §9 / §10 / §13 / §15に従い、Deploy Template Registrar（`Deploy Configuration.md` §4 Template Registrar）と同じ操作体系を取る。

```text
Primary Side Bar / Build
  -> "GitHub Actions Templates" group: 一覧（builtin / user / Invalidを区別）
  -> New / Duplicate / Delete、Editor Areaで開く
  -> "Scaffold Workflow" (Projectが開いていない場合はdisabled)

Editor Area / GitHub Actions Template Editor
  -> §3.1 Schemaから導出したControl
  -> builtinは読取専用表示
  -> 保存はValidation通過時のみ（Service経由）

Editor Area / GitHub Actions Scaffold
  -> Template選択（Validなbuiltin + user）
  -> Workflow file名（既定 = workflow_file、変更可）と生成先 .github/workflows/<file> の表示
  -> 生成内容の読取専用表示
  -> Validation表示
  -> Scaffoldの明示操作、生成後に生成fileをCode Editorで開く操作
  -> readme_exampleの表示とCopy操作（§8）

Secondary Side Bar / Inspector
  -> 選択中Templateの補足情報（origin / id / label / workflow_file / Valid・Invalidと理由）

Bottom Panel
  -> Template Validation / Scaffold Log / Diagnostics
```

- Primary Side BarはDiscovery / Navigation / Selectionに留め、Template編集とScaffoldはEditor Areaで行う。
- Code OSSの既存extension point（View / Editor Pane / Command / Inspector）をPrimitive App Editorの既存登録経路で利用し、Code OSS本体を改変しない。

### 5.2 Template Editor Control

| Key | Control |
|---|---|
| `id` | text（新規作成時のみ編集可。複製時はQuick Inputで入力） |
| `label` / `description` / `workflow_file` | text |
| `workflow` / `readme_example` | 複数行text（monospace）。構文強調は要求しない |

SaveはDraftがValidの場合のみenabled。Validation結果（Path・理由）はSurface内とBottom Panel Diagnosticsに表示する。

## 6. Workflow Scaffold

### 6.1 Selection

- Scaffold Selectionは`template_id`とWorkflow file名のみで、GitHub Actions Scaffold Surfaceの一時状態とする。`build.configuration.json`・`project.sqlite`・Registryへ保存しない（Build / Export Configurationの一部ではない）。Project切替・Closeで破棄する。
- file名の既定値はTemplateの`workflow_file`。利用者はScaffold前にfile名だけを変更できる（§3.1と同じpattern）。

### 6.2 Validation

- `template_id`がRegistryに存在し、Validである。
- Projectが開いている（Working Directoryが解決済み）。
- file名が§3.1 `workflow_file`のpatternを満たす。
- 生成先は`<Working Directory>/.github/workflows/<file名>`のみ。既存の`.github` / `.github/workflows`がsymbolic linkである、またはrealpathがWorking Directory外に解決される場合はreject（path逸脱）。
- **衝突:** `.github/workflows/`に、拡張子（`.yml` / `.yaml`）を除いた名前が大文字小文字を区別せず一致するfileが存在する場合はreject（例: `directory-tree-projection.yaml`が存在すれば`directory-tree-projection.yml`は衝突）。
- 衝突時に連番名へ自動退避しない。`Deploy Configuration.md` §5の連番規則と異なるのは、同じWorkflowの複製が同じeventで重複実行されるためである。利用者は別のfile名を指定するか、既存fileを自分で編集・削除する。

### 6.3 書込み

- 明示的なScaffold操作でのみ書く。Validation失敗時は書かない。
- 内容はTemplateの`workflow`文字列（§3.2の正規化後）と同一のbyte列。同じTemplateからは同じ内容を生成する。
- `.github/workflows/`が無ければ作成する。fileは同じdirectory内のtemp fileへ書いてから、既存fileが無い場合に限りrenameする。Validation後に同名fileが現れた場合は中止して診断し、上書きしない。
- 結果（採用path / 成功 / 失敗理由）をBottom Panelへ記録する。生成後、Editorは`git add` / commit / pushもWorkflowの実行もしない。次の操作（commit / push、GitHubのRepository設定）はSurfaceとLogで案内のみ行う。

## 7. Directory Tree Projection

組込みTemplate `directory-tree-projection`（`workflow_file: directory-tree-projection.yml`）。Application RepositoryへのpushでGit管理下のDirectory Treeを`directory.json`へ投影する。

### 7.1 実行契約

```yaml
name: Directory Tree Projection
on:
  push:
    paths-ignore:
      - directory.json
  workflow_dispatch:
permissions: {}
concurrency:
  group: ${{ github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.actor != 'github-actions[bot]' && 'directory-tree-projection' || format('directory-tree-projection-{0}', github.run_id) }}
  cancel-in-progress: false
jobs:
  project:
    if: github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.actor != 'github-actions[bot]'
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@<full commit SHA>   # 実装時に固定しevidenceへ記録
        with:
          ref: ${{ github.event.repository.default_branch }}
          fetch-depth: 1
      - name: Project directory tree
        shell: bash
        env:
          BRANCH: ${{ github.event.repository.default_branch }}
        run: |
          # §7.2 生成 / §7.3 更新・並行実行 を満たすscript (github-actions.template-registryで実装)
```

- **対象branch:** Repositoryのdefault branchのみ（branch名を埋め込まず`github.event.repository.default_branch`で判定）。`workflow_dispatch`は初回生成・再生成用で、default branchに対してのみ実行する。
- **権限:** workflow全体は`permissions: {}`、jobは`contents: write`のみ。追加tokenはjobの`GITHUB_TOKEN`のみを使い、PAT / GitHub App tokenを使わない。
- **concurrency group:** 固定名`directory-tree-projection`のgroupに入るのは、jobの`if`と同じ条件（default branchへのref、かつ`github-actions[bot]`以外のactor）を満たすrunのみとする。それ以外のrun（default branch以外へのpush、default branch以外のrefへの`workflow_dispatch`。jobはskipされる）は`run_id`による一意のgroupへ入れ、固定groupに入らない。concurrencyはrun作成時に評価され、GitHubは1 groupにin-progress 1件 + pending 1件のみを保持し、新しいrunのqueueで既存pendingをcancelするため、jobがskipされるrunが固定groupに入るとdefault branchのpending runをcancelし、最新treeが投影されないまま残る（Issue #349）。固定group内でdefault branchのpending runが後続のdefault branch runに置き換わることは許容する（後続runは§7.3により起動時点の最新commitから生成するため）。
- **再帰実行の防止（3重）:** (1) `GITHUB_TOKEN`によるpushは新しいWorkflow runを起動しない（GitHubの仕様）、(2) `directory.json`のみを変更するpushは`paths-ignore`で起動しない、(3) `github-actions[bot]`によるrunはjobの`if`で実行しない。
- **禁止:** force push、`--no-verify`等による保護規則の迂回、branch protection / ruleset設定の変更、Git管理外fileの読取り。default branchがpushを禁止する保護規則を持つ場合はpushが拒否されてrunが失敗し、`directory.json`は更新されない（Application READMEで案内する、§8）。
- **Action:** 外部Actionは`actions/checkout`のみ、full commit SHAで固定する。runnerは`ubuntu-24.04`に固定し、生成scriptはrunner同梱の`bash` / `git` / `python3`のみを使う（追加packageを導入しない）。

### 7.2 生成（Directory Tree → JSON）

- 入力は生成対象commit `P`（§7.3）の`git ls-tree -r -z --full-tree P`のみ。Working Treeの未追跡file・`.gitignore`対象・Git管理外の一時file・file内容（blob）は読まない（秘密情報の内容を収集しない）。
- Repository直下の`directory.json`自身は投影に含めない。
- 種別: mode `100644` / `100755` = `file`、`120000` = `symlink`（link先は記録しない）、`160000` = `submodule`（中へ再帰しない）。directoryはpathから導出する（Gitは空directoryを持たない）。
- pathがUTF-8として不正な場合は推測・置換せずrunを失敗させる。
- commit SHA・時刻・実行者を含めない（含めると毎push変更となり「変更がある場合のみcommit」が成立しないため。これらはGit / GitHubの履歴が保持する）。

```json
{
  "format": "primitive-app-editor.directory-tree",
  "version": 1,
  "root": {
    "name": "",
    "path": ".",
    "type": "directory",
    "children": [
      {
        "name": "README.md",
        "path": "README.md",
        "type": "file"
      },
      {
        "name": "src",
        "path": "src",
        "type": "directory",
        "children": [
          {
            "name": "main.ts",
            "path": "src/main.ts",
            "type": "file"
          }
        ]
      }
    ]
  }
}
```

| Key | 内容 |
|---|---|
| `format` | 固定値 `primitive-app-editor.directory-tree` |
| `version` | 固定値 `1`。構造を変える場合のみ上げる |
| `root` | Repository rootのnode（`name: ""`、`path: "."`） |
| node `name` | path最終要素 |
| node `path` | Repository root相対path（`/`区切り、先頭`./`なし） |
| node `type` | `directory` / `file` / `symlink` / `submodule` |
| node `children` | `type: directory`のnodeは常に持つ（子が無い場合は空配列`[]`、省略しない）。`directory`以外のnodeはKey自体を持たない。要素は`name`のUnicode code point順（UTF-8 byte順と同じ） |

- 子を持たないdirectoryはrootのみ（Gitは空directoryを持たないため、root以外のdirectoryは必ず子を持つ）。Repositoryが`directory.json`以外のfileを持たない場合、rootは`"children": []`となる（空配列は改行を挟まず`[]`と書く）。
- 出力はUTF-8（非ASCIIをescapeしない）、key順は上表の順、2 space indent、LF、末尾改行1つ。同じtreeから同じbyte列を生成する。
- 全体置換のみ。Directory追加・削除・移動は次の全体生成に自然に反映する。差分・個別recordの更新（UPSERT）・SQLite・JSON独自の履歴 / logは持たない。

### 7.3 更新・並行実行

```text
loop (最大5回):
  P = origin/<default branch> の最新commit を fetch (depth 1) して detached checkout
  JSON = §7.2(P)
  P:directory.json が JSON と byte一致 -> commitせず成功終了
  directory.json = JSON、commit (author github-actions[bot]、親 P)
  git push origin HEAD:refs/heads/<default branch>   # non-force
    成功 -> 成功終了
    non-fast-forward拒否 -> 次のloopで新しい最新commitから再生成
5回とも拒否 -> 失敗終了 (logに理由)。固定concurrency group（default branchのrunのみ、§7.1）で待機中の後続runが最新状態を投影する
```

- **不変条件:** commitされる`directory.json`は常にそのcommitの親`P`のtree（`directory.json`自身を除く）の投影であり、run起動時のevent commitではない。これにより、遅れて実行されたrunが新しい状態を古いsnapshotで上書きしない。
- `concurrency`（`cancel-in-progress: false`、§7.1の固定groupにはdefault branchのrunのみが入る）で同じRepositoryのdefault branchのrunを直列化し、non-force pushの拒否を再生成で扱うことで、並行pushと実行中runの競合でも古いsnapshotが勝たない。
- 変更がない場合はcommit / pushしない。

## 8. Application READMEの案内

Editorは`readme_example`をGitHub Actions Scaffold Surfaceに表示し、Copy操作（clipboard）と「Application READMEに追記してcommitする」手順の案内のみを提供する。READMEの生成・追記・上書きは行わない。組込みTemplateの`readme_example`は少なくとも以下を含み、§10の検証で各コマンドの出力を確認する。

````markdown
## Directory Tree (directory.json)

`directory.json` はdefault branchへのpushごとにGitHub Actions (`.github/workflows/directory-tree-projection.yml`) が更新する、Git管理下のDirectory Treeの参照用Projectionです。正本はRepositoryのtreeであり、手動で編集しません。default branchがpushを禁止する保護規則を持つ場合は更新されません。

- 構造: `{"format": "primitive-app-editor.directory-tree", "version": 1, "root": <node>}`。nodeは `name` / `path` (root相対) / `type` (`directory` | `file` | `symlink` | `submodule`) / `children` (directoryのみ)。

```bash
# すべてのdirectory
jq -r '.. | objects | select(.type == "directory") | .path' directory.json
# 指定directory直下の項目 (種別と名前)
jq -r --arg d src '.. | objects | select(.path == $d) | .children[] | "\(.type)\t\(.name)"' directory.json
# 指定directory配下のすべてのfile
jq -r --arg d src '.. | objects | select(.type == "file" and (.path | startswith($d + "/"))) | .path' directory.json
# 名前でpathを探す
jq -r --arg n main.ts '.. | objects | select(.name == $n) | .path' directory.json
```
````

## 9. Validation

| 段階 | 内容 | 結果 |
|---|---|---|
| Template Validate | §3.1 Key定義・文書形式、§3.2 Workflow本文、id予約（user Templateが組込みidを使わない） | Invalid表示 / Save disabled / Scaffold選択不可 |
| Scaffold Validate | §6.2（Template解決、Project、file名、path逸脱、衝突） | Scaffold disabled、診断にPathと理由 |
| Scaffold Write | §6.3（非上書きrename、書込失敗） | 中止・診断。既存fileを変更しない |

診断はUUIDを含まず、Template id・Key Path・Project相対path・理由で表す。

## 10. Bundle / Verification

```text
github-actions.template-registry (not started)
  -> §3 Schema、§9 Validation、§4 Registry（file store・builtin・Service Mutation）、§6 Scaffold Service（UI非依存）
  -> 組込み directory-tree-projection（§7 Workflow本文・生成script、§8 readme_example）
  -> depends_on build.deploy-template-registrar（共通処理機構の再利用元）

github-actions.template-document-boundary-fix (not started)
  -> §3.1 anchor / alias / tag判定をnode開始位置のtokenに限定（plain scalar途中の`&` / `*` / `!`を許可）（Issue #350）
  -> depends_on github-actions.template-registry

github-actions.directory-tree-concurrency-fix (not started)
  -> §7.1 組込みWorkflowのconcurrency groupをjobの`if`と同じ条件のrunのみ固定名、それ以外は`run_id`で一意にする（Issue #349）
  -> depends_on github-actions.template-registry

github-actions.template-ui (not started)
  -> §5.1 / §5.2 UI（Side Bar group、Template Editor、Scaffold Surface、Inspector、Bottom Panel）、UI Marker
  -> depends_on github-actions.template-registry, workbench.views, editor.inspector

github-actions.directory-tree-verification (not started)
  -> 検証用Application Repositoryでの実GitHub Actions実行による§7契約の検証とevidence
  -> depends_on github-actions.template-registry, github-actions.directory-tree-concurrency-fix, github-actions.template-ui
tooling.gui-maps-github-actions-template (not started)
  -> GUI Debug Tool.md §17 designed_pending (GitHub Actions Template) の2 CheckpointのGUI Map YAML作成とdesigned blockへの移動
  -> depends_on github-actions.template-ui, tooling.gui-debugger
```

### 検証契約

- **単体・契約テスト（`github-actions.template-registry`）:** Schema（各Key・未知Key・文書形式・書出しの決定性）、Workflow本文の最小構造（`on` / `jobs` / `permissions`欠落のreject）、file store（原子的置換・unsafe名・Deploy Template保存先との分離）、Service（id予約・一意・builtin読取専用・id不変・保存失敗時不変・直列化）、Scaffold（path逸脱・symbolic link・`.yml` / `.yaml`と大文字小文字の衝突・Validation後に現れた同名fileを上書きしない・内容のbyte一致と決定性・`.github/workflows`の作成）、組込みWorkflowの静的契約（`permissions: {}` + job `contents: write`、`concurrency`（§7.1のgroup式・`cancel-in-progress: false`）、`paths-ignore`、`if`、`actions/checkout`のfull SHA固定、force pushを含まない）。
- **修正の単体・契約テスト（`github-actions.template-document-boundary-fix`）:** plain scalarの途中の`&` / `*` / `!`（`description: R & D tools`、`description: Update *.md files`、`label: Hello !`等）を含むTemplate文書がValidで値が保持されること、node開始位置の`&a` / `*a` / `!tag` / `!!str`（mapping値・sequence要素・flow collection要素・行頭key）が該当行を含む診断でrejectされること、quoted scalar・block scalar・comment内の記号を判定しないことを検証する。既存のSchema・書出し・Registryテストは変更せず通ること。
- **修正の静的契約テスト（`github-actions.directory-tree-concurrency-fix`）:** 組込みWorkflowの`concurrency.group`が§7.1の式と一致し、固定名`directory-tree-projection`の条件がjobの`if`と同じ条件であること、それ以外は`github.run_id`を含む一意値であること、`cancel-in-progress: false`を維持することを検証する。生成step scriptは変更せず、生成script conformanceは変更なしで通ること。
- **生成script conformance（`github-actions.template-registry`、test/node）:** 組込みTemplateの`workflow`から生成stepのscriptを取り出し、local bare repository + cloneで実行する（scriptを書き換え・skipしない）。初回生成、`directory.json`以外のfileが無いRepositoryでのroot `"children": []`、Directory追加・削除・移動後の全体置換、変更なし時にcommitしない、`directory.json`自身・未追跡file・`.gitignore`対象・blob内容を含まない、symlink / submoduleの種別、出力の決定性、別cloneが先にpushした状態でのnon-fast-forward拒否から最新commitで再生成して成功、拒否が続く場合の失敗終了。§8の各jqコマンドを生成JSONに実行して期待出力と一致することも検証する。
- **UI（`github-actions.template-ui`）:** Surface Model / Service連携の単体・統合テスト（builtin読取専用、不正値でSave disabled、Duplicate、Delete確認、Invalid表示、Scaffold Validation表示、Scaffold成功後のLogと再Validationでの衝突表示、Projectなし時のdisabled、Project切替でSelection破棄）。GUI上の観測は`GUI Debug Tool.md` §17の`cp.build.github-actions-template-registrar` / `cp.build.github-actions-scaffold`へ委ね、Bundle完了条件にしない（README GUI Verification Cycle）。
- **実GitHub検証（`github-actions.directory-tree-verification`）:** Ownerが用意する検証用Application Repository（本Repository以外。Code OSSのtreeを投影しない）に、Editor Scaffold Serviceで生成したWorkflowをcommit / pushし、GitHub Actionsのrun結果で以下を確認する: 初回 / `workflow_dispatch`の生成、Directory追加・削除・移動の各push後に`directory.json`全体が正しいこと、file内容のみを変更したpush（Directory Tree不変）でcommitが作られないこと、bot commitがrunを起動しないこと（run一覧で1 push = 1 run）、短時間に連続した複数pushの後に最終的な`directory.json`が最新treeと一致し古いsnapshotで上書きされていないこと、default branchのrun実行中にdefault branchへpush（pending run）した後でdefault branch以外へpushしても、そのpending runがcancelされず最終的な`directory.json`が最新treeと一致すること（Issue #349）、force pushが無いこと、§8の検索例が更新後のJSONで動作すること。evidenceにrun id / URL、commit SHA、JSONと`git ls-tree`の比較結果を記録する。検証Repositoryまたは実行権限が無い場合は未実行として記録し、成功扱いしない（Bundleは`partial`のまま）。

## 11. Decisions

| # | 論点 | 決定 |
|---|---|---|
| 1 | Templateの保存先・Authority | Editor共通GitHub Actions Template Registry（global storage `github-actions-templates/`）。Deploy Template Registry・Application Registry・`project.sqlite`と分離し、共通処理機構のみ再利用（Issue #293） |
| 2 | Templateの値上書き | 持たない。Templateは固定のWorkflow本文、Scaffold後に利用者がCode Editorで編集（Deploy Templateの`parameters`廃止と同じ方針） |
| 3 | Scaffoldの衝突 | 同名（拡張子・大文字小文字を同一視）が存在すればreject。連番へ自動退避しない（重複Workflowの二重実行を避ける） |
| 4 | Scaffold Selectionの永続化 | しない（Surfaceの一時状態）。Build Configurationを変更しない |
| 5 | Projectionの形式 | Repository直下の単一`directory.json`（Owner最終決定。SQLiteを採用しない）。nested tree + 各nodeのroot相対`path`、commit SHA・時刻を含めない |
| 6 | 対象branch | default branchのみ（`github.event.repository.default_branch`で判定） |
| 7 | 再帰・並行対策 | `GITHUB_TOKEN`のみ + `paths-ignore` + bot actor除外、`concurrency`直列化 + 最新commitから生成 + non-force push拒否時の再生成（最大5回） |
| 8 | README | `readme_example`の表示・Copyのみ。EditorはREADMEを生成・上書きしない |
| 9 | 実GitHub検証の環境 | Owner提供の検証用Repository。未提供・未実行は成功扱いしない |
| 10 | `workflow_file`のpattern | §3.1のpatternのみで判定する。path segment `.` / `..`はpatternで排除済みのため、file名中の連続`.`（`a..b.yml`）は許可する（Issue #301） |
| 11 | 空rootの`children` | `directory` nodeは常に`children`を持ち、子が無ければ`[]`。生成JSONの決定性のため省略しない（Issue #301） |
| 12 | anchor / alias / tagの判定範囲 | nodeの開始位置のtokenのみ。plain scalar途中の`&` / `*` / `!`は値の一部として許可する（YAML 1.2準拠、Issue #350） |
| 13 | concurrency groupの範囲 | jobの`if`と同じ条件のrunのみ固定group `directory-tree-projection`、それ以外は`run_id`による一意group。skipされるrunがdefault branchのpending runをcancelしない（Issue #349） |
