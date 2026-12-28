# GUI Debug Tool

Roadmap Driven GUI Debug Tool仕様の詳細SSOT。

```yaml
authority:
  scope: "Roadmap Driven GUI Debug Tool specification (Detail SSOT)"
  implemented_by: "tooling.gui-debugger (./roadmap.yaml)"
  concretizes:
    - "./App Editer.md §39 Development Tooling (Architecture / Authority / Boundary)"
    - "./Editor UI.md §19 UI Marker Regulation (UI Marker規約)"
    - "../../README.md GUI Debug (開発Policy)"
    - "../../README.md GUI Verification Cycle (開発ロードマップとGUI検証の責務分離)"
  rules:
    - "本資料はApp Editer.mdのArchitecture / Authority / Boundaryを再定義せず、GUI Debug Toolについて具体化する"
    - "UI Markerの規約はEditor UI.md §19 UI Marker Regulationが定義し、本資料はその解決方法とGUI Mapでの利用を定義する"
    - "roadmap.yamlの進捗Authority (status / evidence / remaining) はroadmap Agent Tool (Agent tool.md) のroadmap.completeのみが更新する"
    - "進捗更新 (実装結果のstatus / evidence / remaining記録) はroadmap.completeのみが行う。design_change PRによる既存remainingの契約・検証条件文言の修正と修正Bundle追加 (Owner判断の要否はREADME.md owner_decision_boundary) は設計定義変更であり進捗更新ではない (status / evidence / depends_onは変更しない。Agent tool.md / README.md GUI Verification Cycle)"
    - "roadmap.yamlのdiagnostics.gui_debugの書込契約は本資料のみが定義する"
    - "roadmap.yamlは本ToolのBundle / Dependency / Progressを定義し、Tool挙動を再定義しない"
    - "GUI検証 (Checkpoint実行 / 結果) は開発Bundleのimplemented条件に含めない (README.md GUI Verification Cycle)"
```

---

## 1. Scope

Primitive App Editorの開発工程で行っていた手動GUIデバッグを、Python製GUI Debug Toolによる自動GUI操作・期待結果検証へ置き換える。

```text
GUI Debug Tool
  = Primitive App Editor開発用Tool
  = Roadmap Driven GUI Verification

GUI Debug Tool
  != App Editor Product Feature
  != Debug Viewer (editor.debug-viewer)
  != Application / Authoring Authority
```

対象：

```text
Roadmap読込 (status read-only)
Checkpoint選択
GUI Map YAML読込
起動中のPrimitive App Editor GUIへの接続
UI Marker検索
GUI自動操作
期待結果検証
Error / Marker Not Found検出
Log / Screenshot保存
roadmap.yamlへの診断追記
```

対象外：

```text
Primitive App Editor本体機能の実装
Code OSS本体の機能変更
Runtime Inspection (Debug Viewer)
AI連携 / roadmap Agent Toolの実行
Bundle進捗 (status / evidence / remaining) の更新
既存CLIテスト基盤 (mocha unit / smoke / component fixtures) の置換
```

`editor.debug-viewer`はApplicationのRuntime Inspectionを提供するProduct機能であり、本Toolとは別責務とする。

```text
Debug Viewer
  = Product / Editor Area Surface
  = Runtime Memory -> Human Inspection

GUI Debug Tool
  = Development Tool / 外部Process
  = Workbench GUI -> Automated Verification
```

---

## 2. Authority

```text
roadmap.yaml / section[].bundle[]
  = Bundle実装状態Authority
  = 更新者: roadmap.complete (Agent tool.md)
  = GUI Debug Tool: read-only

roadmap.yaml / diagnostics.gui_debug
  = GUI Debug診断記録
  = 生成・観測情報更新: GUI Debug Tool
  = state / resolution.bundle_ids更新: design_change PR (承認の要否は§12 State)

GUI Map YAML
  = Checkpoint定義 / GUI操作手順 / 期待結果 / 報告定義
  = 作成者: 開発Agent (GPT / Claude)

UI Marker
  = GUI操作対象の識別子
  = 規約: Editor UI.md §19 UI Marker Regulation

Run Artifact (Log / Screenshot / Result)
  = Derived / Transient Output
  != Authority
```

GUI Debug ToolはWorkbench GUIの外部観測者・操作者であり、Registry / Raw Data / Binding / project.sqlite / Runtime MemoryのAuthorityを持たない。

```text
GUI Debug Tool
  -> UI Marker経由のGUI操作
  -X-> project.sqlite直接読込 / 変更
  -X-> Registry / Raw Data / Binding直接変更
  -X-> Runtime Memory直接変更
  -X-> roadmap status / evidence / remaining変更
```

---

## 3. Debug Flow

```text
roadmap.yaml
    |
    v
Checkpoint (GUI Map YAMLの実行条件をBundle statusで評価)
    |
    v
GUI Map YAML
    |
    v
Python GUI Debug Tool
    |
    v
Primitive App Editor GUI (起動中のCode OSS Workbench)
    |
    v
GUI操作 / 期待結果検証
    |
    v
Error / Marker Not Found
    |
    v
GUI Mapの報告定義 + 実測Error (Merge)
    |
    v
roadmap.yaml diagnostics.gui_debugへ診断追記
```

roadmap.yamlは入力 (Bundle status) と出力 (diagnostics) の両方に現れるが、読込領域と書込領域は分離する。

```text
read
  = section[].bundle[].id / status

write
  = diagnostics.gui_debug.records only
```

### Development / GUI Verification Cycle

GUI検証は開発ロードマップの外側の循環として実行する (README.md GUI Verification Cycle, Owner確定の7段階)。

```text
1. ui_map_design        : UI Map (GUI Map) を設計で作る。roadmap作成より前
2. roadmap_design       : UI Mapに対応した開発ロードマップを作る
3. development          : roadmap.next / roadmap.completeによるBundle実装 (単体 / 統合 / 契約テスト + CI + evidence)
4. gui_verification     : 実装後、UI MapをGUI Debug Toolで自動検証。記録: diagnostics.gui_debug
5. owner_triage         : GUIデバッグ不具合を分析、design_changeで修正Bundle追記
6. human_quality_test   : 人間がUX・実利用の品質をテスト
7. owner_triage         : 品質テスト不具合を分析、design_changeで修正Bundle追記

5 / 7で修正Bundleを追加した場合は3へ戻り、4 / 6を必要に応じ繰り返す
5 / 7の個別のOwner判断は、既存の設計方針から逸脱する場合に行う (README.md owner_decision_boundary、Issue #399)
```

```text
Checkpoint結果
  != Bundle implemented条件
  != roadmap.next 選択 / 停止条件
```

GUI Debug Toolはtooling.gui-debugger implemented後に実行でき、開発ロードマップ途中での実行も妨げない。その場合もCheckpoint結果はBundle進捗へ反映しない。

---

## 4. Development Process

```yaml
process:
  - step: 1
    name: "Roadmap点検"
    owner: "Development Agent (GPT / Claude)"
    action: "roadmap.yamlを読み込み、Bundleの実装状態と既存実装を点検する"
  - step: 2
    name: "Checkpoint設計"
    owner: "Development Agent (GPT / Claude)"
    action: "CheckpointごとのUI操作・期待結果・実行条件・UI識別契約を設計する (UI Map設計。対象Surfaceのroadmap作成より前に行う)"
  - step: 3
    name: "UI Marker監査"
    owner: "Development Agent (GPT / Claude)"
    action: "実装済みSurfaceの既存UI MarkerをUI Mapの識別契約に照らして監査し、不足をEditor UI.md §19に従って追加する (Markerの実装時付与はSurfaceを実装するBundleの責務)"
  - step: 4
    name: "GUI Map作成"
    owner: "Development Agent (GPT / Claude)"
    action: "GUI Map YAMLを作成する (§9 GUI Map YAML)"
  - step: 5
    name: "Tool構築"
    owner: "Development Agent (GPT / Claude)"
    action: "GUI Mapを読み込むPython GUI Debug Toolを構築する (§10 GUI Debug Tool Application)"
  - step: 6
    name: "実行 / 診断追記"
    owner: "Python GUI Debug Tool"
    action: "Error / 検索不能を検出したら、GUI Mapの報告定義と実測ErrorをMergeしてroadmap.yamlへ追記する (§12 Roadmap Diagnostics)"
```

1〜5は開発Agentの開発作業であり、Tool First (README.md) に従う。6はGUI Debug Tool自身の実行時責務であり、AIおよびroadmap Agent Toolを介さない。

1〜5の完了条件は開発Bundle (tooling.gui-debugger) の検証 (§15 Implementation Bundle) で判定する。6の実行結果は開発Bundleのimplemented条件に含めず、gui_verification phase (§3 Development / GUI Verification Cycle) の記録とする。

```text
Development Agent
  = Tool / GUI Map / UI Markerの開発

GUI Debug Tool
  = GUI Mapの実行 / 検証 / 診断記録

Human Developer
  = Toolの起動 / Checkpoint選択 / 実行操作 / 診断の判断
```

---

## 5. Runtime Environment

```yaml
runtime:
  language: "Python 3"
  gui_framework:
    candidate: "PySide6"
    status: "候補 (実装時に採否を確定する)"
  automation:
    candidate: "Python Playwright (sync API)"
    status: "候補 (§6 Electron Connectionの検証後に確定する)"
  launch:
    from: "Code OSS統合ターミナル"
    role: "起動手段のみ"
  operation:
    surface: "GUI Debug Toolの独立GUIウィンドウ"
  target:
    application: "起動中のPrimitive App Editor (Code OSS Workbench)"
  runtime_dependencies:
    prohibited:
      - "AI / LLM API"
      - "roadmap Agent Tool (roadmap-mcp)"
      - "Code OSS / Primitive App Editorのsource import"
```

CLIは起動手段であり、デバッグ操作UIではない。

```text
CLI
  = Launch (roadmap path / GUI Map directory / connection endpoint等の起動設定)
  = --fixtures <root>: 事前生成済みFixture Working Directoryのroot (§17 Per-Checkpoint Workspace Fixture配置規約)
  = --workspace-timeout-ms <ms>: Checkpointごとの Open Folder / CDP再接続 / Project Ready待機の上限 (既定 30000)
      (§10 Window Reload Stepのnavigation待機 / 再接続にも適用する)
  = --fixture-plan <file>: GUI MapからFixture Plan (§17 Verification Fixture) を書いて終了する (Windowを開かない)

CLI
  != Run / Step / Pause / Stop / Retry操作
  != Checkpoint選択
```

起動後のCheckpoint選択、実行操作、結果確認はGUIウィンドウで行う。

---

## 6. Electron Connection

### Connection Model

GUI Debug Toolは起動済みのPrimitive App Editor (Electron / Code OSS) のWorkbench RendererへChrome DevTools Protocol (CDP) で接続する。

```text
Primitive App Editor (Electron)
  launched with --remote-debugging-port=<port>
        |
        v
CDP endpoint (127.0.0.1:<port>)
        |
        v
Python Playwright chromium.connect_over_cdp
        |
        v
Workbench Page (vscode-file://.../workbench.html)
        |
        v
UI Marker Resolve / GUI Operation
```

```yaml
connection:
  primary: "CDP attach (Python Playwright chromium.connect_over_cdp)"
  endpoint:
    host: "127.0.0.1"
    port: "起動設定で指定"
  page_selection:
    - "接続したBrowser Contextのpageからworkbench.htmlを表示するWorkbench Windowを選択する"
    - "複数Windowが存在する場合は起動設定 / GUIで対象Windowを明示選択する"
    - "GUI Mapのpreconditions.windowは、dev起動 (workbench-dev.html) とpackaged build (workbench.html) の両方に一致する値 (例: workbench/workbench) とする"
  code_oss_modification: "不要とする (CDP portは起動引数で有効化する)"
  rejected_alternatives:
    - candidate: "Playwright _electron.launch (test/automationと同方式)"
      reason: "新規Electron Processを起動する方式であり、起動中のPrimitive App Editorを操作対象とする要件と異なる。Python Playwrightで同APIが提供されるかは未確認"
    - candidate: "画像認識 / 固定座標操作"
      reason: "Editor UI.md §19 UI Marker Regulationにより原則禁止"
```

### Confirmed Facts

```text
- Code OSS自身がRendererのCDP portを使用する
    src/vs/code/node/cli.ts: --prof-startup時に --remote-debugging-port=<port> を付与
- 開発用launch設定がCDP port 9222でWorkbenchへattachする
    .vscode/launch.json: "Attach to VS Code" (type chrome, port 9222)
    Run Unit Tests系設定: --remote-debugging-port=9222
- 既存smoke automationはNode Playwright _electron.launchで新規起動する
    test/automation/src/playwrightElectron.ts (--enable-smoke-test-driver)
- Code OSS Workbench PartはDOM idを持つ
    src/vs/workbench/services/layout/browser/layoutService.ts: workbench.parts.*
- Workbench pageのfile名は起動種別で異なる
    src/vs/platform/windows/electron-main/windowImpl.ts: workbench${isBuilt ? '' : '-dev'}.html
    isBuilt = !VSCODE_DEV。scripts/code.* (VSCODE_DEV=1) はworkbench-dev.html、packaged buildはworkbench.html
```

### Unverified

以下は実装時に検証し、検証前に実装済みの事実として扱わない。

```text
- scripts/code.sh (dev launch) に --remote-debugging-port を渡した起動で
  Python Playwright connect_over_cdpがWorkbench pageを取得できること
- connect_over_cdp接続中のclick / type / screenshotがWorkbench操作として安定すること
- Code OSS統合ターミナルから起動したTool Processが、同一Instanceを操作する場合の
  focus / keyboard入力の競合有無
- Webview (iframe) を使うSurfaceのframe探索可否
- 接続断 / Window reload時の再接続挙動
- CDP portをlocalhost以外へ公開しない運用の確認
```

CDP接続が要件を満たせない場合、代替接続方式の採否はOwner判断とし、Code OSS本体の改変で解決しない。

---

## 7. Checkpoint

CheckpointはGUI上で検証可能な機能単位であり、1つ以上のBundleに関連付ける。

```yaml
checkpoint:
  id: "cp.<area>.<name>"
  bundles:
    - "<roadmap bundle id>"
  condition:
    require:
      - bundle: "<roadmap bundle id>"
        status:
          - "implemented"
  regression: true
```

### Applicability

検査対象はRoadmap上のBundle実装状態を基準に決定する。

```text
Run Start
    |
    v
roadmap.yaml read (section[].bundle[].status)
    |
    v
condition.require評価
    |
    +--> 全条件成立 -> runnable
    |
    +--> 不成立 -> not_applicable (理由: bundle / 現status)
```

```text
not_applicable
  != failure
  -> diagnosticsを記録しない
```

未実装機能を不具合として誤検出しない。

```text
- conditionのstatus既定値は implemented とする
- partialを許可する場合はGUI Map作成者がcondition.require[].statusへ明示し、
  そのCheckpointのstepはpartial時点で存在する機能のみを検証する
- condition.requireに存在しないBundle idを指定したGUI Mapは読込Errorとする
- 実行時のBundle statusは診断記録へsnapshotとして保存する
```

### Regression

実装済みBundleのCheckpointは回帰検証に再利用する。

```text
Regression Run
  = regression: true かつ runnable な全Checkpointを順に実行
```

### Implementation Dependency / Execution Condition

```text
roadmap depends_on
  = Bundle実装順序 (roadmap.next選択)
  = roadmap.yamlのみが定義

Checkpoint condition
  = GUI検証の実行可否
  = GUI Map YAMLが定義
```

Checkpoint conditionをroadmap.nextの選択入力にしない。depends_onをCheckpoint conditionから推定・変更しない。

```text
Checkpoint condition
  = Bundle implemented後にGUI検証を実行してよいかの判定
  != Bundle implementedの前提条件
  != depends_on

GUI実機での観測を要する確認
  = Checkpointの責務
  != 開発Bundleのremaining / 完了条件
```

---

## 8. UI Marker Resolution

UI Markerの規約はEditor UI.md §19 UI Marker Regulationが定義する。本Sectionは解決方法を定義する。

### Locator Kind

```yaml
locator:
  - kind: "part"
    meaning: "Code OSS Workbench Part DOM id (workbench.parts.*)"
    priority: 1
  - kind: "view"
    meaning: "Code OSS View Container / View / Panel由来のDOM id (例: workbench.view.explorer)"
    priority: 1
  - kind: "status"
    meaning: "Status Bar item id (例: status.problems)"
    priority: 1
  - kind: "marker"
    meaning: "Primitive App Editor UI Marker (data-pae-marker)"
    priority: 2
  - kind: "role"
    meaning: "ARIA role + Accessible Name (locale固定時のみ)"
    priority: 3
  - kind: "css"
    meaning: "既存Code OSS構造class等のCSS selector"
    priority: 4
    requires: "justification (他Locatorで識別できない理由)"
```

```text
既存識別子 (part / view / status)
  > Primitive App Editor UI Marker (marker)
  > role + accessible name
  > css (justification必須 / Marker監査対象)
```

### Scope / Item

```text
within
  = 親Locator内に検索範囲を限定する

target (data-pae-marker等)
  = 固定のUI要素 / Item種別を特定する

item
  = target内の候補から1項目を特定する
```

List / Tree / Grid / Select候補等の項目は、targetでItem種別を特定し、`item`で項目を特定する。

```yaml
item:
  identity: "<Item Identity値 | {{ inputs.<name> }} | {{ captures.<name> }}>"
  text: "<表示name / label>"
```

```text
item.identity
  = Editor UI.md §19 Item Identity (data-pae-item) の完全一致
  = 同名項目を含む全ての項目を一意に特定する

item.text
  = 表示name / label (whitespace正規化後の完全一致)
  = 一意解決を要求する場合、候補内で一意な場合のみ特定に使用できる
  = resolve: count (### Expectation) では一致件数を数える

item.identity + item.text
  = identityで特定し、textを表示値の追加照合に使用する
```

`item.identity`と`item.text`の少なくとも一方を指定する。DOM位置index、表示順序、固定座標で項目を特定しない。

### Item Identity

同名項目 (registry.identityはname重複を許容する) は表示name / labelでは識別できないため、Item Identityで識別する。

```text
Item Identity
  = UI項目要素のdata-pae-item属性
  = 項目が表すRegistry / Raw Data / Binding等のUUIDをそのまま反映した値
  = 表示しない (Primary UI / Tooltip / Accessible Labelに含めない)

UUID Identity Authority
  = Registry (App Editer.md §7 UUID Identity)

Item Identity
  = AuthorityのUUIDを読み取り専用で反映するのみ
  = UUIDを生成 / 変更 / 再定義しない
```

GUI MapはItem Identity値を次のいずれかで与える。

```text
inputs.<name>
  = preconditions.workspaceの検証用Working Directoryに既知のUUID
    (Seed / INSERTで指定したUUIDはKeepされる: App Editer.md §7 Generate)

captures.<name>
  = 実行中に取得したItem Identity
  = 先行stepのcaptureで取得する
```

Capture：

```yaml
capture:
  name: "<capture name>"
  mode: "item | new_item"
  target: "<marker alias>"
  item:                       # mode: item の場合
    text: "<表示name / label>"
```

```text
mode: item
  = step完了後、target + itemで一意に解決した項目のdata-pae-itemを取得

mode: new_item
  = step action実行前後でtarget内のdata-pae-item集合を比較し、
    新規に出現した項目がちょうど1件の場合にそのdata-pae-itemを取得
  = 0件 / 2件以上は expectation_failed
```

`new_item`により、UUIDが自動生成される新規項目 (同名を含む) をGUI Map作成時にUUIDを知らずに特定できる。

### Resolution Result

```text
1件
  -> resolved

0件 (timeout経過)
  -> marker_not_found

2件以上 (unique要求時)
  -> marker_ambiguous

item.textのみで候補が2件以上 (同名項目)
  -> marker_ambiguous
  -> 先頭 / 任意の1件を選択しない
```

### Prohibited

```text
画像認識
固定座標 / Window相対座標
DOM位置index依存 (nth-child等)
locale未固定のLocalized Text単独
UUID / Raw Data値をMarker値 (data-pae-marker) として使用
同名候補からの位置 / 順序による選択
```

---

## 9. GUI Map YAML

GUI Map YAMLは1 Checkpointを1ファイルで定義する。

```text
tools/primitive-app-editor/gui-debugger/maps/<checkpoint-id>.yaml
```

### Schema

```yaml
gui_map:
  version: 1

  checkpoint:
    id: "cp.<area>.<name>"              # Checkpoint ID
    title: "<人間向け名称>"
    bundles:                            # 関連Bundle
      - "<bundle id>"
    condition:                          # 実行条件
      require:
        - bundle: "<bundle id>"
          status: ["implemented"]
    regression: true
    writes: "working-directory | profile" # 書込Checkpointの書込先 (§17 Per-Checkpoint Workspace)。未記載は書き込まない

  preconditions:                        # 実行前提 (不成立はprecondition_failed)
    window: "<対象Window識別>"
    locale: "<固定locale (role locatorを使う場合必須)>"
    workspace: "fixture:<fixture name>[ <説明>]"  # §17 Verification Fixtureのfixture名。fixture:形式以外は自由記述 (照合しない)
    profile: "clean | invalid-template" # §17 Verification Fixtureのprofile名 (fixture:形式のworkspaceと併用)
    markers:                            # 実行前に存在すべきMarker
      - "<marker alias>"

  markers:                              # UIマーカー定義 (alias -> locator)
    <alias>:
      kind: "part | view | status | marker | role | css"
      value: "<identifier>"
      within: "<parent alias>"
      justification: "<css時必須>"

  inputs:                               # 入力値 (文字列 / 整数)
    <name>: "<value>"

  steps:                                # 操作順序
    - id: "s01"
      title: "<操作説明>"
      action: "<action>"
      target: "<marker alias>"
      item:                             # §8 Scope / Item
        identity: "{{ captures.<name> }}"
        text: "<表示name / label>"
      value: "{{ inputs.<name> }}"
      timeout_ms: 5000
      continue_on_error: false          # true の場合のみFailed後に次stepへ継続可能
      reloads: false                    # true の場合、actionがWorkbench windowをreloadする (§10 Window Reload Step)
      capture:                          # §8 Item Identity
        name: "<capture name>"
        mode: "item | new_item"
        target: "<marker alias>"
      expect:                           # 期待結果 (### Expectation)
        - assert: "<expectation kind>"
          target: "<marker alias>"
          item: { identity: "...", text: "..." }
          # kind別field: source / op / name / value
      report:                           # Error時の報告定義 (step単位)
        summary: "<症状>"
        category: "<分類>"
        suspected_bundles:
          - "<bundle id>"

  report:                               # Error時の報告定義 (Checkpoint既定)
    destination: "roadmap.diagnostics"  # 報告先
    summary: "<症状>"
    category: "<分類>"
    suspected_bundles:
      - "<bundle id>"
```

