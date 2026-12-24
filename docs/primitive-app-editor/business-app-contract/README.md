# Sample Application JSON Contract

業務管理アプリ.md / 業務管理アプリ-在庫管理.md (Owner 決定 OQ-02〜OQ-19、PR264-D1〜D5、ISSUE390-F01〜F04 の反映版) から派生した実装契約。仕様書と不一致の場合は仕様書を正とし、本契約を不一致として扱う (業務管理アプリ.md §0)。

| File | 内容 |
|---|---|
| requirements.json | 仕様書の要件。各 quote は引用元の行に完全一致で含まれる |
| contract.json | 実装単位 (BA-00〜BA-29、INV-01〜INV-08)、`status_model`、Core 前提条件 (`prerequisites`) |
| testcases.json | 各単位の Test Case (stage: json_contract / implementation_consistency / build_static / runtime / acceptance) |
| decisions.json | Owner 決定 (OQ-02〜OQ-19、PR264-D1〜D5、ISSUE390-F01〜F04) と反映箇所 |
| traceability.md | 決定・単位・要件・Test Case・Core 前提条件の対応 (JSON から生成) |
| fixtures/application.definition.full-registry.json | G-2 の Definition 例: 既存 top-level key (生成API の projection) + `registry` (App Editer.md §8 / §10 / §11 の全 field)。BA-02 / BA-04 の Test 入力 |
| fixtures/application.definition.legacy-only.json | `registry` の無い Definition (既存 top-level key のみ)。Deploy が top-level で代替せず失敗することの Test 入力 |
| tests/contract_test.py | 構造・追跡性の Test |

## 状態の区別 (contract.json `status_model`)

| 項目 | 値 | 意味 |
|---|---|---|
| status | issued | 単位の要件が全て Owner 承認済みで仕様書に確定している (`open_decisions` は空) |
| status | draft | Owner 判断待ちの挙動を含む (`open_decisions` に列挙)。実装しない |
| implementability | executable | 未実装の Core 前提が無い。実装に着手できる |
| implementability | blocked | 未実装の Core 前提 (`blocked_by`) に依存する。前提が実装されるまで着手しない |

現時点: 全 38 単位が issued (仕様書 §18 に Owner 判断の未確定事項なし)。Core 前提 CORE-B04 / CORE-B05 / CORE-G2 は implemented。CORE-F03 (Issue #390) は未実装のため、直接依存する BA-04 (Deploy) が blocked、他の 37 単位は executable。CORE-F03 の Bundle 実装時に `prerequisites` の state、BA-04 の `implementability`、本書の記述を更新する。

## Core 前提条件 (`prerequisites`)

| ID | Bundle | roadmap status |
|---|---|---|
| CORE-B04 | build.application-dependency-declaration | implemented |
| CORE-B05 | build.application-auth-extension-contract | implemented |
| CORE-G2 | build.application-definition-registry-projection | implemented |
| CORE-F03 | build.application-migration-check | not started |

- G-1 (editor.registry-json-import) は採用・roadmap 登録済みだが、手入力の経路があるため Application の前提にしない。
- G-3 は App Editer.md §6 Registry Validate への明記 (文書整合のみ) で完了しており、前提にしない。

## Test

```text
python -I docs/primitive-app-editor/business-app-contract/tests/contract_test.py
```

検査内容 (構造・追跡性のみ):

- requirement の quote が仕様書の現行版の引用行にあること
- 全単位が required_keys を持ち、status / implementability が status_model に従うこと (issued は open_decisions が空、blocked は blocked_by が有る)
- `prerequisites` の Bundle が roadmap.yaml に有り、status が一致すること (implemented になった前提は単位を block しない)
- 仕様書 §18 に Owner 判断の未確定事項が無く、draft の単位が無いこと
- Definition fixtures: `registry` の各 entry が §8 / §10 / §11 の全 field を持ち参照が解決すること、既存 top-level key が両 fixture で同一で lossy な形のままであること、writable true / false・空の label・enum Column・group_tags・row_identity join を含むこと
- 仕様書 §2.4 の Kind -> PostgreSQL の対応が App Editer.md §31 PostgreSQL DDL と一致すること
- 全要件・全決定・全 Test Case が単位に対応し、仕様書の Acceptance (AT-xx / INV-AT-xx) が Test Case に対応すること

**PASS は構造の検査であり、仕様の意味の完全性や実装・実行時の動作を検証しない。** 動作は実装後の implementation_consistency / build_static / runtime / acceptance の各 stage でのみ検証する。ID の対応を機能検証の完了とみなさない。

旧 `docs/verification/step6-reverification-51165eb/contract/` (未承認の検討資料) は本契約で置き換えた履歴資料であり、正本として使用しない。
