# 10. 機能横断フロー

[← 索引](README.md)

Project の作成から Deploy までの流れを、各段階で使う機能と、段階間で受け渡される情報で示します。各手順の詳細はリンク先を参照してください。**未確認** の段階は手順として確定していません。

```text
① Project 作成 / Open
        │ project.sqlite + Working Directory
        ▼
② データ構造の定義 (Registry: Table / Column / Enum / Relation)
        │ table_registry 等 + Physical Table
        ▼
③ データ値の入力 (Data: Raw Data)
        │ Raw Data (Seed Data の元)
        ▼
④ 振る舞いの定義 (Function Binding / Dependency)   ← Program: functions/*.ts (App Explorer)
        │ function_binding + function_dependency
        ▼
⑤ 表示の定義 (Renderer / Renderer Binding / Asset)  ← Asset: assets/** (Asset Scan)
        │ renderer_registry + renderer_binding
        ▼
⑥ Runtime Preview (Debug Viewer)
        │ 確認 → ②〜⑤ に戻って修正
        ▼
⑦ Build (Build / Export Configuration → Validation → Export)
        │ build/output/** (Application Output + Deploy Scaffold)
        ▼
⑧ Deploy (Editor 外: docker compose / setup script)
```

## 段階ごとの操作

| 段階 | やること | 機能 | 完了の目安 | 確認 |
| --- | --- | --- | --- | --- |
| ① Project | 空フォルダ (新規) または既存 Project を開く | [W-02](01-workbench-project.md#w-02-project-の新規作成-空フォルダを開く), [W-03](01-workbench-project.md#w-03-project-の-open--切替) | Status Bar `Project: Ready` | 一部未確認 (OS ネイティブダイアログは未確認) |
| ② 構造 | Enum を作り値を追加 → Table を作り Column を追加 (kind / enum) → Inspector で Name (小文字 snake_case、Table は重複不可) / Label (重複可) / Not null / Writable を設定 → 必要なら Relation で Table を関連付け。重複禁止の列・値のリストの列は unique / array ([C-03](12-application-code.md#c-03-unique--array-列)) | [R-04](02-registry.md#r-04-enum-の新規作成と値の追加), [R-02](02-registry.md#r-02-table-の新規作成), [R-03](02-registry.md#r-03-column-の追加並べ替え削除), [I-02](03-inspector.md#i-02-property-の編集と-save), [R-05](02-registry.md#r-05-relation-の新規作成と-join-の追加) | Data > Physical Table に期待した列が並ぶ | 一部未確認 (Enum の値の編集、join の並べ替え・削除、規則に反する name の表示は未確認) |
| ③ 値 | Data > Raw Data で Add Row → Inspector で入力 → Save Row。既存行は選択して Inspector で編集 | [D-04](04-data.md#d-04-行の追加), [D-03](04-data.md#d-03-行の値編集) | Data Grid に行が並ぶ | 確認済 |
| ④ 振る舞い | (前提: function_registry に Function がある) 行を選択 → Bindings `+` → Function を選び Target / Execution / Merge / 引数を設定 → 保存。`function_output` を使う場合は Function Graph で Dependency を Connect | [F-02](05-function-binding-graph.md#f-02-function-binding-の作成), [F-05](05-function-binding-graph.md#f-05-function-graph) | Function Graph が `Executable` | 一部未確認 (Function が既に登録された fixture で確認。Binding の削除、Graph の Node クリックは未確認)。新規 Project では `functions/**/*.function.json` で Function を登録する ([C-02](12-application-code.md#c-02-function-definition-declaration)、【契約テスト】) |
| ⑤ 表示 | Asset ファイルを `assets/<カテゴリ>/` に置く → Registry で New Renderer (executor を選択) → Renderer Editor で inputs を調整 → 行を選択し Bindings `+` で Renderer Binding (input ごとに Column / Asset) | [A-03](06-renderer-asset.md#a-03-assets-view-と-asset-editor), [R-06](02-registry.md#r-06-renderer-の新規作成), [A-01](06-renderer-asset.md#a-01-renderer-editor), [A-02](06-renderer-asset.md#a-02-renderer-binding) | Debug Viewer の Canvas に表示される | 一部未確認 (Asset ファイル追加後の反映タイミング、新しく作った Renderer Binding の Canvas 表示は未確認) |
| ⑥ Preview | App Debug > Debug Viewer → Preview Step で進める → Canvas / Runtime State / Bottom Panel を確認。Load 拒否なら理由に従い ④ を修正 | [V-01](07-debug-viewer-runtime.md#v-01-debug-viewer-を開く), [V-02](07-debug-viewer-runtime.md#v-02-preview-step), [V-05](07-debug-viewer-runtime.md#v-05-runtime-load-拒否), [V-06](07-debug-viewer-runtime.md#v-06-runtime-出力) | 期待した値の変化が Runtime State / Function Output に出る | 一部未確認 (入力・イベントを与える操作、Load 拒否を解消した後の再 Preview は未確認) |
| ⑦ Build | (Application 固有の処理・画面・外部 package・認証がある場合は、先に Working Directory に Application コードと `config/application.dependencies.json` を置く: [C-01](12-application-code.md#c-01-application-code-integration), [C-04](12-application-code.md#c-04-application-dependency-declaration), [C-05](12-application-code.md#c-05-生成-endpoint-の保護-認証認可--cors)) Build > Build / Export Configuration → 出力対象を Include / Exclude → Deploy Environment のホストと Template を選択 (必要なら User Template を Duplicate して編集) → Validation `Valid.` を確認 → `Build / Export / Scaffold` | [B-01](08-build-deploy.md#b-01-build--export-configuration)〜[B-09](08-build-deploy.md#b-09-deploy-template-の削除) | Status Bar `Build: Exported`、Build Log にファイル一覧 | 一部未確認 (Output Path の変更、New Deploy Template の保存、`Build: Failed` は未確認) |
| ⑧ Deploy | Output Path で `.env` を作り、`docker compose -f <compose ファイル> config -q` → `build` → `up -d` を利用者自身が実行。setup script を有効にした Template なら `setup.sh` / `setup.bat` | [B-10](08-build-deploy.md#b-10-生成物の実行-editor-外) | API `http://localhost:8080/api/definition` と UI `http://localhost:3000/` が応答する | 一部未確認 (compose 手順は Deploy E2E で確認 (【契約テスト】)。GUI で Export した Output での実行、setup script は未確認) |

## 段階間の依存と戻り

| 状況 | 影響 | 対処 |
| --- | --- | --- |
| Table の name を他 Table と同じにしたい | 【設計】Physical Table 名が衝突するため拒否される | 同名に見せたい場合は label を同じにする |
| Column の kind を変更 | 【設計】Raw Data が移行される。移行不能なら拒否 (Help 文言。実行は未確認) | 値を修正してから変更 |
| Renderer input を削除したい | Binding に使われていると拒否 | 先に Renderer Binding を変更・削除 |
| Table を削除 | Physical Table と Raw Data も削除。参照されていれば拒否 (確認ダイアログの文言。実行は未確認) | 参照元 (Binding / Relation) を先に整理 |
| Dependency 未保存 | Preview (Runtime Load) と Build Validation が拒否 | Function Graph で Connect |
| Program / Target 行を Build から除外 | Build Validation エラー | Include に戻すか Binding を変更 |
| Deploy Template を削除 | Build の選択が `Template unresolved` | 別の Template を選択 |
| Debug Viewer で値を直接操作 | Runtime Memory のみ変更 (保存されない) | 恒久的な変更は ③ で Raw Data を編集 |
| 再 Export | Scaffold は上書きされず `-001` 付きで追加生成 | 必要に応じ Output Path の旧ファイルを利用者が整理 |

## AI と人の分担 (設計上の構成)

設計資料 (`App Editer.md` §39 AI Development) では、AI は Working Directory のファイル (Program / Script / Config / Asset) を操作し、人は App Editor (Registry / Data / Binding の GUI、Debug Viewer) で Authoring・確認する構成です。AI 専用の Editor 操作 API はありません。本マニュアルでは実際の AI 拡張機能を使った作業は **未確認** です。
