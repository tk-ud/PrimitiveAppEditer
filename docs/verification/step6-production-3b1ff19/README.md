# Step 6 Application制作・品質検証 報告 — 業務管理アプリ (main 3b1ff19)

- 対象 commit: `3b1ff196b296cf358955d25c4d07afb13eb2c327`
- 実施日: 2026-12-24 (JST)。AI による操作であり、人間による操作性の評価は含まない
- 要求仕様: `業務管理アプリ.md`、`業務管理アプリ-在庫管理.md`、`business-app-contract/`
- 前回の報告: [step6-production-51165eb](../step6-production-51165eb/)

## 1. 結論

**要求仕様どおりの Application の Deploy は成立しなかった。Step 6 は「条件付きで動作を確認、BLOCKED 2 件」であり、全体を成功とはしない。**

| 工程 | 結果 |
| --- | --- |
| 空の Project からの制作 (Registry JSON Import、Code Editor) | 完了 |
| Runtime Preview | **一部のみ**。起動と Frame の進行だけを確認。業務画面・業務処理・データ表示は確認できていない (F-05) |
| Build / Export | 完了 (`Valid.`、84 files、Schema Release 1) |
| 初回 Deploy (仕様の文字どおりの実装) | **失敗 / BLOCKED** (F-02) |
| 初回 Deploy (`int` を BIGINT にした variant) | 成功。**仕様 §2.4 から逸脱している** |
| 実運用の検証 (variant) | 契約テストで確認。§9.2 の順序の観測 1 件は失敗 (F-04) |
| Editor で定義を変更した後の再 Deploy | **失敗 / BLOCKED** (F-03) |
| AWS 実環境 | 未実施 (Owner 指示により延期) |

Core、要求仕様、JSON Contract、roadmap.yaml、diagnostics は変更していない。Step 7 には進んでいない。

## 2. 開始条件

`sample_application_verification.start_conditions` の 3 項目は対象 commit で成立した ([start-conditions](evidence/start-conditions/))。CodeQL (開始条件の項目ではない) は制作開始時に実行中で、直後に success を確認した。

## 3. 発見事項 (Step 7 owner_triage の対象。採否は Owner が決定する)

### F-01 標準 compose には Application の設定を渡す場所がない

- 要求: 業務管理アプリ.md §2.3 / §2.5 / §2.6 / §5 (registry-metadata、`Auth:SigningKey`、初期管理者)
- 操作: Export した `compose.yml` を変更せずに `up -d --build`
- 結果: API が `Auth:SigningKey must be set` で終了。`config/application.registry-metadata.json` は `application/` に出力されるが、API image には含まれない
- 以後の扱い: 運用者が持つ override ([compose.operator.yml](deploy/compose.operator.yml)) で設定と bind mount を追加した。生成物は変更していない
- evidence: [deploy-1-standard-api.log](evidence/logs/deploy-1-standard-api.log)

### F-02 `int` の物理型が仕様と Core で異なり、初回 Deploy が成立しない (BLOCKED)

- 要求: 業務管理アプリ.md §2.4 `int -> INTEGER`、既存 Table は型の一致を検証して採用。AT-01 / TC-BA-04-01
- 操作: F-01 の override を使い、仕様どおりの実装を Deploy
- 結果: Core の `001_init_postgresql.sql` は `BIGINT` を出力する (`postgresqlProjection.ts:56`)。採用時の検証が `stock_databank.sold_count: the existing column has another type` で失敗し、process は起動しない
- 補足: §2.4 は「App Editer.md §31 と同じ」とするが、§31 の型一覧に `int` の行はない
- 以後の扱い: 残りの検証のため、Application コードの型だけを BIGINT にした variant を Code Editor で作成した。これは仕様からの逸脱であり、解決ではない。元の 2 file は [spec-literal-integer](application-source/spec-literal-integer/) に残した
- evidence: [deploy-2-api.log](evidence/logs/deploy-2-api.log)、[deploy-2-state.log](evidence/logs/deploy-2-state.log)、[deploy_test-literal-integer.json](evidence/logs/deploy_test-literal-integer.json)

### F-03 Editor で定義を変更すると再 Deploy できない (BLOCKED)

- 要求: 業務管理アプリ.md §2.5、AT-02 / AT-03
- 操作: Project のコピーで `employees` に `department` (text) を追加して Export。Deploy 済み DB を複製し、案内どおり `migrate --plan`、`migrate --apply`、API 起動の順に実行
- 結果: migrate 前は Schema Version Check が起動を拒否する。migrate 後は物理列が既にあるため、Application の差分適用が `the physical column already exists` で失敗する。どちらの順でも起動できない
- 補足: 仕様の §16 の表は「Core の Deploy は再 Deploy で DDL を再適用しない」を前提にしているが、現在の Core には Schema Migration がある。Table 追加と NOT NULL 化は、この経路では未実行
- evidence: [redeploy-release-2.log](evidence/logs/redeploy-release-2.log)、33-migration-plan.png

### F-04 失敗後の再実行で、履歴から再構築した状態が実際の行と一致しない

- 要求: 業務管理アプリ.md §8.1 と §9.2
- 操作: 更新が失敗 → 別の更新が成功 → 失敗した要求を同じ key で再実行
- 結果: 最後の変更時点の状態は `between`、実際の行は `retried`。§8.1 は失敗の行を UPDATE するため `created_at` が古いままで、§9.2 の順序が逆転する
- 以後の扱い: 仕様どおりに実装し、失敗のまま残した
- evidence: [api_test.json](evidence/logs/api_test.json) の `OBS-9.2-ORDER`

