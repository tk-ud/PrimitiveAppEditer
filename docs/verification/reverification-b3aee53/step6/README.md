# Step 6 Application 制作再検証 — 未実施 (main b3aee53)

## 結論

**未実施。** 依頼の実行条件「Step 4 が完了しない場合は、Step 6 へ進まず報告する」に従い、Step 6 (roadmap.yaml `sample_application_verification`) は開始していない。

- Step 4 は 2 回の独立 Regression Run で完了条件 (全 Checkpoint / 全 step passed、新規の未解決 diagnostics なし) を満たさなかった ([../README.md](../README.md))。
- App Editor の空 Project 作成、Registry JSON Import、Application コード制作、Runtime Preview、Build、Deploy、Deploy 後の業務操作、データ永続性は **いずれも実行していない**。制作した Application は無い (保存先・再現手順も無い)。
- 前回 Step 6 (`docs/verification/step6-production-51165eb/`、`step6-reverification-51165eb/`) の発見事項が修正済み機能で解消されたかどうかは、Application 制作工程では **未確認**。Step 4 の補足 Run で関連 Checkpoint (例: cp.registry.json-import、cp.build.application-dependencies、cp.inspector.function-binding-constructor、cp.registry.enum-value-display、cp.registry.relation-join-validation) の GUI 動作は passed だったが、これは個別機能の Fixture 検証であり Step 6 の制作検証の代替にしない。cp.build.export-selection-persistence (前回 N-01 の修正検証) は F-3 により Reconcile の判定に到達していない。

## 要求仕様と検証結果の対応

| 区分 (業務管理アプリ.md / 在庫管理.md) | 結果 |
| --- | --- |
| Registry 定義・Import (§2 / §3 / §4、在庫 §1 / §2) | 未実施 |
| Raw Data | 未実施 |
| Function 定義・登録・Binding | 未実施 |
| Renderer・UI (§11、在庫 §10) | 未実施 |
| Application Code Integration (C# / Next.js) | 未実施 |
| Application Dependency Declaration (技術Stack) | 未実施 |
| 認証・認可 (§5 / §6) | 未実施 |
| Runtime Preview | 未実施 |
| Build | 未実施 |
| Deploy (§2.5 / §2.6) | 未実施 |
| Deploy 後の業務操作 (§7〜§14、在庫 §4〜§7、Acceptance AT-01〜16 / INV-AT-01〜16) | 未実施 |
| データ永続性 | 未実施 |

## 事前確認 (資料確認のみ) で見つけた事項

Step 6 の開始前に要求仕様と契約を確認した時点で見つけた事項。いずれも Application の要求仕様・契約資料の整合の問題であり、Core の機能不足ではない。検証中のため修正していない。

| ID | 対象 | 内容 | Evidence | 区分 | 修正方針案 |
| --- | --- | --- | --- | --- | --- |
| P-1 | `docs/primitive-app-editor/business-app-contract/` | JSON Contract Test が最新 main で FAIL。`prerequisites` の CORE-B04 / CORE-B05 / CORE-G2 が `not started` のままで、roadmap.yaml では 3 Bundle とも implemented。`implemented but still blocks units` も同じ 3 件 | [business-app-contract-test.log](business-app-contract-test.log) (exit 1、6 FAIL) | Application 契約資料の陳腐化 | Owner 判断の design_change で prerequisites の state と units の implementability を更新し、Contract Test を PASS させてから Step 6 を開始する |
| P-2 | `業務管理アプリ.md` §16 / §18 (L1561-1590)、`business-app-contract/README.md` (L25-33) | Core 前提 (editor.registry-json-import / build.application-definition-registry-projection / build.application-auth-extension-contract / build.application-dependency-declaration) を `not started`・「実装されるまで実装しない」と記載。現状は全て implemented | 本書の参照行 | 要求仕様の記述の陳腐化 | P-1 と同じ design_change で更新する |
| P-3 | `docs/operation-manual/` | Registry JSON Import (Explorer Context Menu "Import into Registry" / Command Palette "Primitive App Editor: Import Registry JSON"、Editor UI.md §9) の操作手順が無い (操作マニュアル更新 #274 は JSON Import 実装 #277 より前) | `grep` で該当なし | 操作マニュアル不足 (前回 N-15 と同種) | 操作マニュアルに JSON Import の手順を追加する |
| P-4 | 実行環境 | Docker Desktop の daemon が停止していた (`docker info` が接続失敗)。Deploy 工程の前に起動が必要 | — | 実行環境 (Step 6 未実施のため影響なし) | Step 6 実施時に起動確認を開始条件に含める |

## Step 6 を実施する前に必要な判断

- Step 4 の F-1 (製品実装) の修正と、F-2 / F-3 (GUI Map)・F-4 (Tool / 実行環境) の扱い ([../README.md](../README.md) §8)。
- P-1 / P-2 の契約資料の更新 (Contract Test の PASS が JSON Contract 運用 (業務管理アプリ.md 運用方法) の前提)。