### Action

```text
click / double_click / context_click
hover
focus
type        (value。targetをclickし、1文字ずつkey eventとして入力する)
insert      (value。targetをclickし、valueを1回の入力イベントで挿入する。key eventを発生させない)
press       (key chord)
select      (option)
command     (Command Palette経由のCommand実行。labelがvalueと完全一致する候補1件を実行する)
wait        (expectが成立するまで待機)
screenshot  (明示的証跡取得)
```

```text
type / insert の使い分け
  = type   : 1文字ごとの入力を対象Controlが処理することを検証・前提とする操作
  = insert : 入力値全体を1回の変更として対象Controlへ渡す操作。入力途中の値に対する非同期処理
             (Code OSS simple file dialogの入力値ごとのFolder一覧更新等) を発生させない
  = いずれもtarget / valueを必須とする (§9 Validation)
  = insert後に対象Controlの非同期処理の完了を前提とするstepは、その完了を観測するexpectを持つstep (wait等) で同期する。
    固定待機時間で同期しない
```

```text
command の候補選択
  = Command Paletteを開き、valueを入力し、候補一覧のうち label (whitespace正規化) が value と完全一致する候補を実行する
  = 候補一覧の順序 (Code OSSの最近使用 / label順) に依存しない。先頭候補・focus中候補をそのまま実行しない
  = 一致候補は入力後の候補一覧の更新を待って探す (--workspace-timeout-msではなくstep timeout内)。固定待機時間で同期しない
  = 一致候補 0件 (timeout) / 2件以上 -> operation_error (Command Paletteを閉じ、何も実行しない)
  = 一致候補 1件 -> その候補を選択して実行する
  = 候補のlabelはCode OSS所有のQuick Input DOMから読む (PAE Markerではない)。labelはlocale固定 (preconditions.locale) のtextとして照合し、
    §8 Prohibited の「位置 / 順序による選択」「DOM位置index依存」「画像認識」を行わない
```

GUI Re-verification (f2a17b46d2b) で、value `View: Close Editor` に対しlabel順で先に並ぶ `View: Close All Editor Groups` が先頭候補として実行されていたことを確認した (§16)。

```text
command の Command Palette 確認 (入力先の保証)
  = Command Paletteを開く操作 (F1) の後、step timeout内に次の両方が成立するまで待ち、成立してから value を入力する
      1. Code OSS Quick Input widget が表示されている
      2. Quick Input の入力欄 (input要素) が focus を持つ (document.activeElement)
  = value は Quick Input の入力欄を対象に入力する。page全体へのkey event (focus中の要素への送出) として入力しない
  = 入力後、Quick Input の入力欄の値が value (Command modeの接頭辞 '>' を除きwhitespace正規化) と一致することを確認してから
    候補選択 (上記) へ進む。一致しない (入力中に focus / widget を失った等) 場合は候補を実行しない
  = 1 / 2 が step timeout内に成立しない、または入力中に Quick Input が閉じた / focus を失った
      -> operation_error (Command Paletteが開いていれば閉じ、何も実行しない)
      -> value の文字を Editor 本文等の Quick Input 以外の要素へ送らない (送ったかを判定できない操作をしない)
  = 固定待機時間・retryで同期しない (Palette の表示・focus の観測で同期する)
  = Per-Checkpoint Workspace (§17) の File: Open Folder... の実行も同じ確認を経る
```