### F-05 Raw Data を入力できず、Runtime Preview で Application を確認できない

- 要求: roadmap.yaml `production.runtime` (Runtime Preview で確認する)
- 操作: Raw Data > Employees > 行追加
- 結果: `Current Status` と `Created At` は必須かつ read-only のため入力できず、Save も無効のまま。§3.3 と在庫管理 §1 では全 Table に not_null かつ writable false の列がある。行の追加を実際に試したのは Employees だけ
- 補足: 業務画面は Next.js、業務処理は C# で書いており、Function / Renderer Binding は作成していない。Preview の対象になる要素がない
- evidence: 13-preview-step-no-data.png、16-raw-data-required-readonly.png

### F-06 操作性

- Export のたびに `compose-00N.yml` などの scaffold が増える (前回 N-14 と同じ。3 回の Export で 2 組)
- Registry Editor の列一覧で列名と型が `Useruuid` のように連結して見える (30-registry-column-group.png)

### 前回の発見事項の再確認

| 項目 | 今回の観測 |
| --- | --- |
| N-01 Raw Data 除外の初期化 | 既存 file の編集・保存では再現しない。file の新規作成では未確認 |
| N-03 生成 API の無認証アクセス | 解消。匿名の要求は 401 |
| N-05 依存の追加 | 解消。NuGet 3 件と npm の宣言が反映された |
| N-06 Definition の Registry 情報 | 解消。取り込んだ JSON と全 field が一致 |
| N-04、N-07〜N-13 | 再確認していない |

## 4. 検証結果

**実行時の結果は、すべて F-02 の variant に対するものである。**

最終 Output ([export-3.sha256](evidence/logs/export-3.sha256)) を空の DB へ Deploy して実行した。

| スイート | 結果 |
| --- | --- |
| API | 62 / 63 (失敗は F-04) |
| 在庫 | 26 / 26 |
| UI (Chromium) | 19 / 19 |
| エラー応答 | 2 / 2 |
| 静的検査・契約との比較 | 7 / 7 |
| DB 停止・再作成・設定欠落 | 3 / 3 |
| Deploy / reg | 13 / 13 (仕様どおりの実装では 12 / 13) |

JSON Contract の 136 件との対応は [contract-coverage.json](evidence/contract-coverage.json) にある: pass 133、fail 1 (TC-BA-04-01)、未実行 2 (TC-BA-00-02、TC-BA-00-03)。

結果を読むときの注意:

- Deploy / reg のスイートは container ではなく、Export した API コードをホストで build して使った。TC-BA-04-02 などの再 Deploy は、Core の Schema Release を伴わない定義変更で確認したもので、F-03 の経路の成功を意味しない
- 仕様の AT-02 / AT-03 は、Editor からの通常の経路では**未達**である
- アクセストークンの自動更新は、401 `token_expired` をブラウザ側で注入して確認した。15 分の経過は待っていない
- TC-BA-28-01 は 1 回の実行ではなく、各スイートで全 code を観測した結果である

## 5. 途中の失敗と修正

| 失敗 | 原因 | 対応 |
| --- | --- | --- |
| 履歴画面に `undefined` が表示された | Application コード (`row.tsx`) | 目視で発見。検査を追加して失敗を確認した後に修正し、再 Build・再 Deploy して全スイートを再実行 |
| TC-INV-08-03 | テストが画面遷移の完了前に判定していた | 待機条件を修正。[初回の記録](evidence/logs/ui_test.2-first-run-race.log) |
| TC-BA-12-02 | テストが「DTO が 0 件」を前提にしていた | `users` を参照する DTO が返らないことの検査へ修正。[初回の記録](evidence/logs/api_test-first-final-run-order-dependence.log) |
| csproj の版の検査 | Core が生成する Npgsql の行まで対象にしていた | 宣言した 3 件に限定 |

## 6. 開示

- Application コードの下書きと事前テストは、開始条件の確認が終わる前から Project の外で行った。Project への入力は開始条件の確認後である
- Project への入力は Workbench の自動操作で行い、本文は貼り付けイベントで入れて byte 比較した ([author.py](automation/author.py))。自動補完などを無効にした PAE のユーザー設定を使った
- テストは、日付の経過、在庫の不一致、障害を作るために検証用 DB を直接変更している。Registry、生成物、Project の状態は直接変更していない
- F-03 と N-01 の確認は、完成した Project のコピーで行った
- `21-before-export-2.png` と `22-exported-2.png` は 3 回目の Export で上書きされた。`export-2.sha256` は 2 回目のもの
- `application-source/functions/ui/` の `.js` / `.ts` / `.tsx` (30 files) は、この repository の hygiene / ESLint の対象にならないよう、末尾に `.txt` を付けて保存した。内容は変更していない。元の file 名は `.txt` を除いたもので、`evidence/logs/export-*.sha256` と `automation/author-list.txt` には元の名前で載っている
- 検証用の秘密情報は repository の外に置いた。3 つの値が evidence に含まれないことを確認した

## 7. 監査で確認してほしい点

1. F-02 の variant を使った後続の検証を、条件付きの結果として採用できるか
2. F-02 / F-03 / F-04 の分類 (要求仕様の修正か、Core の設計変更か)
3. §4 の coverage の判定が evidence と一致しているか