GUI再検証 (main b3aee53、PR #281 F-3) で、Command Paletteを開いた直後に非同期に開いたEditorがfocusを取り、Toolが入力した文字列がEditor本文へ入って未保存のEditorが残ったことを確認した (§17 GUI再検証 (b3aee53))。

### Expectation

各Expectationは1つのmappingとし、`assert` (種別)、`target` / `item` (操作対象)、種別ごとの比較値 / 比較方法fieldを持つ。

```yaml
expectation:
  common:
    assert: "<kind>"               # 必須
    target: "<marker alias>"       # 必須
    item:                          # 任意 (§8 Scope / Item)
      identity: "<...>"
      text: "<...>"

  kinds:
    visible:   { resolve: "unique", fields: [] }
    hidden:    { resolve: "unique", fields: [] }
    enabled:   { resolve: "unique", fields: [] }
    disabled:  { resolve: "unique", fields: [] }
    focused:   { resolve: "unique", fields: [] }
    absent:    { resolve: "count",  fields: [] }

    text_equals:
      resolve: "unique"
      fields:
        value:  { type: "string", required: true }
        source: { enum: ["text", "input_value"], default: "text" }
    text_contains:
      resolve: "unique"
      fields:
        value:  { type: "string", required: true }
        source: { enum: ["text", "input_value"], default: "text" }

    attribute:
      resolve: "unique"
      fields:
        name:  { type: "string", required: true }
        op:    { enum: ["equals", "contains", "present", "absent"], required: true }
        value: { type: "string", required_when: ["equals", "contains"], forbidden_when: ["present", "absent"] }

    count:
      resolve: "count"
      fields:
        op:    { enum: ["eq", "ne", "ge", "gt", "le", "lt"], required: true }
        value: { type: "integer", minimum: 0, required: true }
```

比較方法：

```text
resolve: unique
  = target (+ item) が1件に解決すること
  = 0件 -> marker_not_found / 2件以上 -> marker_ambiguous

resolve: count
  = 解決件数を数える (0件もerrorにしない)

visible / hidden
  = 1件に解決し、表示状態 / 非表示状態であること

absent
  = 解決件数が0件であること (marker_not_foundとしない)

enabled / disabled / focused
  = 1件に解決し、要素が該当状態であること

source: text
  = 要素の表示text

source: input_value
  = 入力要素 (text field / number field / select等) の現在値

text_equals
  = 実測値 == value

text_contains
  = valueが実測値の部分文字列

text比較の正規化
  = 実測値 / value とも前後空白除去 + 連続空白を1文字へ
  = 大文字小文字を区別する

attribute op
  = equals   : 属性値 == value
  = contains : valueが属性値の部分文字列
  = present  : 属性が存在
  = absent   : 属性が存在しない

count op
  = 解決件数 <op> value (整数比較)

value内の {{ inputs.<name> }} / {{ captures.<name> }} / {{ fixtures.<fixture name> }}
  = 比較前に置換する

{{ fixtures.<fixture name> }}
  = 実行中Checkpointの専用Fixtureディレクトリ (§17 Per-Checkpoint Workspace Fixture配置規約) の絶対path
  = Checkpoint途中でWorking Directoryを切り替えるstep (例: Project切替) の入力に使用する
  = --fixtures未指定時は解決できず、参照するCheckpointはprecondition_failedとする
```

期待結果はstepのtimeout_ms内で成立するまで再評価し、timeout時点の最終観測値を`measured.actual`、比較式を`measured.expected`として記録する (§12 Roadmap Diagnostics)。

例 (未実装UIを想定した記述例であり、Marker値は実装時に確定する)：

```yaml
gui_map:
  version: 1
  checkpoint:
    id: "cp.registry.duplicate-name-table"
    title: "同名Tableを作成し、それぞれを識別して編集できる"
    bundles: ["workbench.views", "editor.inspector"]
    condition:
      require:
        - { bundle: "workbench.views", status: ["implemented"] }
        - { bundle: "editor.inspector", status: ["implemented"] }
    regression: true
  preconditions:
    workspace: "fixture:registry-enemy"
    markers: ["registry.tree"]
  markers:
    registry.tree:     { kind: "marker", value: "registry.tree" }
    registry.table:    { kind: "marker", value: "registry.tree.table", within: "registry.tree" }
    registry.add:      { kind: "marker", value: "registry.tree.add-table" }
    inspector.name:    { kind: "marker", value: "inspector.field.name" }
    inspector.header:  { kind: "marker", value: "inspector.header.label" }
  inputs:
    existing_enemy_uuid: "0b6c1f0e-1a2b-4c3d-8e9f-000000000001"
    table_name: "Enemy"
  steps:
    - id: "s01"
      title: "同名TableをRegistryへ追加する"
      action: "click"
      target: "registry.add"
      capture: { name: "new_enemy", mode: "new_item", target: "registry.table" }
      expect:
        - { assert: "count", target: "registry.table", item: { text: "{{ inputs.table_name }}" }, op: "eq", value: 2 }
    - id: "s02"
      title: "既存Enemyを選択する"
      action: "click"
      target: "registry.table"
      item: { identity: "{{ inputs.existing_enemy_uuid }}", text: "{{ inputs.table_name }}" }
      expect:
        - { assert: "text_equals", target: "inspector.header", value: "{{ inputs.table_name }}" }
        - { assert: "text_equals", target: "inspector.name", source: "input_value", value: "{{ inputs.table_name }}" }
        - { assert: "attribute", target: "registry.table", item: { identity: "{{ inputs.existing_enemy_uuid }}" }, name: "aria-selected", op: "equals", value: "true" }
        - { assert: "attribute", target: "registry.table", item: { identity: "{{ captures.new_enemy }}" }, name: "aria-selected", op: "equals", value: "false" }
      report:
        summary: "同名Tableのうち既存Enemyを選択できない"
        category: "selection"
        suspected_bundles: ["workbench.views", "editor.inspector"]
  report:
    destination: "roadmap.diagnostics"
    summary: "同名Registry項目の識別 / 選択に失敗"
    category: "registry"
    suspected_bundles: ["workbench.views"]
```

### Report Definition

```text
step.report
  = Checkpoint report を上書きではなくfield単位で補完する

destination
  = roadmap.diagnostics (唯一の永続報告先)
  + Run Artifact (常に保存)
```

### Validation

GUI Map読込時に以下を検証し、不正なGUI Mapは実行しない。

```text
- checkpoint.idがファイル名と一致し、全GUI Map間で一意
- bundles / condition.require[].bundleがroadmap.yamlに存在
- step.target / within / preconditions.markers / expect[].target / capture.targetが定義済みalias
- expect[].assertが§9 Expectationの種別であり、種別ごとのrequired / forbidden fieldを満たす
- attribute.op present / absent でvalueが無く、equals / contains でvalueが存在
- count.valueが0以上の整数、text_* / attribute.valueが文字列
- resolve: count の種別 (count / absent) 以外でのみ一意解決を要求する
- item指定時はidentity / textの少なくとも一方が存在
- item.identityが UUID形式 / inputs参照 / captures参照 のいずれか
- {{ inputs.<name> }} がinputsに定義済み
- {{ captures.<name> }} が参照stepより前のstepのcaptureで定義済み、capture.nameが一意
- {{ fixtures.<name> }} の<name>が§17 Verification Fixtureのfixture名
- step.reloadsが存在する場合 boolean
- step.actionが§9 Actionの種別であり、click / double_click / context_click / hover / focus / type / insert / select はtarget、type / insert / press / select / command はvalueを持つ
- capture.mode: item でitemが存在し、new_item でitemが存在しない
- css locatorにjustificationが存在
- role locator使用時にpreconditions.localeが存在
- 固定座標 / 画像指定のfieldが存在しない
- report.destinationが roadmap.diagnostics
- checkpoint.writesが存在する場合 working-directory / profile のいずれか
- preconditions.workspace が fixture:<name> 形式の場合、<name>が§17 Verification Fixtureのfixture名
- checkpoint.writes指定時に preconditions.workspace が fixture:<name> 形式
- preconditions.profileが clean / invalid-template のいずれかで、preconditions.workspace が fixture:<name> 形式
- checkpoint.writes: profile で preconditions.profile が存在
```

---

## 10. GUI Debug Tool Application

### Functions

```text
Roadmap / GUI Map読込
Checkpoint一覧表示・選択 (runnable / not_applicable / invalid)
Run / Step / Pause / Stop / Retry
Regression Run
UIマーカー検索
GUI自動操作
期待結果検証
Error表示 (報告定義 + 実測Error)
Log / Screenshot保存
診断結果記録 (roadmap.yaml diagnostics.gui_debug)
```

### Window Layout

```text
GUI Debug Tool Window
├─ Toolbar
│  ├─ Connect / Disconnect
│  ├─ Run / Step / Pause / Stop / Retry
│  └─ Regression Run
├─ Checkpoint List
│  └─ id / title / bundles / applicability
├─ Step List
│  └─ id / title / state
├─ Detail
│  ├─ Error (report definition + measured)
│  └─ Screenshot Preview
├─ Log
└─ Status
   └─ connection / roadmap path / GUI Map directory / diagnostics write state
```

### Execution Control

```text
Idle
  --Run-->      Running
  --Step-->     Running (1 step) -> Paused

Running
  --Pause-->    Paused
  --Stop-->     Stopped
  --step error-> Failed (Paused at failed step)

Paused
  --Run-->      Running
  --Step-->     Running (1 step) -> Paused
  --Stop-->     Stopped

Failed
  --Retry-->    失敗stepをMarker再解決から再実行
  --Run-->      次stepから継続 (GUI Mapが continue_on_error を許可する場合のみ)
  --Stop-->     Stopped
```

```text
Stop要求
  = step処理中に受け付けたStopは、最終step実行中であってもFinished確定より優先してStoppedにする
    (run() / step() とも。観測済みfailureは保持する)
```

```text
Regression Run
  = Checkpoint単位で実行し、Failedでも次Checkpointへ進む
  = 1つのCheckpoint / stepのErrorでRun全体を中断しない
    (全Checkpointの結果確定後にresult.yamlを書く。未実行のCheckpointを実行済みとして扱わない)
```

Tool UIはCheckpointの実行可否・結果・診断を表示するのみとし、Bundle statusを表示上でも変更しない。

### Window Reload Step

Checkpoint途中でWorkbench windowをreloadさせる操作 (Open Folderによる同一window内のProject切替等) は、stepの`reloads: true`で宣言する。

```text
reloads: true のstep
  1. reload前のWorkbench document (navigation) を記録してactionを実行する
  2. 記録したdocumentからのnavigationを --workspace-timeout-ms 内で待機する
     (navigationが起きない場合はoperation_error。reload前の画面でexpectを評価しない)
  3. CDP接続 / Workbench pageの選択を再確立する (Per-Checkpoint Workspaceの再接続と同一規則)
  4. 再確立後のpageでexpectを評価する

reloads 未指定のstep
  = reloadを想定しない。step中のnavigationは下記Step Errorとして扱う
  != reload前の画面で成立したexpectをreload後のstepへ持ち越す
```

```text
CDP再確立の失敗
  = connection_error (§11。diagnosticsを記録しない)
```

### Step Error

step実行中 (Marker解決 / 操作 / expect評価) に発生したErrorは、そのstepの結果として確定する。

```text
Locator未解決 / 一意解決失敗   -> marker_not_found / marker_ambiguous
期待結果不一致                 -> expectation_failed
接続断 (CDP / browser closed)  -> connection_error
上記以外のDriver Error
  (detached / not interactable / execution context destroyed by navigation 等)
                               -> operation_error (stepをfailedとし、Screenshotとdiagnosticsを記録する)

Driver ErrorをCheckpoint外へ送出しない
  = Checkpoint結果 (failed) を確定し、Regression Runは次Checkpointへ進む
```

---

## 11. Execution Result

```yaml
result:
  passed:
    diagnostics: false
  not_applicable:
    meaning: "condition不成立 (未実装 / partial)"
    diagnostics: false
  precondition_failed:
    meaning: "Window / workspace / locale / 前提Marker不成立"
    diagnostics: false
  connection_error:
    meaning: "CDP接続不可 / 接続断"
    diagnostics: false
  stopped:
    meaning: "利用者による中断 (failure未発生)"
    diagnostics: false
  marker_not_found:
    meaning: "Locatorが0件 (timeout経過)"
    diagnostics: true
  marker_ambiguous:
    meaning: "unique要求のLocatorが2件以上"
    diagnostics: true
  expectation_failed:
    meaning: "期待結果不一致"
    diagnostics: true
  operation_error:
    meaning: "操作実行時Error (detached / not interactable等)"
    diagnostics: true
```

```text
Checkpoint終了時 (passed / failed / stopped)
  -> step最終結果を確定
  -> diagnostics: true の結果のみroadmapへ記録

Retryで成功したstep
  -> Run Artifactのみに失敗履歴を残し、roadmapへ記録しない

failure後のStop
  -> 観測済みfailureを記録する
```

環境要因 (connection_error / precondition_failed) はTool上とRun Artifactに表示・保存し、Bundle診断として記録しない。

---

## 12. Roadmap Diagnostics

### Location

```yaml
diagnostics:
  gui_debug:
    writer: "Python GUI Debug Tool (tooling.gui-debugger)"
    contract: "./GUI Debug Tool.md §12 Roadmap Diagnostics"
    records: []
```

`diagnostics`はroadmap.yamlのtop-level keyとし、`roadmap` / `section` / `future`の外側に置く。

### Record

GUI Mapの報告定義と実測Errorをfield名前空間を分けてMergeする。

```yaml
- id: "gd-<UTC timestamp>-<checkpoint id>-<step id>"
  fingerprint: "<checkpoint id>|<step id>|<result kind>|<marker alias>"
  state: "open"
  checkpoint: "<checkpoint id>"
  bundles:
    - "<bundle id>"
  roadmap_status:                 # 実行時Bundle status snapshot
    <bundle id>: "<status>"
  step: "<step id>"
  kind: "marker_not_found | marker_ambiguous | expectation_failed | operation_error"
  report:                         # GUI Map報告定義 (step.report + Checkpoint report)
    summary: "<症状>"
    category: "<分類>"
    suspected_bundles:
      - "<bundle id>"
  measured:                       # 実測Error
    marker: "<alias>"
    locator: "<kind>:<value>"
    expected: "<期待結果>"
    actual: "<実測値>"
    error: "<Error message>"
    target:
      repository_commit: "<git HEAD>"
      gui_map_digest: "<GUI Map SHA-1>"
      tool_version: "<tool version>"
  artifacts:
    run: "<run id>"
    log: "<Run Artifact相対path>"
    screenshot: "<Run Artifact相対path>"
  first_seen: "<UTC ISO 8601>"
  last_seen: "<UTC ISO 8601>"
  occurrences: 1
```

```text
state
  = GUI Debug Toolが生成するrecordは常に "open" (上記の例は生成時の初期record)
  = 語彙は open / planned / wontfix / resolved (### State)
  = open以外への変更はdesign_change PRのみ (承認の要否は### State)
```

design_change PRが付与する任意field (GUI Debug Toolは生成しない。open recordは持たない):

```yaml
  state: "planned | wontfix | resolved"
  resolution:
    bundle_ids:                   # 対応する修正Bundle id (wontfixは空または省略)
      - "<bundle id>"
```

```text
report
  = 設計時の報告定義 (GUI Map)

measured
  = 実行時の実測Error

Merge
  = report / measured を同一recordへ併記
  = 片方で他方を上書きしない
```

### Write Rule

```text
GUI Debug Tool may write
  = diagnostics.gui_debug.records

GUI Debug Tool must not write
  = roadmap
  = section (status / evidence / remaining / depends_on / reference / title / 拡張key)
  = future
  = diagnostics.gui_debug.writer / contract
```

```text
新規fingerprint / 既存recordがopen以外
  -> recordを末尾へ追加

同一fingerprintのopen recordが存在
  -> last_seen / occurrences / artifactsのみ更新

record削除 / state変更 / resolution.bundle_ids設定
  -> GUI Debug Toolは行わない
  -> design_change PRで行う (### State。record削除は行わない)
```

### State

状態管理は既存の`diagnostics.gui_debug.records`で行う。新しい状態管理機構・Bundleは追加しない。

```text
open      = GUI Debug Toolが不具合を検出・記録した
planned   = 修正を決定し (既存契約の範囲内はREADME.md owner_decision_boundaryの方針、逸脱はOwner判断)、対応する修正Bundleを登録した
wontfix   = Ownerが修正不要と判断した
resolved  = 修正後の再検証によって解消を確認した
```

```text
遷移 (すべてdesign_change PRで更新)
  open -> planned   : 修正Bundleをroadmapへ追加し、resolution.bundle_idsへ記録
                      既存契約の範囲内の修正はIssue #399のOwner方針を根拠とし、個別のOwner判断を要しない。逸脱する場合はOwner判断
  open -> wontfix   : 修正不要の判断 (Owner承認)
  planned -> resolved : 修正Bundle実装 (roadmap.complete) 後の再検証で解消を確認 (Owner承認)
  上記以外の遷移は定義しない
```

```text
resolution.bundle_ids
  = 対応する修正Bundle idを記録する (roadmap.yaml section[].bundle[].idを参照)
  = planned / resolvedで必須。wontfixは空または省略可
  = 記録はBundleのstatus / evidence / remaining / depends_onを変更しない
```

```text
更新Authority
  GUI Debug Tool          : record生成 / 既存open recordのlast_seen / occurrences / artifacts更新のみ
  design_change PR (承認の要否は上記の遷移) : 既存recordのstate / resolution.bundle_ids更新
  roadmap.complete        : Bundle実装進捗 (status / evidence / remaining) のみ。diagnosticsは保持する

再検証成功のみでは、既存recordを自動でresolvedへ変更しない
state遷移は、GUI Map YAMLの定義およびBundle statusを変更しない
```

再検証後に同一fingerprintが再発した場合、既存recordがopen以外であればrecordを末尾へ追加する (### Write Rule)。

### Write Protocol

```text
1. roadmap.yamlをtextとして読込、YAML解析
2. diagnostics.gui_debug.records範囲のみをtext置換で編集
   (document全体の再serializeを行わない / 文字列はJSON quoted)
3. 編集後textを再解析し、diagnostics.gui_debug.records以外が
   編集前と完全一致することを検証
4. section構造がroadmap Agent Toolの読込規則 (Agent tool.md read_yaml) を満たすことを検証
5. 同一directoryのtemp fileへ書込
6. rename直前にroadmap.yamlを再読込し、手順1のtextと一致しなければ中止して1から再試行
7. rename
8. 再試行上限超過時はRun Artifactのpending-diagnosticsへ保存し、GUIへ表示
```

### roadmap Agent Toolとの関係

```text
roadmap.next
  = diagnosticsを選択入力にしない

roadmap.complete
  = diagnosticsを変更せず保持する
  = 実行中のroadmap.yaml変更を検出した場合は書込を拒否する

GUI Debug Tool
  = roadmap.completeを呼ばない
  = statusを変更しない
```

診断recordはBundleのreopen / status変更を自動で行わない。診断を受けた修正はdesign_change PRで判断し (### Owner Feedback)、reopenはOwnerが判断する。

### Owner Feedback

GUI検証結果は、design_change PRを経てのみ開発ロードマップへ還元する。個別のOwner判断は、既存の設計方針から逸脱する場合に行う (README.md owner_decision_boundary、Issue #399 Owner決定)。

```text
diagnostics.gui_debug.records (state: open)
    |
    v
不具合分析 (人間 / Auditor / 開発Agentによる調査は可)
    |
    v
既存契約の範囲内の修正 : Issue #399のOwner方針を根拠に修正方針を確定
既存仕様からの逸脱 / Authority・Boundary・意味論・機能範囲の変更 /
仕様から決定できない論点 / 修正しない判断 : Owner判断
    |
    v
design_change (PR)
  = 修正作業をroadmap.yaml section[].bundle[]へBundleとして追加
  = depends_onは修正の実装依存のみ (Checkpoint conditionを流用しない)
  = 追加Bundleは status: "not started" / evidence: [] / remaining: [] で開始する
    |
    v
roadmap.next / roadmap.complete による実装 (README.md Tool First)
    |
    v
GUI検証の再実行 (Regression Run)
```

```text
GUI Debug Tool
  -X-> Bundle追加 / reopen / depends_on変更

開発Agent
  -X-> design_change PRを経ないBundle追加
  -X-> 既存の設計方針から逸脱する修正のOwner判断なしのBundle追加
  -X-> Owner判断なしのreopen

既存recordの扱い
  = 削除しない (Owner Feedback後も保持)
  = state変更 / 対応Bundleの記録はdesign_changeで行う (### State)
  = 再検証で成功しても、GUI Debug Toolはrecordのstateを変更しない
```

既存のimplemented Bundleの不具合であっても、Owner判断なしにstatusを戻さない。修正は原則として追加Bundleで行い、既存Bundleのreopenを選ぶ場合もOwner判断のdesign_changeで行う。

GUI Debug Toolはroadmap.yamlをcommit / pushしない。Version管理への反映は人間の判断とする。

---

## 13. Run Artifacts

```text
.build/primitive-app-editor/gui-debug/runs/<run id>/
├─ run.jsonl              (操作 / Marker解決 / 結果のLog)
├─ result.yaml            (Checkpoint / step結果)
├─ screenshots/
│  └─ <checkpoint id>/<step id>.png
└─ pending-diagnostics.yaml (roadmap書込失敗時のみ)
```

```text
Run Artifact
  = Derived / Transient
  = repository管理対象外 (.build/)
  != Authority
```

`result.yaml` は同一Run Artifact内で確定したCheckpoint結果を累積する。

```text
result.yaml
  = Run Artifactに含まれる全Checkpointの最終結果
  単体Checkpoint実行 : 確定ごとに、そのCheckpointの結果のみ追加または置換する
                       (同一Checkpointの再実行は旧結果を新しい最終結果で置換し、他Checkpointの結果は保持する)
  Regression Run     : 実行したCheckpointの結果を順に追加する
  置換された旧結果   : run.jsonl に残す
                       (置換前に、Checkpoint確定結果 (結果区分・message・step結果) をイベントとして記録し、復元可能にする)
```

Screenshotはfailure時に必ず保存し、`screenshot` actionでも保存する。Screenshotは証跡であり、UI Marker解決に使用しない。

---

## 14. Boundary

```text
GUI Debug Tool
  -> roadmap.yaml section[].bundle[].status : read
  -> roadmap.yaml diagnostics.gui_debug.records : write
  -> GUI Map YAML : read
  -> Primitive App Editor Workbench GUI : UI Marker経由で操作
  -> Run Artifact : write

GUI Debug Tool
  -X-> roadmap status / evidence / remaining / depends_on変更
  -X-> roadmap Agent Tool / AIの実行時利用
  -X-> project.sqlite / Working Directoryの直接変更
  -X-> Code OSS本体の改変
  -X-> Debug Viewer (editor.debug-viewer) の代替
  -X-> 既存CLIテスト基盤の置換
```

GUI操作でAuthoring Dataを保存するCheckpointは、`preconditions.workspace`で指定した検証用Working Directoryに対してのみ実行する。利用者の作業中Projectを検証対象として推測しない。

UI Markerの追加はPrimitive App Editor所有のUI code (`src/vs/workbench/contrib/primitiveAppEditor/**`) で行い、Code OSS本体のUIへ追加しない。

---

## 15. Implementation Bundle

```yaml
bundle: "tooling.gui-debugger"
location:
  tool: "tools/primitive-app-editor/gui-debugger/"
  gui_maps: "tools/primitive-app-editor/gui-debugger/maps/"
  isolation:
    - "src/vs (Code OSS / Primitive App Editor product code) をimportしない"
    - "tools/primitive-app-editor/roadmap-mcpをimportしない"
deliverables:
  - "Python GUI Debug Tool (§5 / §6 / §10)"
  - "GUI Map YAML loader / validator (§9)"
  - "Checkpoint applicability評価 (§7)"
  - "UI Marker resolver (§8)"
  - "Execution result / diagnostics merge (§11 / §12)"
  - "roadmap.yaml diagnostics write protocol (§12)"
  - "Run Artifact出力 (§13)"
  - "実装時点でrunnableなCheckpointのGUI Map"
  - "UI Marker監査結果と、不足MarkerのPrimitive App Editor所有UI codeへの追加 (Editor UI.md §19)"
verification:
  - "GUI非依存部分 (GUI Map validation / applicability / diagnostics merge / write protocol) の自動test"
  - "diagnostics追記後もroadmap.nextの選択結果が不変であること"
  - "diagnostics追記後もroadmap.completeが成功し、diagnosticsが保持されること"
  - "§6 Unverified項目のうち、stand-in (Chromium上のworkbench相当ページ) とCDP attachで自動testできる契約の検証結果"
  - "stand-inに対するTool動作検証の自動test (接続 / Marker解決 / Checkpoint実行 / Run Artifact出力 / diagnostics書込が機能すること)"
verification_excludes:
  - "起動中のPrimitive App Editor (scripts/code.sh起動のWorkbench) に対するGUI実機確認 (§6 Unverifiedのうち実機でのみ観測できる項目を含む)。Checkpoint (GUI Map) の責務とし、README.md GUI Verification Cycle step 4 で扱う"
  - "Checkpointがpassedであること (Product GUIの不具合はdiagnostics.gui_debugへ記録し、本Bundleの完了条件にしない)"
  - "§17 Checkpoint Coverageの未作成Checkpoint全件のGUI Map作成"
audit_input:
  source: "./roadmap.yaml section[GUI Debug Tooling].bundle[tooling.gui-debugger].audit"
  rule: "auditのgap項目を実装時の点検対象とし、confirmed / to_verifyの区別を維持する"
```

### Test Text Encoding

```text
Tool本体 = roadmap.yaml / GUI Map / Run Artifactを UTF-8 として読み書きする (OSの既定文字コードに依存しない)

自動test
  = 結果がOSの既定文字コード (例: 日本語Windowsの cp932) に依存しない
  = Toolが読むファイルをtestが書くとき、Toolが書いたファイルをtestが読むときは、ASCII以外の文字を含みうる場合に encoding="utf-8" を明示する
  = 実行者に PYTHONUTF8 等の環境変数の設定を要求しない
```

### Dependency

```text
tooling.roadmap-agent
  = roadmap.yaml形式 / Tool First前提

workbench.integration
  = Primitive App Editor GUIがWorkbenchへ統合され、
    起動中GUIとしてCheckpoint検証が可能になる最初のBundle
  = 実装依存: Project Open wiringとStatus Bar open state
    (status.primitiveAppEditor.project) をGUI Map / UI Marker監査の対象とする
```

```text
depends_on: workbench.integration
  = workbench.integrationの実装 (implemented) への依存
  != workbench.integrationのGUI実機確認への依存

workbench.integration
  -X-> depends_on: tooling.gui-debugger
  -X-> implemented条件: GUI Debug ToolによるCheckpoint結果
```

---

## 16. Open Issues

```text
- PySide6 / Python Playwrightの採否、Python version、依存管理方式
- §6 Unverifiedのうち実機 (scripts/code.sh起動のWorkbench) でのみ観測できる項目 (stand-in契約testで検証済みの項目は除く。Checkpoint (GUI Map) の責務として実行し、diagnostics.gui_debugへ記録する)
- Python fileに対するbuild/hygiene (indentation / copyright filter) の適用範囲
- CIでGUI Debug Toolのtestを実行するか (GUI非依存部分のみか)
- 後続UI BundleでのUI Marker付与責務 (後続Bundleのreference追加はOwner判断)
- diagnostics recordの肥大化時の整理方針
- roadmap.complete / GUI Debug Tool間のrename直前比較以降の同時書込 (TOCTOU) 対策
```

### 解決済み: §15 verificationとGUI実機検証の分離 (設計変更, Issue #108 / Owner委任の自律判断)

```text
§15 verification
  = GUI非依存部分の自動test + stand-in (Chromium上のworkbench相当ページ) に対するCDP attach契約test
  != 起動中Primitive App Editor (scripts/code.sh起動のWorkbench) に対するGUI実機確認

GUI実機確認 (実機でのみ観測できる §6 Unverified項目を含む)
  = Checkpoint (GUI Map) の責務。README.md GUI Verification Cycle step 4 で実行し、結果は diagnostics.gui_debug へ記録する
  != 開発Bundle (tooling.gui-debugger) のimplemented条件
  (README.md bundle_implemented.excludes / 本書 §7 と整合)

audit gap
  GD-GAP-06 = roadmap.nextのaudit供給は本Bundleのimplemented条件にしない。必要になった時点で Agent tool.md の変更を design_change で別途行う
  GD-GAP-08 = Webview / iframe frame traversal はUI Map設計工程の識別契約で定義する (対象Bundle着手前)
  GD-GAP-10 = 検証用Working Directory fixtureはCheckpoint (GUI Map) のpreconditionとして定義する。Bundle条件にしない
```

### 解決済み: UI Map設計とUI Markerの工程順序 (設計変更, Issue #101 / Owner決定)

```text
UI Map (GUI Map)
  = 設計工程で、対応する開発ロードマップ作成より前に作る (README.md GUI Verification Cycle step 1 -> 2)
  = Checkpoint / 操作 / 期待結果 / UI識別契約 (検証仕様)
  != 実装完了後に初めて設計するもの
  != Bundleのimplemented条件

UI Marker (data-pae-marker / data-pae-item)
  = 実装時に当該Surfaceを実装するBundleがPAE-owned UI codeへ付与する (Editor UI.md §19)
  = UI Mapの識別契約を満たす。Bundleの契約テストで検証しevidenceへ記録する

GUI Debug Tool実行
  = 実装後 (step 4)。結果はdiagnostics.gui_debugのみ。Bundleの追加 / reopenを自動で行わない
```

### 解決済み: diagnostics recordのstate語彙と対応Bundle参照 (設計変更, Issue #101 / Owner決定)

```text
state語彙            = open / planned / wontfix / resolved (§12 State)
対応Bundle id        = resolution.bundle_ids (§12 Record / State)
state・resolution更新 = Owner承認のdesign_change PRのみ。GUI Debug Toolは生成と観測情報更新のみ
```

---

## 17. Checkpoint Coverage

開発Bundleの完了条件から分離したGUI実機確認を、GUI MapのCheckpoint責務として整理する。

```text
coverage
  = 必要なCheckpointの一覧 (設計上の受け皿)
  != 作成済みGUI Map
  != 検証済み
```

```yaml
gui_map_directory: "tools/primitive-app-editor/gui-debugger/maps/"
checkpoint_state:
  created: "GUI Map YAMLが存在する (検証済みを意味しない。結果はdiagnostics.gui_debug / Run Artifact)"
  designed: "本節で操作 / 期待結果 / Fixture / UI Markerを設計済み。GUI Map YAMLは未作成"
  writes: "書込Checkpointの書込先 (§17 Per-Checkpoint Workspace)"
```

`designed`のCheckpointのGUI Map YAMLは、condition.requireが参照するBundle (未登録のものはroadmapへの修正Bundle追加後) とFixture生成 (§17 Verification Fixture) が揃った時点で作成する。GUI Map読込はcondition.require / bundlesのBundle idがroadmap.yamlに存在することを要求するため (§9 Validation)、未登録Bundleを参照するGUI Mapを先に置かない。

### 作成済み (created)

```yaml
created:
  - { id: "cp.workbench.project-open", bundles: ["workbench.integration", "workbench.project-bridge"], fixture: "project-open" }
  - { id: "cp.workbench.views", bundles: ["workbench.views"], fixture: "empty-project" }
  - { id: "cp.editor.surfaces", bundles: ["workbench.views", "editor.function-graph", "editor.debug-viewer"], fixture: "empty-project", scope: "配置 / Tab再利用のみ" }
  - { id: "cp.build.export-configuration", bundles: ["build.deploy", "build.deploy-template-registrar"], fixture: "empty-project", scope: "Configure / Validate / Inspector Reveal" }
```

### 設計済み (designed)

表記: `bundles`のうち`planned:`は修正Bundle (未登録、design_changeでroadmapへ追加する予定のid)。step 7の項目 (designed_pendingから移動) の`planned:`はroadmap.yaml section "Production Verification Fixes" に登録済みの修正Bundleを示す。`markers_to_add`は実装Bundleが付与するUI Marker (Editor UI.md §19)。それ以外のMarkerは既存。

```yaml
designed:
  # --- 既存GUIの範囲 (製品機能の追加なし) ---
  - id: "cp.registry.duplicate-name-selection"
    replaces: "cp.registry.duplicate-name-table (§9 記述例。未実装のTable追加GUIを前提にしていたため選択 / 識別に限定)"
    bundles: ["workbench.views", "registry.identity", "resolver.dynamic", "editor.inspector"]
    spec: "Editor UI.md §4 / §7 / §9 / §19 Item Identity、App Editer.md §7"
    fixture: "registry-duplicate-name"
    steps:
      - "View: Show Registry -> 同名Table 'Enemy' をitem.identity=Aでclick -> Aのみaria-selected=true、Inspector header 'Enemy'、propertiesにAの列"
      - "item.identity=Bをclick -> Bのみ選択、propertiesがBの列"
      - "Inspector Open -> editor.definition Tab 1件、再Openでも1件"
    markers_to_add: []

  - id: "cp.data.grid-selection"
    bundles: ["editor.data-ui", "editor.registry-ui", "editor.inspector", "workbench.views"]
    spec: "App Editer.md §25 Kind Dispatch / §26、Editor UI.md §10 Shared Selection"
    fixture: "seeded-project"
    steps:
      - "Data -> Raw Data 'player' -> editor.grid、行数3、enum列はlabel、uuid列は関連行label (UUID非表示)"
      - "行click -> Inspector header / properties更新"
      - "再OpenでTab再利用"
    markers_to_add: []

  - id: "cp.editor.surfaces-content"
    bundles: ["editor.function-graph", "editor.debug-viewer", "workbench.views", "function.program-scan", "planned:workbench.ui-marker-completion"]
    spec: "Function Graph.md §6 / §8 / §11、Editor UI.md §14、App Editer.md §39 Editor Tabs"
    fixture: "seeded-project"
    steps:
      - "Dependency Graph -> Node 2 / Edge 1、executable (未保存Dependencyなし) -> Node click -> InspectorにFunction Binding"
      - "Debug Viewer -> Entity 5 -> Entity click -> Inspector更新"
      - "Explorer functions/player.ts -> Code Editor TabがDebug Viewer Tabと別に存在"
    markers_to_add: ["editor.graph.diagnostic"]

  - id: "cp.renderer.asset-navigation"
    bundles: ["renderer.registry", "asset.registry", "workbench.views", "editor.inspector"]
    spec: "App Editer.md §28 / §29、Editor UI.md §9 / §12"
    fixture: "seeded-project"
    steps:
      - "Renderer view -> 'Renderer Registry' / 'Renderer Binding' group -> renderer click -> Inspector + Renderer Editor Tab"
      - "Assets -> Asset click -> Asset Editor Tab (kind / source)"
    markers_to_add: []

  - id: "cp.build.export-checklists"
    bundles: ["build.deploy", "build.deploy-ui-conformance", "build.deploy-row-label", "build.validation", "planned:workbench.ui-marker-completion"]
    spec: "Editor UI.md §13、App Editer.md §31 Build Target Filter"
    fixture: "seeded-project"
    steps:
      - "Seed ON -> Raw Data tablesにplayer / team"
      - "行 'Row 2' を除外 -> state Excluded + 説明title、表示にUUIDなし"
      - "Assets / Functions / Scripts / Configに項目"
      - "'Row 2' (Function Binding B2のtarget行) を再度含める -> built-in Templateでvalidation valid (§17 Build Target FilterとFixture Bindingの参照条件)"
      - "Output Path空 -> validation invalid、action disabled、診断表示"
      - "Host変更 -> Surface再Openで保持 (Host / Template と空のOutput Pathが保持され、validation invalid のまま。App Editer.md §31 Build Configuration Persistence)"
    markers_to_add: ["build.export.<section>.toggle (+item)", "build.export.<section>.state (+item, data-pae-state)", "build.export.diagnostic"]

  - id: "cp.build.export-scaffold"
    writes: "working-directory"
    bundles: ["build.deploy", "build.deploy-projection", "planned:tooling.gui-fixtures", "planned:tooling.gui-debugger-workspace-switch"]
    spec: "Deploy Configuration.md §4 UI操作フロー 6-7 / §5 Scaffold規則、Editor UI.md §13 / §14"
    fixture: "empty-project (書込Checkpoint。Per-Checkpoint Workspaceの書込契約が成立する場合のみ実行)"
    steps:
      - "Template選択 -> validation valid、file一覧に compose.yml、start-command 'docker compose -f compose.yml up -d'"
      - "初回 Build / Export / Scaffold 実行 -> Build Logに 'Build / Export: writing N files'、'Scaffold: ...compose.yml'、'Build / Export finished. ...' の生成成功entry (Errorなし)"
      - "初回生成後の再Validation -> file一覧の採用予定名が 'compose-001.yml (compose.yml)'"
      - "再実行 (2回目の Build / Export / Scaffold) -> Build Logに 'Scaffold: ...compose-001.yml' と 'Build / Export finished. ...' の生成成功entry、'Scaffold file already exists and is not overwritten' のError entryなし"
      - "再実行後の再Validation -> 採用予定名が 'compose-002.yml (compose.yml)'"
    markers_to_add: []
    note: >-
      GUIで観測するのは操作の実行、生成成功のBuild Log、採用予定名の表示まで。採用予定名の表示だけを非上書きの成功として扱わない。
      既存ファイル内容が上書きされないこと・生成ファイルの内容と決定性は既存の契約テスト (deployProjection / buildExportWriter) と
      Deploy E2E (completion.end-to-end、sequenced compose-001.yml + determinism) の責務とし、GUI検証へ重複させない

  - id: "cp.build.deploy-template-registrar"
    writes: "profile"
    bundles: ["build.deploy-template-registrar", "build.deploy-selection-lifecycle", "build.deploy-inspector-reveal", "build.deploy-inspector-configuration-sync"]
    spec: "Deploy Configuration.md §3.3 / §4 Template Registrar / §4 Inspector Reveal"
    fixture: "empty-project + profile clean (Invalid表示はprofile invalid-template)"
    steps:
      - "builtinを開く -> deploy-template.readonly、Saveなし"
      - "New Deploy Template -> 不正値 -> validation invalid、Save disabled -> 修正 -> Save -> Side BarにUser項目、Diagnostics"
      - "Duplicate (Quick Inputにid) -> Build / Exportでuser Template選択 -> Inspector 'Referenced by Selection: Yes'"
      - "Delete -> 確認dialog -> 一覧から消える"
      - "profile invalid-template: Invalid項目 -> deploy-template.invalid + Deleteのみ"
    markers_to_add: []
    note: "deploy-template.field の data-pae-item はSchema path (UUIDでない)。Field特定はitem.text (表示label) で行う (Editor UI.md §19)"

  - id: "cp.workbench.project-switch"
    bundles: ["workbench.views-state-consistency", "build.deploy-selection-lifecycle", "planned:workbench.ui-marker-completion", "planned:tooling.gui-debugger-workspace-switch"]
    spec: "App Editer.md §39 Views State Consistency"
    fixture: "seeded-project -> seeded-project-b"
    steps:
      - "Row選択 + Template選択 + Grid Tab表示 -> Project切替 -> Status Bar Ready"
      - "Inspector empty、Template選択解除、前ProjectのTabなし、Registryにseeded-project-bの項目のみ"
    markers_to_add: ["inspector.empty"]

  # --- 新規GUI (修正Bundleで実装) ---
  - id: "cp.inspector.property-edit"
    writes: "working-directory"
    bundles: ["planned:editor.registry-ui-surface", "planned:editor.inspector-surface"]
    spec: "Editor UI.md §2 / §4 Empty Selection / §6 / §7 / §8 / §16、App Editer.md §25 / §39 Inspector"
    fixture: "seeded-project"
    steps:
      - "選択なし -> inspector.empty、Save / Delete Actionなし"
      - "Grid行選択 -> 列ごとにKind対応Control"
      - "int列変更 -> Save (Icon Button、title / aria-label) -> Grid表示更新"
      - "不正値 -> Inline Message、Save disabled、Grid表示不変"
      - "writable=false列もenabledで編集・保存でき、Runtimeでは変更できないことの説明に到達可能 (Editor UI.md §6 Read-only at Runtime Column)"
    markers_to_add: ["inspector.property (+item column uuid)", "inspector.property.control (+item)", "inspector.property.message (+item)", "inspector.property.help (+item)", "inspector.empty", "inspector.action.save", "inspector.action.delete"]

  - id: "cp.inspector.binding-section"
    writes: "working-directory"
    bundles: ["planned:editor.inspector-surface"]
    spec: "Editor UI.md §5 / §8 / §11 / §12、Function Graph.md §6"
    fixture: "seeded-project"
    steps:
      - "行選択 -> Binding Add -> 候補 (Function) -> 初期定義 -> Save -> inspector.binding +1 (capture new_item) -> Graph Node +1"
      - "Delete (destructive) -> 一覧から消え、Node数が戻る"
      - "Renderer Bindingも同様"
    markers_to_add: ["inspector.binding (+item)", "inspector.binding.add", "inspector.binding.candidate (option +item)", "inspector.binding.save", "inspector.binding.delete (+item)"]

  - id: "cp.inspector.function-binding-component"
    writes: "working-directory"
    bundles: ["planned:editor.inspector-surface", "planned:editor.inspector-runtime-persistence-binding"]
    spec: "Editor UI.md §11 (Function Runtime / Persistence Binding含む)、Function Graph.md §7、App Editer.md §17 Persistence系 / §19 Source key"
    fixture: "seeded-project"
    steps:
      - "Function Binding選択 -> execution.kind / input source / parameter / merge変更 -> Save -> Graph Node表示更新"
      - "source: input + key 'jump' を設定 -> Save -> Input一覧に 'jump'"
      - "Save primitiveのBinding (key 'slot1') を追加 -> Save"
    markers_to_add: ["inspector.function-binding.execution", "inspector.function-binding.source (input名はitem.text)", "inspector.function-binding.key", "inspector.function-binding.parameter", "inspector.function-binding.merge"]

  - id: "cp.data.grid-structural-edit"
    writes: "working-directory"
    bundles: ["planned:editor.data-grid-structural", "planned:editor.inspector-surface"]
    spec: "Editor UI.md §6 Structural / Property Responsibility、App Editer.md §12 / §26"
    fixture: "seeded-project"
    steps:
      - "Grid Add Row -> InspectorにRow Draft (Gridには未追加)"
      - "値入力 -> Save -> Gridに行追加 (capture new_item)"
      - "Delete Row -> 確認 -> 行が消えInspector empty"
      - "Draft中に別行選択 -> Draft破棄、Grid行数不変"
    markers_to_add: ["editor.grid.add-row", "editor.grid.delete-row (+item)", "inspector.draft"]

  - id: "cp.registry.definition-edit"
    writes: "working-directory"
    bundles: ["planned:editor.registry-editor", "planned:editor.inspector-surface"]
    spec: "Editor UI.md §6 / §9 (Registry定義の新規作成) / §19、App Editer.md §6 / §7 / §8 / §10 / §11 / §26 / §39 Editor Tabs"
    fixture: "registry-duplicate-name"
    steps:
      - "Side Bar Table GroupのNew -> Registry Editor Tab + Selection -> Inspectorでlabel 'Enemy' (nameは未使用のsnake case) -> 同名ラベル3件 (capture new_item)"
      - "列追加 (kind select) -> 並べ替え -> Inspectorで列label変更 -> Data / Physical Tableに反映"
      - "列削除 -> Table削除 (確認) -> Registry / Dataから消える"
      - "Function GroupにNewがない"
    markers_to_add: ["sidebar.registry.new (+group kind via item.text)", "editor.registry.columns", "editor.registry.column (+item)", "editor.registry.add-column", "editor.registry.remove-column (+item)", "editor.registry.move-column (+item)", "editor.registry.enum-values", "editor.registry.enum-value", "editor.registry.relation-joins", "editor.registry.delete"]

  - id: "cp.function-graph.edge-edit"
    writes: "working-directory"
    bundles: ["planned:editor.function-graph-edges"]
    spec: "Function Graph.md §6 / §8 / §9"
    fixture: "seeded-project-pending-dependency"
    steps:
      - "Graph -> 未保存Dependency (B1->B3) が候補、executable false、NodeにInput / Parameter / Output / Binding State"
      - "候補確定 -> Edge +1、executable true"
      - "Edge Delete -> 候補に戻る、executable false"
      - "cycleになる接続 -> 診断"
    markers_to_add: ["editor.graph.candidate (+item target binding uuid)", "editor.graph.connect (+item)", "editor.graph.edge.delete (+item)", "editor.graph.executable (data-pae-state)", "editor.graph.node.detail (+item)"]

  - id: "cp.debug-viewer.canvas-preview"
    bundles: ["planned:renderer.primitive-catalog", "planned:editor.debug-viewer-surface", "planned:workbench.runtime-output"]
    spec: "App Editer.md §27 Primitive Renderer Catalog / §39 Debug Viewer / §24 / §33、Editor UI.md §14"
    fixture: "seeded-project"
    steps:
      - "Debug Viewer -> Canvasにrenderer binding 1件 (DOM) -> click -> Inspectorにrenderer binding"
      - "Camera pan / zoom / reset"
      - "Direct Manipulation (writable値) -> Runtime State panelに反映、Data GridのRaw Dataは不変"
      - "Preview step -> Runtime State / Function Output / Event Logにentry"
    markers_to_add: ["editor.debug.canvas", "editor.debug.canvas.item (+item)", "editor.debug.camera (data-pae-state)", "editor.debug.camera.pan", "editor.debug.camera.zoom", "editor.debug.camera.reset", "editor.debug.manipulate (+item)", "editor.debug.preview.step", "editor.debug.frame"]

  - id: "cp.workbench.status-bar"
    writes: "working-directory"
    bundles: ["planned:workbench.status-bar-runtime-build"]
    spec: "Editor UI.md §3 Status Bar"
    fixture: "seeded-project"
    steps:
      - "Runtime 'Stopped' / Build 'Not Built' 表示"
      - "Preview step -> Runtime状態変化"
      - "Build / Export成功 -> 'Exported'、Validation invalid -> 'Invalid'"
    markers_to_add: ["status: status.primitiveAppEditor.runtime", "status: status.primitiveAppEditor.build"]

  - id: "cp.completion.authoring-flow"
    writes: "working-directory"
    bundles: ["completion.end-to-end", "planned:editor.registry-editor", "planned:editor.data-grid-structural", "planned:editor.inspector-surface", "planned:editor.function-graph-edges", "planned:editor.debug-viewer-surface"]
    spec: "App Editer.md §37 Core Flow (Editor GUI経由)"
    fixture: "empty-project"
    steps:
      - "Table / 列作成 -> 行追加・値入力 -> Function Binding追加 -> Dependency確定 -> Preview step -> Build / Export valid -> Scaffold"
    note: "生成Applicationの起動 / API検証はDeploy E2E (completion.end-to-end) の責務で含めない"

  # --- GUI Verification Cycle step 7 (Issue #224) の修正Bundle。designed_pendingから移動 (tooling.gui-maps-production-fixes) ---
  - id: "cp.function.declaration-registration"
    bundles: ["planned:function.declaration-scan-registration", "editor.inspector-surface"]
    spec: "App Editer.md §30 Function Definition Declaration、Editor UI.md §5 / §11"
    fixture: "declared-function-project"
    steps:
      - "Functions -> Function Registry に Declaration 'linear' 1件 (Fixtureはfunction_registryを持たず、Function Scanが登録)"
      - "Raw Data 'item' の行選択 -> Binding Add -> 候補に Function 'linear'"
      - "functions/notes.ts (Declarationでない Program) は Function Registry に現れない"
    markers_to_add: []

  - id: "cp.registry.table-namespace"
    writes: "working-directory"
    bundles: ["planned:registry.table-namespace-change", "editor.registry-editor"]
    spec: "App Editer.md §4 Logical Namespace / §6 Table、Editor UI.md §9 Registry Definition Creation"
    fixture: "empty-project"
    steps:
      - "Side Bar Table GroupのNew -> Inspector schema control の既定値 items"
      - "schema を logs に変更 -> Save -> Registry / Data のTable項目に logs が反映 (Data Physical Table の表示名が logs namespace)"
      - "schema を items に戻す -> Save -> 反映"
    markers_to_add: []

  - id: "cp.registry.relation-identity"
    writes: "working-directory"
    bundles: ["planned:registry.relation-identity", "planned:editor.relation-identity-ui"]
    spec: "App Editer.md §10 Human Identity / Row Identity Join、Editor UI.md §9 Registry Definition Creation / §19 Item Identity"
    fixture: "uuid-relation-project"
    steps:
      - "Side Bar Relation GroupのNew -> Inspector で name 'member_user' / label 'Member User' -> Save -> Side Bar / Editor Tab 見出しが 'Member User'"
      - "Registry Editor で Add Join -> join table 'account' -> main column 'user' -> join column 候補に 'Row Identity' -> 選択 -> join 1件"
      - "既存Relation 'account_ref' (main table 同一) と並んで両方が name / label で区別できる (同じ main table 名だけの表示にならない)"
    markers_to_add: ["editor.registry.join-column.candidate (option +item。Row IdentityはItem Identityを持たないため item.text 'Row Identity' で特定)"]
    markers_as_implemented: []
    marker_note: "editor.relation-identity-ui は join column の選択を Workbench Quick Pick (Code OSS所有、PAE Marker付与不可) で実装した。GUI Map は Quick Pick の role locator (option:Row Identity、候補内で一意) で特定する"
    view_note: "両Relationの name / label による区別は Registry view の Relation Group (App Editer.md §39 Side Bar) で観測する。Data view は Physical Table / Raw Data のみで Relation を表示しない (GUI Re-verification f2a17b46d2b、§16)"

  - id: "cp.data.uuid-column-input"
    writes: "working-directory"
    bundles: ["planned:editor.uuid-column-input", "planned:editor.relation-identity-ui", "planned:editor.inspector-inline-validation"]
    spec: "App Editer.md §7 / §25 Kind Dispatch / Relation Value Resolve、Editor UI.md §6 Component Dispatch / Inline Validation"
    fixture: "uuid-relation-project"
    steps:
      - "Raw Data 'verification' 行選択 -> 'target' (Relationなしのuuid列) は uuid field (text input)"
      - "'not-a-uuid' 入力 -> Inline Message、Save disabled -> 'account' Row 1 のRow Identity (manifest値) 入力 -> Save -> GridにUUID表示"
      - "Raw Data 'member' 行選択 -> 'user' (Row Identity joinのRelationあり) は select、候補は 'account' 行のlabel"
      - "行自身のRow Identityの入力Controlは表示されない"
    markers_to_add: []

  - id: "cp.registry.column-unique-array"
    writes: "working-directory"
    bundles: ["planned:registry.column-unique-array", "planned:editor.column-unique-array-ui", "planned:editor.inspector-inline-validation"]
    spec: "App Editer.md §8 Array / Unique / §11 Usage、Editor UI.md §6 Component Dispatch / Inline Validation / §9 Registry Definition Creation"
    fixture: "uuid-relation-project"
    steps:
      - "Registry Editor 'account' -> Add Column kind array -> element kind text -> 列 'tags' 追加"
      - "列 'code' (text) の Inspector で unique ON -> Save"
      - "Raw Data 'account' 行で 'tags' の array editor に要素2件 -> Save -> Grid に要素Listの要約"
      - "別行の 'code' に既存値を入力 -> Inline Message、Save disabled"
      - "Enum 'role' の Inspector で group_tags にタグ追加 -> Save -> 再選択で保持"
    markers_to_add: ["inspector.array (+item column uuid)", "inspector.array.add (+item)", "inspector.array.element (+item)"]
    markers_as_implemented: ["inspector.property.control (array editor group、+item column uuid)", "inspector.property.array.add (+item)", "inspector.property.array.element (+item)"]
    marker_note: "editor.column-unique-array-ui は array editor の Marker を inspector.property.* 配下 (INSPECTOR_ARRAY_MARKERS) として実装した。GUI Map は実装済みMarkerを使用し、同一array内の要素は data-pae-item が共通のため要素単位の特定は role + accessible name で行う"

  - id: "cp.data.value-display"
    writes: "working-directory"
    bundles: ["planned:editor.data-grid-json-display", "planned:editor.timestamp-timezone"]
    spec: "App Editer.md §8 Date / Timestamp、Editor UI.md §6 Date / Timestamp Input / Structural / Property Responsibility"
    fixture: "seeded-project + profile timezone-tokyo"
    steps:
      - "Raw Data 'player' -> json列のcellがJSON textの要約 ('[object Object]' を含まない)"
      - "行選択 -> timestamp に 2026-12-01 10:00 を入力 -> Save -> Grid / Inspector の表示が 2026-12-01 10:00 (Asia/Tokyo を示す表示)"
      - "date 列の表示は入力した YYYY-MM-DD のまま"
    markers_to_add: []
    note: "保存値がUTC (2026-12-01T01:00:00Z) であること、SQLite / API / PostgreSQL の一貫性は契約テストの責務とし、GUIでは表示のみ観測する"
    input_value_note: "Inspector datetime-local Control の値 (input_value) は HTML の正規化形式 (valid normalized local date and time string。秒が0なら秒を省略) で照合する: 09:00:00 -> 'YYYY-MM-DDT09:00'。表示上の秒の有無 (step 1) とは独立 (GUI Re-verification f2a17b46d2b、§16)"
    input_key_note: "Joined At (datetime-local) の year segment は4桁入力後も次の segment へ自動で進まない (最大6桁を受け付ける) ため、year 入力後に ArrowRight で hour segment へ明示的に移動する (GUI Re-verification f3d624b9613、§16)"

  - id: "cp.workbench.tab-title-rename"
    writes: "working-directory"
    bundles: ["planned:workbench.views-tab-title", "editor.registry-editor"]
    spec: "App Editer.md §39 Views State Consistency、Editor UI.md §10"
    fixture: "empty-project"
    steps:
      - "Enum GroupのNew -> Inspector name 'status' -> Save -> Registry Editor Tab 見出しが 'status'"
      - "Enum GroupのNew をもう1回 -> name 'priority' -> Save -> Tab 'status' / 'priority' が並び、既定名 'enum_1' のTabが残らない"
      - "'status' を Side Bar から再Open -> Tab数不変 (同一Target再利用)"
    markers_to_add: []

  - id: "cp.inspector.registry-name-validation"
    writes: "working-directory"
    bundles: ["planned:editor.inspector-inline-validation"]
    spec: "Editor UI.md §6 Inline Validation、App Editer.md §6 / §7"
    fixture: "registry-duplicate-name"
    steps:
      - "Table enemy の Inspector name に 'Enemy' (大文字) -> Inline Message、Save disabled"
      - "Table enemy_2 の name を 'enemy' -> Physical名衝突の Inline Message、Save disabled"
      - "Selection変更 -> 永続状態の name が表示される (違反値を保存済みのように表示しない)"
    markers_to_add: []

  - id: "cp.inspector.save-pointer"
    writes: "working-directory"
    bundles: ["editor.inspector-surface", "planned:editor.inspector-input-commit"]
    spec: "Editor UI.md §6 Component Dispatch / §6 Edit Value Commit / §8 (Save Icon Button)"
    fixture: "seeded-project"
    steps:
      - "Grid行選択 -> int列に値を type (focusを外さない) -> Save を pointer click 1回 -> Grid表示更新、Inspector dirtyなし"
    markers_to_add: []
    note: >-
      Step 6 F-15 の追加検証 (未確認事項の再現確認)。製品の修正Bundleを前提にしない。
      Step 4 (gui_verification) で失敗した場合のみ、記録を Owner triage (step 5) で扱う。
      GUI Re-verification (f2a17b46d2b) で失敗 (s07 operation_error、Save disabled) し、Owner判断で修正Bundle
      editor.inspector-input-commit (Editor UI.md §6 Edit Value Commit) を追加した (§16)

  - id: "cp.workbench.app-explorer-programs"
    bundles: ["planned:workbench.app-explorer-programs"]
    spec: "App Editer.md §39 Side Bar / §3"
    fixture: "seeded-project"
    steps:
      - "App Explorer -> Working Directory 配下に functions/linear.ts / functions/player.ts / scripts/setup.ts"
      - "App Explorer に file作成 Action がない"
    markers_to_add: []


  # --- GUI Verification Cycle step 7 (Step 6 再検証 51165eb、PR #264) の修正Bundle。designed_pending_step6_reverificationから移動 (tooling.gui-maps-step6-reverification-fixes) ---
  - id: "cp.build.export-selection-persistence"
    writes: "working-directory"
    bundles: ["planned:build.export-configuration-selection-lifecycle", "build.deploy-ui-conformance", "build.deploy-selection-lifecycle", "planned:tooling.gui-fixtures-step6-reverification-fixes"]
    spec: "App Editer.md §31 Build Configuration Persistence、Editor UI.md §13"
    fixture: "seeded-project -> seeded-project-b (Project Switch)"
    steps:
      - "Build / Export Configuration Open (fixture は build.configuration.json なし = 未保存) -> 全 Raw Data table が Included、data-pae-default の項目なし"
      - "Raw Data table 'team' を Excluded (rows.state / tables.state data-pae-state Excluded。最初の選択変更で保存済みになる)"
      - "Explorer の New File で scripts/extra.ts を作成・保存 -> 'team' は Excluded のまま。Scripts に extra.ts が Included で、既定値の項目として区別表示 (data-pae-default true)"
      - "Surface を閉じて再Open -> 'team' は Excluded のまま"
      - "Side Bar Table Group の New で Table を作成 -> Raw Data tables に新Tableが Excluded、既定値の項目として区別表示"
      - "新Tableを Included に変更 -> 区別表示が消える"
      - "Project Switch (seeded-project-b) -> 元の Project へ戻る -> 'team' Excluded、新Table Included で区別表示なし、extra.ts は Included で区別表示あり (build.configuration.json の default_items から復元)"
    markers_to_add: ["build.export.<section>.state (+item, data-pae-state Included | Excluded、既定値の項目は data-pae-default true)"]
    note: >-
      Seed出力の内容 (除外したtableが 002_seed_data.sql に無いこと)、build.configuration.json の内容・決定性・default_items、
      未保存の状態で新しく現れたtableが Included になり file が書かれないことは単体 / 契約テストの責務とし、GUIで観測しない
    markers_as_implemented: ["build.export.raw-data.state (+item table uuid、data-pae-state Included | Excluded、既定値の項目は data-pae-default true)", "build.export.scripts.state (+item Working Directory path)"]
    marker_note: "Raw Data tables の checklist は build.export.raw-data.* として実装された (tables section は無い)。除外した table の行は rows checklist から除かれる (Excluded 表示ではない) ため、GUI Map は 'team' 行の件数 0 で観測する"
    operation_note: "Explorer の New File は Enter で空 file を書き込むため保存操作を持たない。Code OSS Explorer は Command Palette label の確認済み一覧に無いため keybinding (ControlOrMeta+Shift+E) で表示する"

  - id: "cp.inspector.function-binding-constructor"
    writes: "working-directory"
    bundles: ["planned:editor.function-binding-constructor", "editor.inspector-surface"]
    spec: "Editor UI.md §11 Binding Section Authoring (Constructor値の編集) / §6 Component Dispatch、App Editer.md §14 / §15 / §16 / §19"
    fixture: "seeded-project"
    steps:
      - "Function Binding B1 (Linear) を選択 -> Inspector に constructor 'subtract_b' (bool) が有効値 false、state default で出る (保存値ではない)。Reset to Default は disabled"
      - "subtract_b を true -> Save -> 別のSelection -> B1 再選択 -> true、state explicit が保持される"
      - "subtract_b を false -> Save -> 再選択 -> false、state explicit (既定値と同じ値でも明示値のまま)"
      - "Reset to Default -> Save -> 再選択 -> 有効値 false、state default に戻る。Reset to Default は disabled"
    markers_to_add: ["inspector.function-binding.constructor (+item constructor name、data-pae-state explicit | default)", "inspector.function-binding.constructor.reset (+item constructor name)"]
    note: >-
      text の列挙値 (select)、定義に無い名前の拒否、保存値が absent ({} を含む) / 明示値 false であることの判定、
      default の無い要素で Reset が disabled になること、Build Definition への反映は単体 / 統合テストの責務
    markers_as_implemented: ["inspector.function-binding.constructor (bool は checkbox、+item constructor name、data-pae-state explicit | default)", "inspector.function-binding.constructor.reset (+item constructor name)"]
    marker_note: "bool の値は DOM の checked property (checked 属性なし、input_value は 'on') で §9 Expectation が読めないため、constructor Marker の :checked を css locator (justification付き) で数える (1 = true / 0 = false)"
    fixture_note: "seeded-project の B1 は constructor 値を保存しない ({}: subtract_b は Registry 既定値 false を表示)。B2 は subtract_b false を明示保存する (tooling.gui-maps-step6-reverification-fixes の integration fix)"

  - id: "cp.registry.relation-join-validation"
    writes: "working-directory"
    bundles: ["planned:editor.registry-editor-relation-inline-validation", "editor.relation-identity-ui"]
    spec: "Editor UI.md §6 Inline Validation / §9 Relation / §19、App Editer.md §10 Validate"
    fixture: "uuid-relation-project"
    steps:
      - "Relation 'Account Ref' の Registry Editor Tab -> Add Join -> join table 'account' -> main column 'Row Identity' を選択"
      - "join column 候補で text 列 'name' に Row Identity は uuid 列とのみ結合できる理由、'Row Identity' に両方を Row Identity にできない理由が表示される (UUIDなし)"
      - "'name' を選択 -> join 一覧の件数は不変、join 一覧近傍に理由の Inline Message (editor.registry.relation-joins.message)"
      - "Add Join -> join table 'account' -> main column 'user' (uuid) -> join column 'Row Identity' -> relation type を選択 -> join が追加され、Inline Message が消える"
    markers_to_add: ["editor.registry.relation-joins.message"]
    note: >-
      期待結果の Authority は App Editer.md §10 Validate (Issue #269 Owner判断)。kind 不一致による拒否は
      一方が Row Identity で他方が非 uuid 列の組のみを対象とし、Registry Column 同士の kind 不一致 (例: uuid 列 'user' と text 列 'name') は
      現行契約で受理されるため reject を期待しない。array / json 列の拒否、Save時 reject の文言、UUID を含まないことは単体 / 統合テストの責務
    markers_as_implemented: ["editor.registry.relation-joins.message (data-pae-state valid | invalid)"]
    marker_note: "join column の理由は Workbench Quick Pick の候補 description として表示され、候補は role option + accessible name '<label>, <理由>' で特定する。table / column は表示 label ('Account' / 'Name' / 'User') で特定する。追加した join は fixture の既存 join と同じ表示 text を持つ (重複 join は Registry が受理する) ため、件数 2 で観測する"

  - id: "cp.build.application-dependencies"
    writes: "working-directory"
    bundles: ["planned:build.application-dependency-declaration", "build.application-code-integration", "build.deploy-ui-conformance", "planned:tooling.gui-fixtures-step6-reverification-fixes"]
    spec: "App Editer.md §31 Application Dependency Declaration / Build Validation、Editor UI.md §13"
    fixture: "dependency-declaration-project"
    steps:
      - "Build / Export Configuration Open -> Template 'docker-compose-default' 選択 -> validation valid、Dependency一覧に生成依存 (由来 生成) と宣言の nuget 1件 / npm 1件 (由来 宣言)"
      - "Config の config/application.dependencies.json を Excluded -> Dependency一覧に「宣言は未選択」、宣言の項目なし"
      - "再度 Included -> 宣言の項目が戻る"
      - "Code Editor で宣言の npm version を範囲指定 (^ 付き) に変更して保存 -> validation invalid、file path と key を含む diagnostic、Build / Export Action disabled"
      - "version を exact に戻して保存 -> validation valid"
    markers_to_add: ["build.export.dependencies", "build.export.dependency (+item ecosystem:name)"]
    note: >-
      生成 project file / package.json への統合内容・順序・決定性、生成依存との競合の判定は契約テストの責務
    markers_as_implemented: ["build.export.dependencies (data-pae-state integrated | declaration-not-selected)", "build.export.dependency (+item ecosystem:name、data-pae-state generated | declared)"]
    marker_note: "宣言が reject された状態の Build Configuration Validate は Dependency一覧を出さず invalid を返すため、invalid の step は diagnostic (build.export.diagnostic) と Action disabled のみを観測する"
    operation_note: "宣言 file は Code OSS 標準 Explorer (ControlOrMeta+Shift+E) から Code Editor で開き、cursor key と '^' 1文字の入力で version を編集する (Fixture の行構成に依存)"

  - id: "cp.registry.enum-value-display"
    bundles: ["planned:editor.registry-editor-enum-value-display", "editor.registry-editor"]
    spec: "Editor UI.md §9 Enum"
    fixture: "seeded-project"
    steps:
      - "Enum 'Job' の Registry Editor Tab -> 値 'Warrior' の label と value 'warrior' が別要素で表示され、連結した1語 'Warriorwarrior' として表示されない"
    markers_to_add: ["editor.registry.enum-value.label (+item)", "editor.registry.enum-value.value (+item)"]
    markers_as_implemented: ["editor.registry.enum-value.label (+item enum value)", "editor.registry.enum-value.value (+item enum value、label と異なる場合のみ)"]

  # --- PR #264 Owner決定 G-1 (Sample Application Core前提) の Bundle。designed_pending_sample_application_prerequisitesから移動 (tooling.gui-maps-registry-json-import) ---
  - id: "cp.registry.json-import"
    writes: "working-directory"
    bundles: ["planned:editor.registry-json-import", "editor.registry-editor", "planned:tooling.gui-fixtures-registry-json-import"]
    spec: "App Editer.md §6 Registry JSON Import / Registry Validate、Editor UI.md §9 Registry JSON Import / §19"
    fixture: "registry-import-project"
    steps:
      - "Explorer で config/registry-import-invalid.json の Context Menu -> Import into Registry -> 確認 Dialog で OK -> Error Notification に 'table_registry[0].columns[1].name' と理由が表示される (UUID なし)"
      - "Primary Side Bar / Registry に Table / Enum / Relation が追加されていない (同じ file の有効な enum も登録されない)"
      - "config/registry-import.json の Context Menu -> Import into Registry -> 確認 Dialog に Table 2 / Enum 1 / Relation 1 -> OK -> 成功 Notification"
      - "Side Bar / Registry に Table 'task' / 'owner'、Enum 'priority'、Relation 'task_owner' が表示され、Table 'task' が Selection される"
      - "Table 'task' の Registry Editor Tab -> Column 'title' (text) / 'priority' (enum priority) / 'owner' (uuid) が file の順で表示される"
      - "同じ file を再度 Import -> Error Notification (既存の定義と重複)。Side Bar / Registry の件数は不変"
    markers_to_add: []
    note: >-
      Context Menu / 確認 Dialog / Notification は Code OSS の既存 UI を使い、追加の UI Marker を持たない。
      登録結果は既存の Side Bar / Registry Editor の Marker で観測する
    markers_as_implemented: []
    marker_note: >-
      Context Menu の項目は ARIA menuitem 'Import into Registry'、確認 Dialog は Code OSS custom dialog の固定 DOM id
      (monaco-dialog-message-text / monaco-dialog-message-detail)、Notification は toast の message 要素と severity icon class
      (codicon-error / codicon-info) を css locator (justification付き) で観測する。Side Bar は label を表示するため、
      task / owner / priority / task_owner は固定 uuid の Item Identity と label (Task / Owner / Priority / Task Owner) で観測する。
      列の file 順は DOM index を使わず、Registry Editor の Move up / down の enabled / disabled で観測する
    operation_note: >-
      Explorer は keybinding (ControlOrMeta+Shift+E) で表示する。toast を一意にするため各 Import の前に
      Command Palette 'Notifications: Clear All Notifications' を実行する。Context Menu は Workbench DOM 内の custom menu を前提とする
      (custom title bar の既定。それ以外は profile の User/settings.json に window.menuStyle: custom)。
      不正 file の reason position は Registry Service の拒否を列へ絞り込んだ 'table_registry[0].columns[1]' であり、
      Notification はこの position と 'Bad Name' を含むことで観測する

  # --- Issue #293 (GitHub Actions Template) の Bundle。designed_pending_github_actions_templateから移動 (tooling.gui-maps-github-actions-template) ---
  - id: "cp.build.github-actions-template-registrar"
    writes: "profile"
    bundles: ["github-actions.template-ui", "github-actions.template-registry"]
    spec: "GitHub Actions Template.md §4 / §5、Editor UI.md §9 / §10 / §19"
    fixture: "empty-project + profile clean (Invalid表示はprofile invalid-github-actions-template)"
    steps:
      - "Build view 'GitHub Actions Templates' -> builtin 'directory-tree-projection' を開く -> github-actions-template.readonly、Saveなし"
      - "New -> workflow から permissions を削除 -> github-actions-template.save disabled、Key Path を含む Validation 表示 -> 修正 -> Save -> Side Bar に user 項目"
      - "Duplicate (Quick Input に id) -> Side Bar に user 項目 -> Delete -> 確認 dialog -> 一覧から消える"
      - "profile invalid-github-actions-template: Invalid項目 -> github-actions-template.invalid + Deleteのみ、Scaffold の Template 候補に出ない"
    markers_to_add: ["github-actions-template.readonly", "github-actions-template.invalid", "github-actions-template.field (+item Schema path)", "github-actions-template.save"]
    note: "github-actions-template.field の data-pae-item はSchema path (UUIDでない)。Field特定はitem.text (表示label) で行う (Editor UI.md §19)"
    markers_as_implemented: ["github-actions-template.readonly", "github-actions-template.invalid (+item Key Path)", "github-actions-template.field (+item Schema path)", "github-actions-template.save / duplicate / delete", "github-actions-template.validation (data-pae-state valid | invalid)", "sidebar.github-actions-template.duplicate / delete (+item origin:id)"]
    marker_note: "入力Control自身はMarkerとAccessible Nameを持たないため、Schema pathのfield直下のinput / textareaを css locator (justification付き) で操作する。Scaffold の Template 候補 (option) は Item Identity origin:id で数える"
    operation_note: "1つのGUI Mapは1つのprofileを宣言するため、全stepを profile invalid-github-actions-template (clean + Invalid 1件) で実行する。permissions の削除 / 修正は Workflow 全体の置換 (全選択 -> 削除 -> insert) で行う。Delete の対象は Duplicate で作成した Template"

  - id: "cp.build.github-actions-scaffold"
    writes: "working-directory"
    bundles: ["github-actions.template-ui", "github-actions.template-registry"]
    spec: "GitHub Actions Template.md §5 / §6 / §8、Editor UI.md §13 / §14 / §19"
    fixture: "empty-project + profile clean"
    steps:
      - "Scaffold Workflow -> builtin 'directory-tree-projection' 選択 -> github-actions-scaffold.target '.github/workflows/directory-tree-projection.yml'、validation valid"
      - "Scaffold -> Bottom Panel に生成成功の Log (Errorなし)"
      - "再 Validation -> validation invalid (既存Workflowとの衝突)、github-actions-scaffold.action disabled、連番名を提示しない"
      - "file名を '../x.yml' に変更 -> validation invalid (file名 / path逸脱)、action disabled"
      - "github-actions-scaffold.copy -> readme_example を clipboard へ (README は変更されない)"
    markers_to_add: ["github-actions-scaffold.template (+item origin:id)", "github-actions-scaffold.file-name", "github-actions-scaffold.target", "github-actions-scaffold.validation (data-pae-state valid | invalid)", "github-actions-scaffold.diagnostic", "github-actions-scaffold.action", "github-actions-scaffold.open", "github-actions-scaffold.readme-example", "github-actions-scaffold.copy"]
    note: >-
      生成fileの内容のbyte一致・非上書き・path逸脱の判定は契約テスト (github-actions.template-registry)、
      Workflowの実行結果 (directory.json) は github-actions.directory-tree-verification の責務とし、GUI検証へ重複させない。
      Editor は git / GitHub を操作しないため、GUI では commit / push / Workflow 実行を観測しない
    markers_as_implemented: ["markers_to_add のとおり (github-actions-scaffold.template の Item Identity は option 要素が持つ)"]
    marker_note: "生成成功の Log は Build Log view (panel.build_log) の entry で観測する"
    operation_note: "Tool は clipboard を直接読まないため、Copy の結果は file名入力欄への貼り付け (改行は入力欄が除く) で readme_example の見出しを照合する。README を書かないことは Code OSS Explorer に README.md が無いこと (fixture は README.md を持たない) で観測する"

  # --- GUI Verification Cycle step 7 (Step 6 再制作検証 3b1ff19、Issue #390) の Bundle。designed_pending_step6_productionから移動 (tooling.gui-maps-step6-production-fixes) ---
  - id: "cp.data.runtime-readonly-column-authoring"
    writes: "working-directory"
    bundles: ["planned:editor.raw-data-runtime-readonly-authoring", "editor.data-grid-structural", "planned:tooling.gui-fixtures-step6-production-fixes"]
    spec: "App Editer.md §8 Writable、Editor UI.md §6 Read-only at Runtime Column / Data Grid Row Draft / Inline Validation"
    fixture: "runtime-readonly-column-project"
    steps:
      - "Table 'Ticket' の Data Grid -> Add Row -> Row Draft。'Status' (enum、not_null、writable=false) / 'Opened On' (date、not_null、writable=false) の Control が enabled、説明に read-only at runtime"
      - "'Title' だけを入力 -> 'Status' / 'Opened On' に値が必須の Inline Message、Save disabled"
      - "'Status' = open、'Opened On' を入力 -> Save -> Grid に1行追加され、両列の値が表示される"
      - "保存した行を選択 -> 'Status' を closed へ変更 -> Save -> Grid の表示が更新される"
    markers_to_add: []
    markers_as_implemented: []
    operation_note: "選択とGrid表示はenum値のlabel ('Open' / 'Closed')。日付はsegment入力のため1 keyずつpressする (cp.data.value-displayと同じ操作)"

  - id: "cp.registry.column-display"
    bundles: ["planned:editor.registry-editor-column-display", "editor.registry-editor"]
    spec: "Editor UI.md §9 Column"
    fixture: "seeded-project"
    steps:
      - "Table 'Player' の Registry Editor Tab -> 列 'Level' の表示名と kind・属性が別要素で表示され、列の項目の text に連結した1語 'Levelint' が現れない"
      - "writable=false の列 'Serial' に read only が表示される"
    markers_to_add: ["editor.registry.column.label (+item)", "editor.registry.column.kind (+item)"]
    markers_as_implemented: ["editor.registry.column.label (+item column uuid)", "editor.registry.column.kind (+item column uuid、kindと属性を ' · ' で区切る)"]

  # --- GUI Verification Cycle step 7 (Step 6 再検証 04ea8ee、Issue #399) の Bundle。designed_pending_step6_production_04ea8eeから移動 (tooling.gui-maps-step6-production-04ea8ee) ---
  - id: "cp.debug-viewer.null-target-overwrite"
    bundles: ["planned:runtime.target-merge-null-base", "editor.debug-viewer-surface", "planned:tooling.gui-fixtures-step6-production-04ea8ee"]
    spec: "App Editer.md §21 Null Base State、§22 Runtime Contract"
    fixture: "null-target-overwrite-project"
    steps:
      - "Debug Viewer -> Preview Step -> frame が確定し、エラー表示がない"
      - "Bottom Panel Runtime State に 'Kana' = Seed Employee、'Score' = 2.5、'Active' = true が表示される"
      - "Table 'Employee' の Data Grid -> 'Kana' / 'Score' / 'Active' は空のまま (Raw Data は不変)"
    markers_to_add: []
    markers_as_implemented: []
    operation_note: "Runtime State の text 値は引用符付き ('Employee · Alice · Kana = \"Seed Employee\"')"

  - id: "cp.debug-viewer.diagnostic-target-name"
    bundles: ["planned:editor.diagnostic-target-display", "planned:runtime.target-merge-null-base", "planned:tooling.gui-fixtures-step6-production-04ea8ee"]
    spec: "Editor UI.md §14 Diagnostic Target Display、App Editer.md §21 Null Base State (overlay は null を補完しない)"
    fixture: "null-target-overlay-project"
    steps:
      - "Debug Viewer -> Preview Step -> frame が reject され、表示に Table 'Employee'・Column 'Score' の表示名と column UUID の両方が含まれる"
      - "Bottom Panel Diagnostics に同じ対象の表示名と UUID が含まれる。Runtime State は不変"
    markers_to_add: []
    markers_as_implemented: []
    operation_note: "UUID は Runtime Address (table / row / column uuid) として表示され、column UUID を含む。表示名は 'Employee · Alice · Score'。エラーの文言自体は照合しない"

  - id: "cp.inspector.binding-create-context"
    writes: "working-directory"
    bundles: ["planned:editor.binding-create-execution-context", "editor.inspector-surface"]
    spec: "Editor UI.md §11 Execution Context (新規作成)"
    fixture: "seeded-project"
    steps:
      - "Table 'Player' の行を選択 -> Add Binding -> Function 'Linear' -> form に Execution Context の選択肢 frontend / backend (未選択) と、未指定では Build が reject される説明が表示される。Save は有効"
      - "backend を選択 -> 説明が消える -> Save Binding -> Binding が追加される"
      - "追加した Function Binding を選択 -> Execution Context が specified、backend が選択済み"
    markers_to_add: ["inspector.binding.contexts", "inspector.binding.context (+item frontend / backend)"]
    markers_as_implemented: ["inspector.binding.contexts (data-pae-state = specified | unspecified)", "inspector.binding.context (+item frontend / backend)"]
    operation_note: "seeded-project の Function の表示名は 'linear' (executor Linear)。Checkbox の選択は :checked の件数で観測する (cp.inspector.function-binding-constructorと同じ)"

  - id: "cp.inspector.bool-unset"
    writes: "working-directory"
    bundles: ["planned:editor.bool-unset-state", "editor.data-grid-structural", "planned:tooling.gui-fixtures-step6-production-04ea8ee"]
    spec: "Editor UI.md §6 Unset Bool / Inline Validation / Data Grid Row Draft"
    fixture: "required-bool-project"
    steps:
      - "Table 'Task' の Data Grid -> Add Row -> Row Draft。'Done' (bool、not_null) は state unset、未入力の text と false に設定する Icon Button を表示。'Title' を入力しても 'Done' の値が必須の Inline Message、Save disabled"
      - "Icon Button を1回操作 -> state false、未入力の text と Icon Button が消える、Save enabled"
      - "Save -> Grid に1行追加され、'Done' に false が表示される"
      - "保存した行を選択 -> 'Done' は state false (unset ではない)"
    markers_to_add: ["inspector.property.bool.unset (+item column uuid)", "inspector.property.bool.set-false (+item column uuid)"]
    markers_as_implemented: ["markers_to_add のとおり (state は inspector.property.control の data-pae-state = unset | true | false)"]

  - id: "cp.function.declaration-new-file"
    writes: "working-directory"
    bundles: ["planned:function.declaration-new-file-notice", "function.declaration-scan-registration"]
    spec: "App Editer.md §30 Function Definition Declaration (新規作成直後の空Declaration)"
    fixture: "declared-function-project"
    steps:
      - "Explorer で functions/ に 'speed.function.json' を新規作成 (0 byte) -> Build Log に未記入の情報が表示され、この file の拒否の警告は表示されない"
      - "executor Linear の有効な Declaration を入力・保存 -> Function 'speed' が Side Bar に表示される"
      - "内容を不正な JSON に変えて保存 -> Build Log に拒否の警告が表示される"
    markers_to_add: []
    markers_as_implemented: []
    operation_note: "file の作成は Code OSS Explorer の New File、Declaration の入力は1回の input event。同じ保存で再Scanが複数回走ることがあるため、拒否の警告は1件以上で照合する"

  # --- GUI Verification Cycle step 7 (Step 6 再検証 4637c82、Issue #410) の Bundle。designed_pending_step6_production_4637c82から移動 (tooling.gui-maps-step6-production-4637c82) ---
  - id: "cp.inspector.registry-save-rejection-target"
    writes: "working-directory"
    bundles: ["planned:editor.registry-save-rejection-target", "editor.inspector-inline-validation"]
    spec: "Editor UI.md §6 Registry Save Rejection Target / Inline Validation、App Editer.md §6 Transaction"
    fixture: "null-target-overwrite-project"
    steps:
      - "Registry の Table 'Employee' の列 'Kana' を選択 -> 'Not null' を有効にして Save -> 'Not null' の Inline Message に 'Employee · Alice · Kana' が表示され、未保存の draft であることが示される"
      - "Table 'Employee' の Data Grid -> 行 'Alice' の 'Kana' は空のまま (Raw Data は不変)"
      - "列 'Kana' を再選択 -> 'Not null' は無効、Inline Message なし (Registry は不変、draft は Selection 変更で破棄)"
    markers_to_add: []
    markers_as_implemented: []
    operation_note: "draft は inspector.property の data-pae-draft = unsaved | rejected で観測する。Checkbox の選択は :checked の件数で観測する (cp.inspector.function-binding-constructorと同じ)。再選択は Table 'Employee' を選択してから行い、Selection の変更を確定させる"

  # --- PR #412 監査の別論点 (Issue #413) の Bundle。designed_pending_issue_413から移動 (tooling.gui-maps-registry-editor-enum-value-rejection) ---
  - id: "cp.registry.enum-value-rejection"
    writes: "working-directory"
    bundles: ["planned:editor.registry-editor-enum-value-rejection", "editor.registry-editor"]
    spec: "Editor UI.md §6 Registry Save Rejection Target / §9 Enum、App Editer.md §6 Transaction"
    fixture: "seeded-project"
    steps:
      - "Enum 'Job' の Registry Editor Tab -> 値は 'Warrior' / 'Mage' の2件、Inline Message なし"
      - "'Warrior' の Remove -> 値一覧の近傍の Inline Message に 'Player · Alice · Job' が表示され、値は2件のまま ('Warrior' が残る)"
      - "Add Value -> 値が3件になり、Inline Message が消える"
    markers_to_add: ["editor.registry.enum-values.message (data-pae-state valid | invalid)"]
    markers_as_implemented: ["editor.registry.enum-values.message"]
    operation_note: "Enum の値は UUID を持たず、Remove の Icon Button に data-pae-item がないため、値一覧内の accessible name 'Remove Warrior' で特定する。追加される値は 'value_1'"

```

```text
GUI検証対象外 (単体 / 統合 / 契約テスト / Deploy E2Eで検証済み。GUIへ重複させない)
  tooling.* / repository.* / foundation.*
  registry.* / function.* / binding.* / runtime.* / resolver.* の内部契約
  build.application-output / postgresql / web-program / web-program-input-validation /
    deploy-projection / deploy-setup-script の生成内容
  workbench.project-bridge-lifecycle
  workbench.ai-development (構成定義のみ。AI Coding Extensionは外部製品)
  completion.end-to-end の Deploy E2E
  build.application-code-integration / build.web-program-value-conformance の生成内容と生成APIの応答
  registry.column-unique-array / registry.relation-identity / editor.timestamp-timezone の Storage / Projection / API の契約
```

### 設計済み・GUI Map未作成 (designed_pending)

GUI Verification Cycle step 7 (Issue #224) で設計したCheckpointの待機block。`bundles`の`planned:`はroadmap.yaml section "Production Verification Fixes" に登録済みで未実装の修正Bundleを示す。GUI Map YAMLは対象Bundleの実装とFixture生成 (tooling.gui-fixtures-production-fixes) の後に tooling.gui-maps-production-fixes が作成し、そのときに本blockの項目を「設計済み (designed)」blockへ移す (designedのGUI Map存在検証 tests/test_designed_maps.py の対象をその時点で拡張する)。

tooling.gui-maps-production-fixes で全10件のGUI Map YAMLを作成し、「設計済み (designed)」blockへ移した (tests/test_designed_maps.py の designed 件数 27)。

```yaml
designed_pending: []
```

### 設計済み・GUI Map未作成 (designed_pending, Step 6 再検証)

GUI Verification Cycle step 7 (Step 6 再検証 main 51165eb、PR #264 Owner決定) で設計したCheckpointの待機block。`bundles`の`planned:`はroadmap.yaml section "Step 6 Re-verification Fixes (51165eb)" に登録した未実装の修正Bundleを示す。GUI Map YAMLは対象Bundleの実装とFixture生成 (tooling.gui-fixtures-step6-reverification-fixes) の後に tooling.gui-maps-step6-reverification-fixes が作成し、そのときに本blockの項目を「設計済み (designed)」blockへ移す (tests/test_designed_maps.py の designed 件数と本blockの空検証をその時点で拡張する)。`markers_to_add`は実装Bundleが付与するUI Marker (Editor UI.md §19)。

GUI検証対象外 (契約テスト / Deploy E2E の責務): 除外したRaw DataがSeedへ出力されないこと (Export内容)、依存宣言の生成project fileへの統合内容と決定性、認証拡張点とCORS順序 (build.application-auth-extension-contract は GUI を持たない)、操作マニュアルの内容。

tooling.gui-maps-step6-reverification-fixes で全5件のGUI Map YAMLを作成し、「設計済み (designed)」blockへ移した (tests/test_designed_maps.py の designed 件数 32)。

```yaml
designed_pending_step6_reverification: []
```

### 設計済み・GUI Map未作成 (designed_pending, Sample Application Core前提)

PR #264 Owner決定 G-1 で設計したCheckpointの待機block。`planned:`は roadmap.yaml section "Sample Application Core Prerequisites (PR #264 G-1 / G-2)" の未実装Bundle。GUI Map YAMLは対象Bundleの実装とFixture生成 (tooling.gui-fixtures-registry-json-import) の後に tooling.gui-maps-registry-json-import が作成し、そのときに本blockの項目を「設計済み (designed)」blockへ移す。

GUI検証対象外 (単体 / 統合 / 契約テストの責務): Import の検証規則の網羅、ROLLBACK 後に Physical Table が残らないこと、uuid の保持・生成、Application Definition の `registry` の内容・順序・決定性 (build.application-definition-registry-projection は GUI を持たない)。

tooling.gui-maps-registry-json-import で cp.registry.json-import のGUI Map YAMLを作成し、「設計済み (designed)」blockへ移した (tests/test_designed_maps.py の designed 件数 33)。

```yaml
designed_pending_sample_application_prerequisites: []
```

### 設計済み・GUI Map未作成 (designed_pending, GitHub Actions Template)

Issue #293 (design_change) で設計したCheckpointの待機block。`bundles`はroadmap.yaml section "GitHub Actions Template (Issue #293)" に登録したBundle。GUI Map YAMLは対象Bundleの実装とFixture生成 (profile `invalid-github-actions-template`、github-actions.template-ui) の後に tooling.gui-maps-github-actions-template が作成し、そのときに本blockの項目を「設計済み (designed)」blockへ移す (tests/test_designed_maps.py の designed 件数と本blockの空検証をその時点で拡張する)。`markers_to_add`は実装Bundleが付与するUI Marker (Editor UI.md §19)。

GUI検証対象外 (契約テスト / 実GitHub検証の責務): 生成Workflow fileの内容のbyte一致・非上書き・path逸脱の判定、Workflowの実行結果 (directory.json)、再帰実行・並行pushの安全性。

tooling.gui-maps-github-actions-template で cp.build.github-actions-template-registrar / cp.build.github-actions-scaffold のGUI Map YAMLを作成し、「設計済み (designed)」blockへ移した (tests/test_designed_maps.py の designed 件数 35)。

```yaml
designed_pending_github_actions_template: []
```

### 設計済み・GUI Map未作成 (designed_pending, Step 6 再制作検証)

GUI Verification Cycle step 7 (Step 6 再制作検証 main 3b1ff19、Issue #390 Owner判断 F-05 / F-06) で設計したCheckpointの待機block。`planned:`は roadmap.yaml section "Step 6 Production Verification Fixes (3b1ff19)" の未実装Bundle。GUI Map YAMLは対象Bundleの実装とFixture生成 (tooling.gui-fixtures-step6-production-fixes) の後に tooling.gui-maps-step6-production-fixes が作成し、そのときに本blockの項目を「設計済み (designed)」blockへ移す。

既存 cp.inspector.property-edit の writable=false 列 (Serial) の期待は、disabled から enabled + "read-only at runtime" の説明へ変更した。GUI Map YAMLの変更も tooling.gui-maps-step6-production-fixes が行う。

GUI検証対象外 (単体 / 統合 / 契約テスト / Deploy E2E の責務): Validation規則の網羅、Function Binding の書込target候補と Debug Viewer の制限、Application Migration Check (build.application-migration-check は GUI を持たない)、手書きApplication画面の表示・業務処理。

tooling.gui-maps-step6-production-fixes で全2件のGUI Map YAMLを作成し、「設計済み (designed)」blockへ移した (tests/test_designed_maps.py の designed 件数 37)。cp.inspector.property-edit のGUI Mapも上記の期待へ変更した。

```yaml
designed_pending_step6_production: []
```

### 設計済み・GUI Map未作成 (designed_pending, Step 6 再検証 04ea8ee)

GUI Verification Cycle step 7 (Step 6 再検証 main 04ea8ee、Issue #399) で設計したCheckpointの待機block。`planned:`は roadmap.yaml section "Step 6 Production Re-verification Fixes (04ea8ee)" の未実装Bundle。GUI Map YAMLは対象Bundleの実装とFixture生成 (tooling.gui-fixtures-step6-production-04ea8ee) の後に tooling.gui-maps-step6-production-04ea8ee が作成し、そのときに本blockの項目を「設計済み (designed)」blockへ移す (tests/test_designed_maps.py の designed 件数と本blockの空検証をその時点で拡張する)。`markers_to_add`は実装Bundleが付与するUI Marker (Editor UI.md §19)。

GUI検証対象外 (単体 / 契約テストの責務): 全value kindと複数outputの組合せ (Runtime Conformance Vectors)、生成TypeScript / C# Runtimeの結果、Library versionとLedger、名称を解決できないUUIDの網羅、空Declarationの再Scan条件の網羅。

tooling.gui-maps-step6-production-04ea8ee で全5件のGUI Map YAMLを作成し、「設計済み (designed)」blockへ移した (tests/test_designed_maps.py の designed 件数 42)。既存のGUI Mapは変更していない (対象Bundleは既存Mapの操作と期待を変えない)。

```yaml
designed_pending_step6_production_04ea8ee: []
```

### 設計済み・GUI Map未作成 (designed_pending, Step 6 再検証 4637c82)

GUI Verification Cycle step 7 (Step 6 再検証 main 4637c82、Issue #410) で設計したCheckpointの待機block。`planned:`は roadmap.yaml section "Step 6 Production Re-verification Fixes (4637c82)" の未実装Bundle。GUI Map YAMLは対象Bundleの実装後に tooling.gui-maps-step6-production-4637c82 が作成し、そのときに本blockの項目を「設計済み (designed)」blockへ移す (tests/test_designed_maps.py の designed 件数と本blockの空検証をその時点で拡張する)。Fixtureは既存の null-target-overwrite-project を使用し、追加しない。

GUI検証対象外 (単体 / 統合 / browserテストの責務): 行の表示名が重なる場合の位置の補足、解決できない対象、Enum・unique・kind変更のreject、文言にPhysical名とUUIDを含まないことの網羅。Execution Contextの選択肢の折り返し (Editor UI.md §11 Layout) は§9 Expectationが位置・寸法の種別を持たないため、browserテストで狭幅・広幅の配置を実測する。選択操作の回帰は既存の cp.inspector.binding-create-context / cp.inspector.function-binding-constructor が、期待を変更せずに確認する。

tooling.gui-maps-step6-production-4637c82 で1件のGUI Map YAMLを作成し、「設計済み (designed)」blockへ移した (tests/test_designed_maps.py の designed 件数 43)。既存のGUI Mapは変更していない (対象Bundleは既存Mapの操作と期待を変えない)。

```yaml
designed_pending_step6_production_4637c82: []
```

### 設計済み・GUI Map未作成 (designed_pending, Issue #413)

PR #412 監査の別論点 (Issue #413) で設計したCheckpointの待機block。`planned:`は roadmap.yaml section "Registry Editor Enum Value Rejection (Issue #413)" の未実装Bundle。GUI Map YAMLは対象Bundleの実装後に tooling.gui-maps-registry-editor-enum-value-rejection が作成し、そのときに本blockの項目を「設計済み (designed)」blockへ移す (tests/test_designed_maps.py の designed 件数と本blockの空検証をその時点で拡張する)。Fixtureは既存の seeded-project を使用し、追加しない。

GUI検証対象外 (単体 / 統合 / browserテストの責務): 行の表示名が重なる場合の位置の補足、解決できない対象、表示名を読み取れない場合、Raw Data以外が原因のreject、読み取り中の次の操作、Bottom Panelの文言、文言にPhysical名とUUIDを含まないことの網羅。

tooling.gui-maps-registry-editor-enum-value-rejection で1件のGUI Map YAMLを作成し、「設計済み (designed)」blockへ移した (tests/test_designed_maps.py の designed 件数 44)。既存のGUI Mapは変更していない (対象Bundleは既存Mapの操作と期待を変えない)。

```yaml
designed_pending_issue_413: []
```

### Verification Fixture

GD-GAP-10の具体化。検証用Working Directory fixtureは既存Serviceで生成する。

```text
Fixture Generator (tooling.gui-fixtures)
  = tools/primitive-app-editor/gui-fixtures/generate.ts <fixture> <new-empty-dir> [--profile <user-data-dir>] [--profile-kind clean|invalid-template]
  = GUI Debug Tool本体とは別CLI (GUI Debug ToolはWorking Directory / project.sqliteを直接変更しない、§14)
  = 生成は既存Serviceのみ:
      openProjectDirectory / RegistryService / RawDataService / Function Binding / function_dependency /
      Function Primitive Catalog / renderer_registry / renderer_binding / DeployTemplateService + DeployTemplateFileStore
  = project.sqliteへの直接SQL書込みをしない
  = UUID / timestampは固定値 (同じ入力から同じFixture)
  = Build対象となるFunction Bindingは execution.contexts を明示する (App Editer.md §19 Execution Context。未指定BindingはBuild Validationでrejectされる)
  = 出力先は毎回新しい空ディレクトリ (既存ディレクトリへの上書きを拒否)
  = <dir>/fixture.manifest.json に固定UUIDを出力 (GUI Map inputsの転記元)
  = Windows / macOS / Linuxの各OSで同じ引数で実行できる (repository TypeScriptの起動はOSのshell shimに依存しない)

Fixture Plan (Regression Run 1回分のFixture一式)
  = GUI Debug Tool CLI: python -m gui_debugger --fixture-plan <file>
      GUI Map (maps/) を読み、Checkpointごとの専用Fixture (下記Per-Checkpoint Workspace配置規約) の一覧をJSONで書く
      (Window / CDP接続を開始しない。Run / Checkpoint選択の操作UIではない)
  = Fixture Generator: generate.ts --plan <file> <new-empty-root>
      Planの全Fixture / profileを新しい空のroot配下に生成し、各manifestへcheckpoint idを記録する
  = GUI Debug ToolはFixtureを生成・複製しない (§14)。Planは生成対象の一覧のみ
```

```yaml
fixtures:
  empty-project: "空ディレクトリをopenProjectDirectoryで初期化 (Editor DDLのみ)"
  project-open: "empty-projectと同等"
  registry-duplicate-name: "表示ラベル 'Enemy' のTable x2 (Registry名 enemy / enemy_2、列構成が異なる)、各Tableに行1件。RegistryServiceはRegistry名を小文字snake caseに限定し、同一物理Tableに解決される名前の重複を拒否するため、同名はlabelで表す"
  seeded-project:
    tables: "player (text / int / double / bool / date / timestamp / json / enum / uuid->team、1列writable=false)、team (text name列 + uuid id列。player -> team relationのuuid join列)"
    enum: "job (warrior / mage)"
    relation: "player -> team"
    raw_data: "player 3行、team 2行"
    function: "Linear (Function Primitive Catalog)"
    binding: "B1 (state -> player.fatigue overwrite)、B2 (function_output of B1、dependency保存済み)。未保存Dependencyを含まない (Load / Build / Preview可能な正常系)"
    binding_rows: "Bindingが参照するRaw Data行 (Runtime Address): B1のstate入力 / target・Gaugeのvalue = player 'Row 1'、B2のtarget = player 'Row 2'。player 'Row 3' はどのBindingからも参照されない。これらの行をBuild Target Filterで除外したBuild ConfigurationはRuntime Address Validate (App Editer.md §31) で不成立となる"
    renderer: "Gauge (Primitive Renderer Catalog) + renderer_binding (value <- player.fatigue)"
    files: "assets/image/goblin.png (App Editer.md §3 Working Directoryのimage分類。Asset Scan対象)、functions/linear.ts (executor LinearのProgram。Build Function Executor Validate (App Editer.md §31) を満たす)、functions/player.ts、scripts/setup.ts、config/app.json"
  seeded-project-pending-dependency: "seeded-project + B3 (function_output of B1、function_dependency未保存)。Function Graph.md §8によりGraphは実行可能にならずLoad / Buildを拒否する状態。cp.function-graph.edge-editのみが使用し、Load / Build / Previewの正常系Checkpointでは使用しない"
  seeded-project-b: "seeded-projectと異なる名前・行数のTable 1件"
  declared-function-project: "empty-project + table 'item' (text name、行1件) + files functions/linear.function.json (executor Linear の Function Definition Declaration、App Editer.md §30) と functions/notes.ts (Declarationでない Program)。function_registry は空 (Fixtureは登録しない。登録はFunction Scan)"
  dependency-declaration-project: "empty-project + table 'item' (text name、行1件) + files config/application.dependencies.json (nuget 1件 / npm dependencies 1件。package名は実在を前提にしないFixture用の名前で、生成依存と同じ名前を含まない、exact version。App Editer.md §31 Application Dependency Declaration)。依存の存在確認・restoreは行わない"
  registry-import-project: "empty-project + files config/registry-import.json (format primitive-app-editor.registry version 1: enum 'priority' (low / high)、table 'task' (items、title text / priority enum priority / owner uuid)、table 'owner' (items、name text)、relation 'task_owner' (task.owner = owner の Row Identity)。参照される entry / column は固定 uuid) と config/registry-import-invalid.json (有効な enum 1件 + table_registry[0].columns[1].name が 'Bad Name')。Registry は空 (Fixture は Import しない)"
  runtime-readonly-column-project: "empty-project + enum 'ticket_status' (open / closed) + table 'ticket' (items、label 'Ticket': title text not_null / status enum ticket_status not_null writable=false / opened_on date not_null writable=false、label 'Title' / 'Status' / 'Opened On')、行なし"
  null-target-overwrite-project: "empty-project + table 'employee' (items、label 'Employee': name text not_null / kana text / score double / active bool、label 'Name' / 'Kana' / 'Score' / 'Active')、行1件 (name のみ、他は null)。function 'Set Kana' (Set、text) / 'Set Score' (Set、double) / 'Set Active' (Set、bool) と、同じ行の kana <- 'Seed Employee' / score <- 2.5 / active <- true を constant で overwrite する tick の Function Binding 3件"
  null-target-overlay-project: "null-target-overwrite-project と同じ table / 行 + function 'Set Score' と score <- 2.5 を constant で overlay する tick の Function Binding 1件 (frame reject になる負例。Preview のみで使用する)"
  required-bool-project: "empty-project + table 'task' (items、label 'Task': title text not_null / done bool not_null、label 'Title' / 'Done')、行なし"
  uuid-relation-project: "table 'account' (text name / text code、行2件)、'member' (uuid user、行1件)、'verification' (uuid target、行1件、Relationなし)、enum 'role' (admin / normal)。Relation 'account_ref' (main member.user = account の Row Identity、label 'Account Ref')。manifest に account 各行の Row Identity を出力"
profiles:
  clean: "空のuser-data-dir (Editor共通Template Registryが空)"
  invalid-template: "Schema違反のuser Template 1件"
  invalid-github-actions-template: "clean + Editor共通GitHub Actions Template Registryの保存先にSchema違反のuser Template 1件 (GitHub Actions Template.md §4 Invalid)"
  timezone-tokyo: "clean + Workbench設定の表示タイムゾーン Asia/Tokyo (Editor UI.md §6 Date / Timestamp Input)"
```

負例Fixtureの例外: profile `invalid-template`に限り、DeployTemplateFileStoreの保存先へSchema違反のTemplate文書を直接書く。DeployTemplateServiceは仕様どおり不正Templateを保存しないため、Invalid表示 (Deploy Configuration.md §4 Template Registrar) の検証にはServiceを経由しない書込みが必要となる。対象はEditor共通Template Registryの保存先のみとし、project.sqlite / Working Directoryには適用しない。

profile `invalid-github-actions-template`も同じ理由で、GitHub Actions Template Serviceを経由せずEditor共通GitHub Actions Template Registryの保存先 (GitHub Actions Template.md §4) にのみSchema違反の文書を直接書く (Invalid表示の検証、GitHub Actions Template.md §4)。project.sqlite / Working Directoryには適用しない。

### Per-Checkpoint Workspace

Checkpointごとに`preconditions.workspace`のFixtureが異なる。1回のRegression Runで複数Fixtureを扱うため、GUI Debug ToolはCheckpoint開始前にそのFixtureのWorking Directoryを開く (tooling.gui-debugger-workspace-switch)。

```text
Regression Run (--fixtures 指定時)
  -> Checkpointごとに、そのCheckpoint専用のFixture (事前生成済みディレクトリ) を開く
     (Command Palette 'File: Open Folder...' -> path -> Enter)
  -> Window reload後にCDP接続を再確立し、Workbenchがそのディレクトリを開いていることを確認する
  -> Project: Ready を確認してから step を実行する
```

Checkpoint間の検証独立性:

```text
Checkpoint専用Fixture
  = Fixture (Working Directory) はCheckpointごとに別ディレクトリとし、複数Checkpointで共有しない
  = 先行Checkpointの書込 (未保存行 / Build Output等) を後続Checkpointが観測しない
  = Checkpointごとに別Folderを開くため、毎回Workbench windowがreloadされ、
    先行Checkpointのwindow session状態 (Selection / Deploy Selection / Build・Runtime status等) を持ち越さない
  != 同一Fixtureディレクトリの再利用 (同一Run内の別Checkpoint / 過去Runのいずれも)

user-data-dir (profile)
  = Workbench起動単位で共有し、Checkpoint単位では分離しない (--user-data-dirは起動時のみ指定できる)
  = writes: profile のCheckpointの書込は同一Run内の後続Checkpointから観測され得る。
    後続CheckpointのexpectはEditor共通Template Registryのuser Template件数に依存しない
```

Checkpoint間の未保存Editorの分離 (GUI再検証 main b3aee53 F-4、Issue #283 Owner承認):

先行Checkpointが未保存 (dirty) のEditorを残すと、後続CheckpointのOpen Folderが未保存変更の確認で完了せず、以降の全Checkpointがprecondition_failedになる。
1件の失敗がRegression Run全体を無効化しないよう、GUI Debug Toolは次の条件と順序で先行Checkpointの未保存Editorを処理する。

```text
適用範囲 (検証Toolが所有するWorkbench / Fixtureに限る)
  = --fixtures 指定時の Per-Checkpoint Workspace 切替でのみ行う (--fixtures 未指定の単一Fixture運用では行わない)
  = 接続中Workbenchの Folder が、同じ Tool session で GUI Debug Tool が先行Checkpointのために開いた Fixture Working Directory
    (--fixtures <root> 配下、fixture.manifest.json の generator tooling.gui-fixtures、checkpoint = 先行Checkpoint id) であること
  = 未保存Editorの resource が全て、その Fixture Working Directory 配下の file であること
    (untitled Editor、Fixture外の file、他Folderの file を含む場合は適用範囲外)
  = 一般ユーザーの Workbench / Folder / 未保存データを処理しない。適用範囲外では何も破棄しない

順序
  1. 先行Checkpointの結果 (passed / failed / precondition_failed 等) を確定し、その Run Artifact (失敗stepの Screenshot、
     run.jsonl、diagnostics) を記録し終える。分離処理で先行Checkpointの結果・evidence を変更しない
  2. 未保存Editorを検出したら、処理前の証跡を記録する:
     run.jsonl に workspace_isolation (checkpoint = 先行Checkpoint id、dirty_editors = resource の Working Directory 相対path 一覧)、
     Screenshot screenshots/<先行Checkpoint id>/isolation-dirty.png
  3. 適用範囲内なら、Code OSS 既存の操作で保存せずに閉じる
     (Command Palette 'View: Revert and Close Editor' (workbench.action.revertAndCloseActiveEditor) を、対象Editorを
      activeにして1件ずつ §9 command action と同じ候補選択・Palette確認で実行する。File: Save 系を実行しない)
     = 対象Editorの tab は Code OSS Editor tab (dirty 表示) を resource で一意に解決して active にする。
       一意に解決できない場合は位置 / 順序で選ばず、分離の失敗とする (§8 Prohibited)
  4. 未保存Editorが残っていないことを観測してから、後続Checkpointの Open Folder を行う
  = 未保存Editorがない場合は 2〜4 を行わない (従来どおり)
  = 固定待機時間・retryで同期しない

分離の失敗 (明示的な結果)
  = 適用範囲外 / 3 の操作の失敗 / 4 で未保存Editorが残る
    -> 後続Checkpointは precondition_failed (理由: workspace isolation failed: <原因、dirty_editors>)。stepを実行しない
    -> run.jsonl の workspace_isolation に result failed と原因を記録し、Tool Detail に表示する
    -> 未保存Editorを破棄しない。passed / 未実行と区別し、成功として記録しない (README.md GUI Verification Cycle rules)
  = Regression Run は次のCheckpointへ進む (各Checkpointで同じ判定を行う)

変更しない
  = Per-Checkpoint Workspace の実行条件 1〜3、Fixture の非再利用、user-data-dir の扱い、Checkpoint結果の判定、
    diagnostics の Write Rule (precondition_failed は diagnostics を書かない)、Code OSS 本体と設定
    (files.hotExit 等の Workbench 起動前提を追加しない)
```

テスト (Bundle完了条件。stand-in 契約test):

```text
  - 先行Checkpointが意図的に失敗し、その Fixture 内の file に未保存Editorを残しても、後続Checkpointの Open Folder が成立して
    stepが実行される (Regression Run の後続Checkpointが precondition_failed にならない)
  - 先行Checkpointの失敗stepの Screenshot / run.jsonl / diagnostics は分離処理の前に記録され、内容が変わらない
  - 未保存Editorの処理前に workspace_isolation と isolation-dirty.png が記録される
  - passed の先行Checkpointが未保存Editorを残した場合も同じ処理で後続Checkpointが実行される
  - untitled / Fixture外 file の未保存Editorは破棄されず、後続Checkpointは precondition_failed (workspace isolation failed)
  - --fixtures 未指定では未保存Editorを処理しない
  - File: Save 系の command を実行しない (未保存内容が Fixture へ書かれない)
```

Fixture配置規約 (`--fixtures <root>`、Fixture Plan (§17 Verification Fixture) で実行前に生成する):

```text
<root>/<checkpoint id>/<fixture>             Checkpoint専用のWorking Directory (profileなし)
<root>/<checkpoint id>/<fixture>+<profile>   Checkpoint専用のWorking Directory (preconditions.profile 指定時)
<root>/<checkpoint id>/<other fixture>       {{ fixtures.<other fixture> }} (§9) で参照するCheckpoint途中の切替先
<root>/<fixture>+<profile>.user-data         そのprofileのuser-data-dir (Workbench --user-data-dir)

fixture.manifest.json の照合
  = generator: tooling.gui-fixtures
  = fixture: <preconditions.workspaceのfixture名>
  = checkpoint: <実行するCheckpoint id>
  = profile.name: <preconditions.profile> (profile指定時)
```

`--fixtures`未指定時は、`writes`のないCheckpointに限り単一Fixture運用 (操作者が実行前にFixtureを開く) とし、`preconditions.workspace`を照合しない。`writes`または`preconditions.profile`を持つCheckpointは`--fixtures`未指定ではprecondition_failedとする。

Authoring Data / Build Outputを書き込むCheckpoint (書込Checkpoint) の実行契約:

```text
書込Checkpoint
  = GUI操作でproject.sqlite / Working Directory (Build Output含む) へ書き込むstepを持つCheckpoint

実行条件 (全て成立した場合のみstepを実行する)
  1. Fixtureの実体: 対象Working DirectoryがFixture Generatorで生成されたもので、
     fixture.manifest.jsonのFixture名がpreconditions.workspaceのFixture名、
     checkpointが実行するCheckpoint idと一致する
  2. 対象Workspace: 接続中Workbenchが開いているWorking Directoryが、そのFixtureディレクトリと一致する
  3. Project Ready: Status BarのProject状態がReady

いずれか不成立
  -> precondition_failed (stepを実行しない。diagnosticsを記録しない)
  != passed
```

`writes: "profile"` のCheckpoint (Editor共通Template Registryへ書き込む) は、Fixture Generatorが生成したprofile (user-data-dir) で起動したWorkbenchに限り実行する。接続中Workbenchのuser-data-dirが `<root>/<fixture>+<profile>.user-data` と一致しない場合はprecondition_failedとする。`designed`の各Checkpointの`writes`は書込先 (working-directory / profile) を示し、GUI Mapでは`checkpoint.writes` (§9 Schema) として宣言する。未記載のCheckpointは書き込まない。

precondition確認は window / locale / markers に加え、`preconditions.workspace` (fixture:形式) / `preconditions.profile` を上記1〜3 (+ profile) で照合する (tooling.gui-debugger-workspace-switchで実装)。不成立の理由はTool DetailとRun Artifact (`run.jsonl` の `workspace_precondition`) に記録する。CDP再接続中の接続喪失はconnection_error (§11) とする。接続中WorkbenchのFolder / user-data-dirは、Workbench window configurationを読み取り専用で参照する。

書込CheckpointのGUI Map YAMLは、condition.requireのBundleとFixture生成が揃った時点で作成できる (本節冒頭の`designed`作成条件)。Fixtureの異なるCheckpointを同じRegression Runに混在させるのは`--fixtures`指定時に限る。Folderを開く操作はWorkbench GUI操作 (Code OSS Open Folder) とし、GUI Debug ToolがWorking Directory / project.sqlite / user-data-dirを生成・変更することはない (§14)。

Workbench起動前提 (Per-Checkpoint Workspaceの実行環境。GUI Debug Toolの責務ではなく操作者が起動時に設定する):

```text
files.simpleDialog.enable: true (user-data-dir の User/settings.json)
  = Open FolderをWorkbench内のsimple dialogで行う (OSネイティブdialogはCDPで操作できない)
  != 設定されていない場合: Folder切替が成立せず precondition_failed

window.dialogStyle: "custom" (user-data-dir の User/settings.json)
  = Workbench dialog (IDialogService confirm / message: Table削除確認、Deploy Template削除確認等) をWorkbench DOM内に表示する
  != 設定されていない場合: OSネイティブdialogとなりCDPで観測・操作できず、dialog Markerがmarker_not_foundになる

--disable-workspace-trust (scripts/code.sh 起動引数)
  = Folder切替時のWorkspace Trust promptを出さない (Fixtureは事前生成済みの使い捨てディレクトリに限る)

--skip-welcome (scripts/code.sh 起動引数)
  = 初回起動のWelcome / onboarding modalを出さない
  != 設定されていない場合: modalがkeyboard focusを持ち、Open Folder等のkey操作がmodal内のbuttonを押す
     (外部サービスのsign-inフローを開始し得る)。検証用Workbenchで外部accountへsign-inしない

--user-data-dir <root>/<fixture>+<profile>.user-data (scripts/code.sh 起動引数)
  = Fixture Generatorが生成した専用profileで起動する。通常使用のprofileで起動しない
  = 上記User/settings.jsonはこのuser-data-dirに置く

起動例
  scripts/code.sh --remote-debugging-port=9222 --locale=en --disable-workspace-trust --skip-welcome --user-data-dir <root>/<fixture>+<profile>.user-data <初回に開くFixtureディレクトリ>
```

GUI Verification Cycle step 4 (Run #3) で、上記の起動引数・settingsにより実行した20 CheckpointのPer-Checkpoint Workspace切替とWorkbench dialogの観測が成立したことを確認した (Run #1はwelcome modal、Run #2はnative dialogにより不成立)。

これらはCode OSS既存の設定 / 起動引数であり、Code OSS本体を改変しない。Open Folderのキー操作と再接続はstand-in契約testでのみ検証済みで、実機Workbenchでの挙動はGUI Map Checkpointで観測する (§16 / README.md GUI Verification Cycle)。

### Designed Checkpoint Operation Conformance

`designed` CheckpointのGUI Mapは、実装済みWorkbench / Code OSS既存の操作で対象Controlへ到達する手順を持つ。操作手順・識別手順の補正はexpectを変更しない。

```text
共通規則
  = 既存stepのid / assert / target / item / 比較値は変更しない (diagnostics fingerprintの継続性)
  = 不足する操作は新しいstepとして挿入する (新しいstep idは既存idと重複させない)
  = 表示条件 (hover等) を満たす前に評価されていたexpectは、内容を変えずに表示条件を満たすstepへ移す
  = 識別は§8 Locator規約に従う (role locatorはlocale固定時のみ。非表示要素は解決しない)
```

Registry Group Context Action New (Editor UI.md §8 / §9):

```text
実装
  = Registry Group行のIcon Button (data-pae-marker: sidebar.registry.new、Accessible Label "New <Group>")
  = Group行 (li) のhover / focus-within の間だけ表示する

GUI Map操作
  = New <Group> を観測・操作する前に、そのGroup行 (sidebar.group、item.text: Group表示label) をhoverするstepを置く
  = New <Group> の role locator (button:New <Group>) はhover後のstepで解決する

cp.registry.definition-edit
  = s01 (View: Show Registry) の後に Table Group行のhover stepを挿入する
  = s01 の { assert: visible, target: new.table } はhover stepへ移す (registry.new の件数照合はs01に残す)
  = s02 (New Table click) は変更しない

cp.completion.authoring-flow
  = s01 (View: Show Registry) と s02 (registry.new-table click) の間に Table Group行のhover stepを挿入する
  = s02 は変更しない
```

Code Editor preview tab (Code OSS既存のEditor tab):

```text
Code OSS (既存動作。改変しない)
  = 単一clickで開いたEditorはpreview tabで、tabのAccessible Name (aria-label) は "<name>, preview"
  = pin (preview tabのdouble click / View: Keep Editor) は tab表示のitalicを解除するが、aria-labelは再計算しない
    (multiEditorTabsControl.pinEditor -> redrawTabLabel は前回computeTabLabels時のlabelを再描画する。
     aria-labelはcomputeTabLabels (tabの追加 / 削除 / 移動等) でのみ "<name>" に更新される)
  = したがってpin直後のtabのAccessible Nameは "<name>, preview" のままで、"<name>" との一致はpin操作では成立しない

cp.editor.surfaces-content (GUI Re-verification on 62af5885488 で上記を観測。tab double click後もaria-label "player.ts, preview")
  = Code Editor tabの識別は、App Explorerの単一clickで開いた状態のAccessible Name (role tab:player.ts, preview、within editor)
    とする (marker tab.code-editor の値)。pin操作を行わない
  = s09 の action は wait とし、target を持たない (pin操作の削除)。marker tab.code-editor-preview は使用しないため削除する
  = s09 の expect (tab.code-editor / tab.debug-viewer / tab.function-graph の件数 eq 1) のassert / target alias / 比較値は変更しない
  = Code Editor tabがDebug Viewer tabと別に存在すること (設計済みstep) はpreview tabの件数で検証する
```

Build Target FilterとFixture Bindingの参照条件 (App Editer.md §31 Runtime Address Validate):

```text
seeded-project (§17 Verification Fixture binding_rows)
  = B2 (Function Binding) のtargetは player 'Row 2'
  = 'Row 2' を除外したBuild Target FilterはRuntime Address Validateで不成立 (製品の仕様どおり。Build Validation diagnostic:
    "function binding '<B2 uuid>' target: row '<Row 2 uuid>' of table '<player uuid>' is excluded by the Build Target Filter")

cp.build.export-checklists
  = s05 (player 'Row 2' の除外表示) は変更しない (設計済みstep「行 'Row 2' を除外」)
  = s06 と s07 の間に、player 'Row 2' を再度含めるstep s06b (rows.toggle click、item.identity: player_row_2、
    expect rows.state data-pae-state equals Included) を挿入する
  = s07 (built-in Templateでvalidation valid) 以降のstepは変更しない。s07評価時のBuild Target Filterは
    Bindingが参照する行を除外しない
```

Open Folder simple dialogへのpath入力 (cp.workbench.project-switch。Code OSS simpleFileDialog、改変しない):

```text
Code OSS (既存動作)
  = 入力値の変更ごとに、入力pathのstat後にFolder一覧の更新 (updateItems) を非同期に開始する。
    新しい更新の開始は実行中の更新をcancelする
  = Enter時、dialogの現在Folderが入力path (末尾区切り付きFolder) と異なり、一覧更新が実行中でなく選択itemもない場合、
    Enterは「入力Folderへの一覧移動」として消費され、Folderを開かない (dialogは開いたまま。window reloadなし)

不一致の発生条件 (GUI Re-verification on 62af5885488、CDP logpointによるdialog trace)
  = type (1文字ずつのkey event) は入力途中の各pathについて一覧更新を開始する
  = 入力途中のpath (例: .../seeded-project) の更新が遅れて親Folderへの更新を開始し、入力path (.../seeded-project-b/)
    への更新をcancelする。入力欄は .../seeded-project-b/ のまま、dialogの現在Folderは親Folderに留まる
  = この状態のEnter (s11) はFolderを開かず、s11 (reloads: true) は operation_error になる

GUI Map操作
  = s10 の action を insert に変える (入力値全体を1回の入力イベントで渡し、入力途中のpathの一覧更新を発生させない)。
    s10 の target / value / expect は変更しない
  = s10 と s11 の間に wait step s10b を挿入する。expect: dialogの一覧に入力Folder (seeded-project-b) 自身の子Folder
    'assets' が表示される (role option:assets、within quick-input.widget、count eq 1)
    = dialogの現在Folderが入力pathになり、一覧更新が完了したことの観測。固定待機時間で同期しない
    = s07〜s09のdialogの現在Folderは <fixtures>/cp.workbench.project-switch/ (一覧: .. / seeded-project / seeded-project-b) で、
      'assets' を含まない (観測値)。insertは入力途中のpathを経由しないため、'assets' はseeded-project-bの一覧でのみ現れる
  = marker追加: quick-input.widget (css .quick-input-widget、justification: Code OSS Quick Inputのcontainerは
    id / role / Accessible Nameを持たない)、open-folder.entry-assets (role option:assets、within quick-input.widget)
  = s11 (Enter、reloads: true) 以降のstepは変更しない
  = Map冒頭コメントの「Tool の Per-Checkpoint Workspace 切替と同じkey操作」の記述を実際の操作に合わせる
```

GUI Re-verification (f2a17b46d2b) の期待値の仕様整合 (GUI Verification Cycle step 5、Owner判断):

本項は操作手順の補正 (上記共通規則) ではなく、Core仕様と一致しない期待値の是正である。比較の厳密さ (完全一致 / 件数eq) は維持し、
期待値・観測場所だけを仕様 / 実装済み設計 / HTML仕様の値に合わせる。stepを削除せず、assertを弱い種別 (ge / text_contains等) に置き換えない。
target aliasを変更したstepはdiagnostics fingerprintが変わる (旧recordの解消確認は同じstep idの再検証結果で行う)。

```text
command の候補選択 (§9 Action、tooling.gui-debugger-command-exact)
  = 全GUI Mapの command value は Command Palette の候補labelと完全一致することを確認する
    (View: Show Registry / Data / Assets / Functions / Renderer / App Debug / Build / App Explorer、File: Open Folder...、View: Close Editor)
  = cp.registry.table-namespace s11 / s12、cp.build.export-checklists s13 の View: Close Editor は、完全一致選択により
    Close Editor (workbench.action.closeActiveEditor) を実行する。step / expect は変更しない
  = cp.registry.table-namespace s11 に、閉じた後もRegistry Editor Tabが残ることの観測は追加しない (s12 が観測する)

cp.registry.relation-identity s21 (App Editer.md §39 Side Bar)
  = Side Bar Data は Physical Table / Raw Data のみで Relation を表示しない。Relation は Registry view の Relation Group に表示する
  = s21 は View: Show Registry とし、両Relationを Registry view の node (既存marker node.registry、item.identity: Relation UUID)
    の text_contains (各label) で照合する。Registry view でRelation UUIDをItem IdentityとするnodeはRelation Groupの子のみ
    (Table / Column GroupのnodeはTable / Column UUID) のため、identityでRelation Groupのnodeに限定される。新markerは追加しない
  = Data view に Relation を表示しないことは期待しない (本Checkpointの設計対象外)

cp.workbench.views s01 (App Editer.md §39 Side Bar、workbench.app-explorer-programs)
  = App Explorer は Working Directory node の下に functions / scripts Group を空でも表示する
  = s01 の group.explorer 件数を eq 3 とし、item.text: <Working Directory名> / functions / scripts を各 eq 1 で照合する
    (cp.workbench.app-explorer-programs s02 と同じ構造の期待)

cp.data.value-display s03 / s06 / s07 (HTML datetime-local の値正規化)
  = Inspector timestamp Control の input_value を正規化形式で照合する: 2026-11-01T09:00 / 2026-12-01T10:00
  = 表示 (Grid cell 'YYYY-MM-DD HH:mm:ss (Asia/Tokyo UTC+09:00)'、zone表示) の期待は変更しない
  = Map冒頭コメントの「Inspector timestamp input 'YYYY-MM-DDTHH:mm:ss'」を正規化形式の記述に改める

cp.inspector.save-pointer (Editor UI.md §6 Edit Value Commit、editor.inspector-input-commit)
  = step / expect は変更しない。Map冒頭コメントの「修正Bundleを前提としない」観察メモを、Edit Value Commit の契約記述に改める
```

GUI Re-verification (f3d624b9613) の操作手順の補正 (GUI Verification Cycle step 5、Owner委任による GUI Map 修正方針):

本項は期待値の是正ではなく、Chromium の segmented date / time input に対する key 操作手順の補正である。期待値・比較精度は変更しない。

```text
cp.data.value-display s05 (Joined At datetime-local、step 1、locale en: mm / dd / yyyy, hh : mm : ss AM|PM)
  = month / day / hour / minute / second segment は桁数が満ちると次の segment へ進むが、year segment は4桁入力後も進まず
    最大6桁を受け付ける (素の <input type="datetime-local"> で再現。製品の listener に依存しない)
  = year 入力 (2 0 2 6) の後に press ArrowRight を1 step 追加し、hour segment へ明示的に移動してから 1 0 0 0 0 0 A を入力する
  = s06 / s07 の期待値 (input_value 2026-12-01T10:00、Grid 2026-12-01 10:00:00 (Asia/Tokyo UTC+09:00)) と比較精度は変更しない
  = Map冒頭コメントの「each completed segment advances to the next」を、year segment の例外と明示的な移動の記述に改める
  = s09 (Birthday date) は year が最後の segment のため移動 step を追加しない (1999 入力後に Tab)
```

GUI再検証 (main b3aee53) の期待値・操作同期の整合 (GUI Verification Cycle step 5、Issue #283 Owner承認):

F-2 は Core仕様 (App Editer.md §31 Build Configuration Persistence) と一致しない期待値の是正、F-3 は操作同期の補正である。
既存の検証を弱めない (stepを削除しない、assertを弱い種別へ置き換えない、既存の比較値の厳密さを維持する)。固定待機時間・retryで同期しない。

```text
cp.build.export-checklists s14 (F-2、App Editer.md §31 Build Configuration Persistence)
  = s10-s11 で利用者が空にした Output Path は Service の Build Configuration に保持され、Surface 再Openで空のまま表示される
  = s14 の expect:
      surface visible、host input_value = {{ inputs.changed_host }}、template input_value = {{ inputs.builtin_template_id }} (変更しない)
      output-path input_value text_equals ''                                   (追加: 空 Output Path の保持)
      validation data-pae-state equals 'invalid'                              (比較値の是正: 'valid' -> 'invalid'。assert種別は同じ)
      action disabled                                                         (追加: s11 と同じ invalid の帰結)
  = report.summary を Host / Template / 空 Output Path の保持に合わせる。s01〜s13 は変更しない
  = target alias は変更しない (fingerprint cp.build.export-checklists|s14|expectation_failed|validation は継続)

cp.build.export-selection-persistence s07 / s08 (F-3、§9 command の Command Palette 確認)
  = Explorer New File の Enter (s07) 後、Code OSS は作成した file を pinned の Editor で非同期に開き focus を移す
    (fileActions.ts: editorService.openEditor({ resource, options: { pinned: true } }))
  = s07 と s08 の間に wait step s07b を挿入し、新規Editorの Open と focus 移動の完了を観測してから s08 の command を実行する
      expect: Code OSS Editor tab 'extra.ts' (role tab:extra.ts、within editor) visible、attribute aria-selected equals 'true'
              新規Editorの Monaco editor (css .monaco-editor[data-uri$="/scripts/extra.ts"]、justification: Code OSS の
              Code Editor 要素は file を識別する id / role / Accessible Name を持たない) が focused
  = s07 / s08 以降の step id・assert・比較値は変更しない
  = 新規Editor は未保存の変更を持たない (s06 の insert は Explorer の inline input への入力で、Editor 本文へ入力しない)

cp.build.deploy-template-registrar (F-1、Deploy Configuration.md §4 Inspector Selection Sync)
  = steps / expects は変更しない (s18 の 'Yes (Build / Export Configuration)' は仕様どおりの期待)
  = §17 designed の bundles と GUI Map の bundles / condition.require に build.deploy-inspector-configuration-sync を加える
    (§17 designed と GUI Map の一致は tests/test_designed_maps.py が検査するため、同じ Bundle で同時に変更する)
```

### completion.end-to-endとの責務境界

```text
completion.end-to-end (開発Bundle)
  = Authoring -> Runtime -> Renderer -> Build -> Application Outputの自動E2E
  = Deploy Configuration.md §7.2 E2E (生成Applicationの独立環境起動 / API / DB / UI結果)
  = 実行経路: Service / API / CLI / Test Harness (GUI Debug Toolを使用しない)
  = 完了条件: 自動テスト + CI + evidence

GUI検証 (gui_verification)
  = Editor Workbench GUI上の操作 / 表示の検証
  = cp.completion.authoring-flow 等のCheckpoint
  = 結果: diagnostics.gui_debug
```

```text
completion.end-to-end
  -X-> implemented条件: GUI Debug ToolのCheckpoint結果
  -X-> depends_on: tooling.gui-debugger
```

### 解決済み: §16 Open Issues の更新とevidence内Issue参照の扱い (設計変更, Issue #110 / Owner委任の自律判断)

```text
§16 Open Issues
  = §6 Unverified全項目 → 実機でのみ観測できる項目に限定 (残りはstand-in契約testで検証済み)
  = 検証用Working Directory fixture → 定義場所はGD-GAP-10で決定済み、具体fixtureのみ未決

evidence内の「Issue #108」参照
  = evidenceは進捗記録であり設計変更PRでは変更しない (status / evidence / remaining不変の契約)
  = #108はクローズ後も履歴参照として許容する。解決内容は本書「解決済み: §15 verificationとGUI実機検証の分離」を正とする
  != roadmap.yaml tooling.gui-debugger evidenceの書換え
```

### 解決済み: Per-Checkpoint Workspace実装後の設計反映 (設計変更, Issue #180 / 自律判断)

```text
PR #179 (tooling.gui-debugger-workspace-switch) の実装とSSOTの差分を本書へ反映
  §9 Schema / Validation = checkpoint.writes / preconditions.profile / workspace fixture:形式 と検証規則
  §5 CLI / §17          = --fixtures / --workspace-timeout-ms とFixture配置規約
  §17 Per-Checkpoint Workspace = 現行記述 / planned表記を実装後の状態へ更新
  §17 Workbench起動前提 = files.simpleDialog.enable / --disable-workspace-trust (操作者の起動設定、Code OSS改変なし)

roadmap.yaml = 変更しない (status / evidence / remaining不変)
実装コード  = 変更しない
```

### 解決済み: GUI Verification Cycle step 4 不具合の設計反映 (設計変更, GUI Verification Cycle step 5 / Owner指示)

```text
step 4 (11012829f32, Run #1〜#3) の不具合を分析し、契約違反の所在を判定して修正Bundleを追加した

GUI Debug Tool (tooling.gui-debugger-step-reload)
  §10 Window Reload Step = Checkpoint途中のwindow reloadをstep.reloadsで宣言し、navigation待機 + CDP再確立後にexpectを評価
                           (Run #3: cp.workbench.project-switch s12がreload前の画面で成立し、s13でexecution context destroyedが発生)
  §10 Step Error         = 未分類のDriver Errorをoperation_errorとしてstepに確定し、Regression Runを中断しない
                           (Run #3: DriverErrorがRun外へ送出され、result.yaml未出力 / cp.workbench.status-bar未実行)
  §9 Schema / Validation = step.reloads

Checkpoint間の検証独立性 (tooling.gui-verification-isolation)
  §17 Per-Checkpoint Workspace = Checkpoint専用Fixture (<root>/<checkpoint id>/<fixture>)、manifest.checkpoint照合
                                 (Run #2: 書込Checkpointが同一Fixtureを共有し、未保存行 / Build status等が後続へ連鎖)
  §17 Verification Fixture     = Fixture Plan (--fixture-plan / generate.ts --plan)
  §9 Expectation               = {{ fixtures.<name> }} (Checkpoint途中の切替先Fixture path)
  §17 Workbench起動前提        = window.dialogStyle: custom / --skip-welcome / 専用--user-data-dir
                                 (Run #1: welcome modal、Run #2: native dialog。Run #3で成立を確認)

Fixture (tooling.gui-fixtures-conformance)
  §17 Verification Fixture seeded-project = functions/linear.ts (executor LinearのProgram)
                                 (「Load / Build / Preview可能な正常系」に反し、Build Function Executor Validateが
                                  "executor 'Linear' has no Program" で不成立)
  Fixture GeneratorのOS非依存起動 (Windowsでnode_modules/.bin/tscのspawnが失敗)

GUI Map (tooling.gui-maps-conformance。実装仕様: §17 Designed Checkpoint Operation Conformance)
  cp.registry.definition-edit / cp.completion.authoring-flow
    = Registry GroupのContext Action New (hover / focus-withinで表示するIcon Button) をhoverしてから操作する
      (role locatorは非表示要素を解決しない。Editor UI.md §8 / §9は表示方法を規定せず、実装は契約に適合)
  cp.editor.surfaces-content
    = Code Editorのpreview tabをCode OSS既存の操作 (tab double click) でpinしてからtab名を照合する
      (Command Paletteの View: Keep Editor は対象Editorを確定できず、tabのaccessible nameは "player.ts, preview" のまま)

Product (editor.data-grid-relation-display)
  App Editer.md §25 Relation Value Resolve = uuid (relation) 列の値はrelationのjoin_column値として解決し、関連行labelを表示する
                                 (cp.data.grid-selection s03: Data GridがUUIDを表示)

期待値 (expect) は変更しない。GUI Mapの変更は操作手順 / 識別手順 / Fixture pathの参照方法に限る
diagnostics.gui_debug.records = 13件をOwner承認のdesign_changeで planned 6 / wontfix 7 に更新 (削除なし)
  cp.workbench.status-bar s01 = 連鎖のみとは未確定 (Run #3未実施) のため planned (tooling.gui-verification-isolation)。
                                独立Fixtureでの再検証成功を確認してからresolvedにする
既存Bundleのstatus / evidence / remaining / depends_on = 変更しない
```

### 解決済み: GUI Re-verification (62af5885488) 不具合の設計反映 (設計変更, GUI Verification Cycle step 5 / Owner指示)

```text
GUI再検証 (62af5885488、Run #1 / #2) の3件のopen recordを分析し、契約違反の所在を判定して修正Bundleを追加した
原因はいずれもGUI Mapの操作 / 識別 / 参照条件と、製品またはCode OSS既存動作との不整合。PAE製品 / 実行環境の不具合ではない

GUI Debug Tool (tooling.gui-debugger-insert-action)
  §9 Action insert = valueを1回の入力イベントで挿入する操作 (type は1文字ずつのkey event)
  §9 Validation    = step.actionの種別とtarget / valueの要否
  (cp.workbench.project-switch s11: 1文字ずつのtypeがCode OSS simple file dialogの一覧更新を入力途中のpathごとに開始し、
   入力path (seeded-project-b/) への更新が親Folderへの更新でcancelされる。dialogの現在Folderが親Folderのまま
   Enterが「入力Folderへの一覧移動」として消費され、Folderを開かない。§9のActionには1回の入力イベントで値を渡す操作が
   なく、GUI MapだけではTool open_folderと同じ入力方式を記述できない)

GUI Map (tooling.gui-maps-reverification-conformance。実装仕様: §17 Designed Checkpoint Operation Conformance)
  cp.workbench.project-switch
    = s10 を insert に変え、s10 と s11 の間に入力Folderの一覧表示を観測する wait step s10b を挿入する
      (Map冒頭の「Toolと同じkey操作」は事実と異なっていた: Tool open_folderは1回の入力イベント、Mapは1文字ずつのkey event)
  cp.editor.surfaces-content
    = Code Editor tabはpreview tabのAccessible Name (tab:player.ts, preview) で識別し、pin操作をしない
      (Code OSSのpinはtabのaria-labelを再計算しないため、double click / View: Keep Editorのいずれでも
       Accessible Nameは "player.ts, preview" のまま。前回設計 (tab double clickでAccessible Nameが "player.ts" になる) は誤り)
  cp.build.export-checklists
    = s05で除外した player 'Row 2' (Function Binding B2のtarget行) を、s07 (built-in Templateでvalid) の前に再度含める step s06b
      (Build Validationは Runtime Address Validate により "function binding '...601' target: row '...211' ... is excluded by
       the Build Target Filter" で不成立。App Editer.md §31の仕様どおりで、製品の不具合ではない)
  §17 Verification Fixture seeded-project binding_rows = Bindingが参照する行を明記 (Fixture生成内容は変更しない)

Evidence (.build/primitive-app-editor/gui-s11-investigation、Workbench 9223 / 専用profile)
  project-switch   = Regression順序のreplica (Session.recordなし) で4回中4回s11失敗、単独実行は成功 (競合)。
                     CDP logpoint (Code OSS改変なし) でdialogの判断経路を記録。insert + 一覧観測の同期で s01〜s16 passed
  surfaces-content = 新規Fixtureで s09 double click前後のtab aria-labelが "player.ts, preview" のまま (italicは解除)。
                     識別変更の実験Mapで s01〜s09 passed
  export-checklists = 新規Fixtureで s07 diagnostic がRuntime Address Validate。s06b挿入の実験Mapで s01〜s14 passed

対象外
  Tool open_folder (§17 Per-Checkpoint Workspace) の500ms固定待機: 既に1回の入力イベントで、再検証Runの全Checkpoint切替で
  成立しているため不具合として扱わない (潜在リスクのみ。観測された不成立なし)

期待値 (expect) のassert / target alias / 比較値は変更しない (surfaces-contentのtab.code-editor markerの値はCode OSSの
Accessible Nameに合わせる)。GUI Mapの変更は操作手順 / 識別手順 / 同期stepに限る
diagnostics.gui_debug.records
  = open 3件 -> planned (resolution.bundle_ids: tooling.gui-maps-reverification-conformance、project-switchは
    tooling.gui-debugger-insert-actionを併記)
  = 再検証で解消を確認した planned 4件 -> resolved
    (completion.authoring-flow s02 / data.grid-selection s03 / registry.definition-edit s01 / workbench.status-bar s01。
     再検証Run #1 / #2で当該stepがpassed)
  = planned のまま: export-checklists s07 (gd-20261203T023834Z) / surfaces-content s09 (gd-20261203T045852Z)
    (同一stepが別原因で再発し、新recordとして記録されたため解消未確認)
既存Bundleのstatus / evidence / remaining / depends_on = 変更しない
Code OSS本体 = 改変しない
```

### 解決済み: Step 6 実用Application制作検証の設計反映 (設計変更, GUI Verification Cycle step 7 / Issue #224 Owner判断)

```text
Step 6 報告 (docs/verification/step6-business-management-app) の F-01〜F-21 を Issue #224 の Owner確定方針と既存SSOTに照合し、
設計SSOT (App Editer.md / Editor UI.md) と本節の designed Checkpoint / Verification Fixture を更新した。
修正Bundleは roadmap.yaml section "Production Verification Fixes" に追加した (status not started)

designed_pending Checkpoint (§17 設計済み・GUI Map未作成。GUI Map YAMLは修正Bundle実装後に tooling.gui-maps-production-fixes で作成し designed へ移す)
  cp.function.declaration-registration  F-01
  cp.registry.table-namespace           F-04
  cp.registry.relation-identity         F-05 / F-08
  cp.data.uuid-column-input             F-06
  cp.registry.column-unique-array       F-07
  cp.data.value-display                 F-11 / F-16
  cp.workbench.tab-title-rename         F-12
  cp.inspector.registry-name-validation F-13
  cp.inspector.save-pointer             F-15 (追加検証。修正Bundleなし)
  cp.workbench.app-explorer-programs    F-14
Verification Fixture 追加
  declared-function-project / uuid-relation-project / profile timezone-tokyo (tooling.gui-fixtures-production-fixes)

GUI検証対象外 (契約テスト / Deploy E2E の責務)
  F-03 Build統合の出力内容、F-09 / F-10 / F-16 の生成API・Seed・Storage の値
既存Bundleのstatus / evidence / remaining / depends_on = 変更しない
diagnostics.gui_debug = 変更しない (Step 6 の発見事項は GUI Debug Tool の record ではない)
Code OSS本体 = 改変しない
```

### 解決済み: GUI Re-verification (f2a17b46d2b) 不具合の設計反映 (設計変更, GUI Verification Cycle step 5 / Owner判断)

```text
GUI再検証 Step 4 (docs/verification/gui-reverification-f2a17b4、PR #257) の失敗5件を Owner判断で次のとおり扱う。
修正Bundleは roadmap.yaml section "GUI Re-verification Fixes" に追加した (status not started)

F1 cp.inspector.save-pointer s07 (製品実装)
  = Properties SectionのControlがDOM changeでのみEdit Valueを確定し、focus中の入力後はSaveがdisabledのまま
  -> Editor UI.md §6 Edit Value Commit (入力ごとにEdit Valueを確定)。修正Bundle editor.inspector-input-commit
F2 cp.registry.table-namespace s12 (GUI Debug Tool / GUI Map)
  = command action が Command Palette の先頭候補を実行し、View: Close Editor で View: Close All Editor Groups を実行していた
    (§8 Prohibited「同名候補からの位置 / 順序による選択」に相当)
  -> §9 Action command の候補選択 (label完全一致の1件のみ実行)。修正Bundle tooling.gui-debugger-command-exact、
     GUI Mapのcommand value確認は tooling.gui-maps-step4-conformance
F3 cp.registry.relation-identity s21 (GUI Map)
  = Data viewにRelationを期待 (App Editer.md §39 Side Bar の Data は Physical Table / Raw Data のみ)
  -> Registry viewで照合 (§17 Designed Checkpoint Operation Conformance)。修正Bundle tooling.gui-maps-step4-conformance
F4 cp.workbench.views s01 (GUI Map)
  = App Explorer の Group 件数 1 を期待 (workbench.app-explorer-programs 後は functions / scripts を含む 3)
  -> 件数 eq 3 と各Group text。修正Bundle tooling.gui-maps-step4-conformance
F5 cp.data.value-display s03 (GUI Map)
  = datetime-local の input_value を秒付き文字列で期待 (HTML値正規化では秒0を省略)
  -> 正規化形式で照合 (s03 / s06 / s07)。修正Bundle tooling.gui-maps-step4-conformance

diagnostics.gui_debug: 上記5件の record を open -> planned (resolution.bundle_ids)。修正後の再検証で解消確認後に planned -> resolved
検証条件: 比較の厳密さ (完全一致 / 件数eq) は維持し、期待値を仕様の値に合わせる。stepの削除・assertの緩和をしない
既存Bundleのstatus / evidence / remaining / depends_on = 変更しない
Code OSS本体 = 改変しない (Command Paletteの候補順序はCode OSS既存動作)
```

### 解決済み: GUI Re-verification (f3d624b9613) 不具合の設計反映 (設計変更, GUI Verification Cycle step 5 / Owner委任)

```text
修正Bundle実装後の GUI再検証 (docs/verification/gui-reverification-fix-f3d624b、PR #259) で新たに失敗した1件を、
Owner方針 (GUI Map側の不具合は修正方針をAI判断で確定してよい。製品側の不具合・仕様変更はOwner判断) に従い次のとおり扱う。
修正Bundleは roadmap.yaml section "GUI Re-verification Fixes (f3d624b9613)" に追加した (status not started)

cp.data.value-display s06 (GUI Map 操作手順)
  = s05 の key 列で year segment が4桁で進まず、hour の 1 0 が year に入り input_value が 202610-12-01T00:00 になった
    (素の datetime-local でも同じ値になり、製品コードに依存しない)
  -> year 入力後に ArrowRight で hour segment へ移動する (§17 Designed Checkpoint Operation Conformance)。
     修正Bundle tooling.gui-maps-value-display-segment

diagnostics.gui_debug: record gd-20261208T141505Z-cp.data.value-display-s06 を open -> planned (resolution.bundle_ids)。
  修正後の再検証で解消確認後に planned -> resolved。F5 record (gd-20261208T123201Z-cp.data.value-display-s03) は planned のまま、
  同じ再検証で s06 / s07 の正規化形式の期待値を確認した後に resolved とする
検証条件: 期待値・比較精度は維持する。stepを削除せず、assertを緩和しない
製品コード / 既存Bundleのstatus / evidence / remaining / depends_on = 変更しない
Code OSS本体 = 改変しない (segmented input の year 桁数は Chromium 既存動作)
```

### 解決済み: Step 6 再検証 (51165eb) 発見事項の設計反映 (設計変更, GUI Verification Cycle step 7 / PR #264 Owner決定)

```text
Step 6 再検証 (docs/verification/step6-reverification-51165eb/triage) の発見事項を Owner決定 C-1〜C-9 に従って設計SSOTへ反映した。
修正Bundleは roadmap.yaml section "Step 6 Re-verification Fixes (51165eb)" に追加した (status not started)

designed_pending Checkpoint (§17 設計済み・GUI Map未作成 (designed_pending, Step 6 再検証))
  cp.build.export-selection-persistence   N-01 (build.export-configuration-selection-lifecycle)
  cp.inspector.function-binding-constructor N-04 (editor.function-binding-constructor)
  cp.registry.relation-join-validation    N-09 (editor.registry-editor-relation-inline-validation)
  cp.build.application-dependencies       N-05 / OQ-01 (build.application-dependency-declaration)
  cp.registry.enum-value-display          N-08 (editor.registry-editor-enum-value-display)
Verification Fixture 追加
  dependency-declaration-project (tooling.gui-fixtures-step6-reverification-fixes)

GUI検証対象外
  N-03 build.application-auth-extension-contract (生成コードの契約テスト)、操作マニュアル (docs.operation-manual-application-code)
対象外 (現行契約どおり / 原因未確定)
  N-02 / N-06 / N-07 / N-11 / N-13 / N-14 (C-8)、N-10 (C-7)、N-12 (原因未確定。Bundle化しない)
designed_pending Checkpoint (§17 設計済み・GUI Map未作成 (designed_pending, Sample Application Core前提)、PR #264 Owner決定 G-1)
  cp.registry.json-import                 G-1 (editor.registry-json-import)
Verification Fixture 追加
  registry-import-project (tooling.gui-fixtures-registry-json-import)
GUI検証対象外
  G-2 build.application-definition-registry-projection (Build 出力の契約テスト)、G-3 (文書整合のみ、実装Bundleなし)
既存Bundleのstatus / evidence / remaining / depends_on = 変更しない
diagnostics.gui_debug = 変更しない (Step 6 の発見事項は GUI Debug Tool の record ではない)
Code OSS本体 = 改変しない

独立監査 (head 364d9acb) の指摘による設計の訂正
  cp.build.export-selection-persistence      未保存 / 保存済みの状態と default_items の寿命に合わせて step を追加・訂正
  cp.inspector.function-binding-constructor  明示値 (explicit) / absent (default) の区別と Reset to Default の step・marker を追加
  dependency-declaration-project             宣言に生成依存と同じ名前を含めない (生成依存と同じ名前は reject)
```

### 解決済み: cp.registry.relation-join-validation の期待と App Editer.md §10 Validate の整合 (設計変更, Issue #269 / Owner判断)

```text
PR #268 監査の別論点。§17 designed_pending (Step 6 再検証) の cp.registry.relation-join-validation は
uuid 列 'user' と text 列 'name' の Join の拒否を期待していたが、App Editer.md §10 Validate は
kind 不一致を一方が Row Identity の場合のみ reject し、Registry Column 同士の kind 不一致は受理する。
Owner判断 (Issue #269): 選択肢 (b)。Authority は App Editer.md §10 Validate。Checkpoint の期待を根拠に Core の Validation ルールを変更しない

cp.registry.relation-join-validation (steps / note)
  = reject の検証を main column 'Row Identity' (member) と join column 'name' (account, text) の組に変更
    ('Row Identity' 同士の候補にも理由が表示されることを併せて確認)
  = Inline Message の解消を main column 'user' (uuid) と join column 'Row Identity' の有効な Join の追加で確認
  = Registry Column 同士に kind 等価制約を新設しない (note に明記)
Verification Fixture uuid-relation-project = 変更しない
  (member の 'user' (uuid) / Row Identity、account の 'name' (text) / Row Identity で全 step を満たす)
GUI Map = 未作成 (tooling.gui-maps-step6-reverification-fixes が本 step から作成する。Bundle の title / reference は変更不要)
App Editer.md §10 Validate / Editor UI.md §9 Relation / Inline Validation の契約と実装 = 変更しない
roadmap.yaml = 変更しない (修正 Bundle 不要。既存Bundleの status / evidence / remaining / depends_on を変更しない)
Code OSS本体 = 改変しない
```

### 解決済み: GUI再検証 (main b3aee53) 不具合の設計反映 (設計変更, GUI Verification Cycle step 5 / Issue #283 Owner承認)

```text
GUI再検証 Step 4 (docs/verification/reverification-b3aee53、PR #281) の発見事項 F-1〜F-4 を Owner承認の修正方針 (Issue #283) に従って扱う。
修正Bundleは roadmap.yaml section "GUI Re-verification Fixes (b3aee53)" に追加した (status not started)

F-1 cp.build.deploy-template-registrar s18 (製品実装)
  = Inspector が Build Configuration の非同期書込完了前に 'Referenced by Selection: No' を描画し、完了後に再描画しない
  -> Deploy Configuration.md §4 Inspector Selection Sync (Service の変更通知で再判定。取得元は Service の Selection のみ)。
     修正Bundle build.deploy-inspector-configuration-sync。GUI Map の bundles / condition は tooling.gui-maps-reverification-b3aee53
F-2 cp.build.export-checklists s14 (GUI Map)
  = 空 Output Path の保持 (App Editer.md §31) 前の期待値 'valid'
  -> 空 Output Path 保持・invalid・Host / Template 保持を検証 (§17 Designed Checkpoint Operation Conformance)。
     修正Bundle tooling.gui-maps-reverification-b3aee53
F-3 cp.build.export-selection-persistence s08 (GUI Map / Tool)
  = 新規Editor の Open / focus 完了前に Command Palette を開き、入力文字が Editor 本文へ入った
  -> GUI Map: 新規Editor の Open と focus を観測する s07b (tooling.gui-maps-reverification-b3aee53)。
     Tool: §9 command の Command Palette 確認 (表示・入力欄focusを確認してから入力、不成立は operation_error で文字を送らない)。
     修正Bundle tooling.gui-debugger-command-focus
F-4 F-3 以降の 30 Checkpoint が precondition_failed (GUI Debug Tool / §17)
  = 先行Checkpointの未保存Editorで後続の Open Folder が完了しない
  -> §17 Per-Checkpoint Workspace「Checkpoint間の未保存Editorの分離」(Tool所有の Fixture に限定、evidence 記録後に
     保存せず閉じる、分離失敗は precondition_failed で明示)。修正Bundle tooling.gui-debugger-checkpoint-isolation

diagnostics.gui_debug: F-1〜F-3 の record 3件を open -> planned (resolution.bundle_ids)。F-4 は precondition_failed のため record なし。
  修正後の再検証 (最新 main の全実体GUI Map、独立2 Run、全Checkpoint / step passed) で解消確認後、Owner承認の design_change で resolved
検証条件: 既存の検証を弱めない (stepの削除・assertの緩和をしない)。固定待機時間・retryで同期しない
既存Bundleのstatus / evidence / remaining / depends_on = 変更しない (implemented を巻き戻さない)
Code OSS本体 = 改変しない (Explorer New File の Editor Open、Revert and Close Editor は Code OSS 既存動作)
```

### 解決済み: Step 6 再検証 (main 04ea8ee) の設計反映と Owner 判断の境界 (設計変更, GUI Verification Cycle step 7 / Issue #399 Owner決定)

```text
Step 6 再検証 (docs/verification/step6-production-04ea8ee §5、PR #398) の新規指摘を扱う。
修正Bundleは roadmap.yaml section "Step 6 Production Re-verification Fixes (04ea8ee)" に追加した (status not started)

Owner判断の境界
  -> README.md owner_decision_boundary。§3 / §12 State / Owner Feedback を一致させた。
     open -> planned は既存契約の範囲内なら個別のOwner判断を要しない。wontfix / resolved / reopen の承認は変更しない
N1 null の Target への overwrite (Core 不具合)
  -> App Editer.md §21 Null Base State、§22 Runtime Contract / Runtime Conformance、Library Release.md §11 #8。
     同じ拒否が Preview (targetMerge.ts)、生成 TypeScript (merge.ts)、生成 C# (RuntimeMerge.cs) の3実装にある
     (コードの照合による。実行で再現したのは Preview の text のみ)。runtime.target-merge-null-base
Execution Context の指定漏れ -> Editor UI.md §11。editor.binding-create-execution-context
診断の名称表示             -> Editor UI.md §14 Diagnostic Target Display。editor.diagnostic-target-display
必須 bool の未入力         -> Editor UI.md §6 Unset Bool。editor.bool-unset-state
新規 *.function.json の警告 -> App Editer.md §30。function.declaration-new-file-notice
検証設計                   -> §17 designed_pending (Step 6 再検証 04ea8ee)、Verification Fixture 3件

変更しない: 同名 Table / 列の削除と追加を同一 Deploy で行う場合の拒否、Seed の履歴、AWS 実環境検証の延期
diagnostics.gui_debug / 既存Bundleの status / evidence / remaining / depends_on = 変更しない
Code OSS本体 = 改変しない
```

### 解決済み: Step 6 再検証 (main 4637c82) の設計反映 (設計変更, GUI Verification Cycle step 7 / Issue #410)

```text
Step 6 再検証 (docs/verification/step6-production-4637c82 §5、PR #409) の操作性の観測 U1 / U2 を扱う。
根拠 = README.md owner_decision_boundary (既存契約の範囲内の操作性改善、Issue #399 Owner方針)。個別のOwner判断を要する論点なし
修正Bundleは roadmap.yaml section "Step 6 Production Re-verification Fixes (4637c82)" に追加した (status not started)

U1 列の保存拒否から原因の行を特定できない
  原因 = registryDefinitionProperty.ts describeRegistryDefinitionRejection が文言中の UUID を一律に 'an unresolved item' へ置換し、
         Physical Table名をそのまま表示する。Registry / Raw Data による解決を行わない
  -> Editor UI.md §6 Registry Save Rejection Target。editor.registry-save-rejection-target
U2 Execution Context の checkbox と label が別の行に分かれる
  原因 = appendExecutionContextOptions が checkbox と label を折り返しのある flex container の別々の項目として並べる
  -> Editor UI.md §11 Execution Context (Layout)。editor.execution-context-option-layout
検証設計 -> §17 designed_pending (Step 6 再検証 4637c82) 1件。Verification Fixtureの追加なし

diagnostics.gui_debug / 既存Bundleの status / evidence / remaining / depends_on = 変更しない
Code OSS本体 = 改変しない
```

### 解決済み: Registry Editor Tab の Enum 値の reject 表示の設計反映 (設計変更, Issue #413 / PR #412 監査の別論点)

```text
PR #412 監査の非blocking論点。Registry Editor Tab からの Enum 値の削除が既存 Raw Data により reject された場合の表示先と文言を扱う。
根拠 = Editor UI.md §6 Inline Validation / Registry Save Rejection Target、§9 Relation (join 一覧の Inline Message)、§19。
       既存契約の範囲内の操作性改善であり、個別のOwner判断を要する論点なし (README.md owner_decision_boundary)

原因 = primitiveAppEditorRegistryEditor.ts の値の操作は、失敗時に host.report で error.message を Bottom Panel Diagnostics へ出すだけで、
       値一覧に Inline Message を持たない。文言は Registry Service の元の文言で、Physical名 (items__<name>)・行UUID・Enum UUID を含む
       (コードの照合による。Workbench では再現していない)
  -> Editor UI.md §6 Registry Save Rejection Target (Registry Editor Tab の Enum値の操作) / §9 Enum。
     editor.registry-editor-enum-value-rejection
検証設計 -> §17 designed_pending (Issue #413) 1件。Verification Fixtureの追加なし
対象外 = 列の削除・並べ替え、定義の削除 (Raw Data の既存値による reject ではない。Issue #413 の範囲外)、Relation の join (既存の Inline Message を変更しない)

diagnostics.gui_debug / 既存Bundleの status / evidence / remaining / depends_on = 変更しない
Code OSS本体 = 改変しない
```

### 解決済み: GUI Debug Tool の Fixture Plan コマンドと自動testの文字コード (設計変更, Issue #419)

```text
Step 4 GUI再検証 (main f31a000、PR #420) の準備中に確認した不一致 2件を扱う。製品とGUI検証の結果には影響しない。
根拠 = README.md owner_decision_boundary (既存SSOTと実装の不整合の修正)。個別のOwner判断を要する論点なし

1 Fixture Plan のコマンドが何もせずに exit 0 で終わる
  原因 = §17 Verification Fixture が python -m gui_debugger.cli と記載していた。入口は gui_debugger/__main__.py だけにある
  -> §17 Verification Fixture を、実装と gui-debugger / gui-fixtures の README と同じ python -m gui_debugger に直した。
     実装の変更は不要 (修正Bundleなし)
2 日本語Windows (cp932) で tests/test_controller.py の16件が UnicodeDecodeError になる
  原因 = testが roadmap.yaml を encoding の指定なしで書き、Toolが UTF-8 で読む。test用roadmapは '§' を含む (tests/helpers.py)
  -> §15 Test Text Encoding。tooling.gui-debugger-test-encoding

diagnostics.gui_debug / 既存Bundleの status / evidence / remaining / depends_on = 変更しない
Tool本体の動作 / GUI Map / Fixture / Code OSS本体 = 変更しない
```
