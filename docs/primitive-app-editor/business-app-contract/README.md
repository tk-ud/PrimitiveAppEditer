# Sample Application JSON Contract

業務管理アプリ.md / 業務管理アプリ-在庫管理.md (Owner 決定 OQ-02〜OQ-19 反映版) から派生した実装契約。仕様書と不一致の場合は仕様書を正とし、本契約を不一致として扱う (業務管理アプリ.md §0)。

| File | 内容 |
|---|---|
| requirements.json | 仕様書の要件。各 quote は引用元の行に完全一致で含まれる |
| contract.json | 実装単位 (BA-00〜BA-29、INV-01〜INV-06)。全単位 `issued`。Core 前提条件による着手可否を `implementability` に記録 |
| testcases.json | 各単位の Test Case (stage: json_contract / implementation_consistency / build_static / runtime / acceptance) |
| decisions.json | Owner 決定 OQ-02〜OQ-19 と仕様書の反映箇所 |
| traceability.md | 決定・単位・要件・Test Case・Core 前提条件の対応 (JSON から生成) |
| tests/contract_test.py | 整合性 Test |

```text
python -I docs/primitive-app-editor/business-app-contract/tests/contract_test.py
```

検査内容:

- requirement の quote が仕様書の現行版の引用行にあること (仕様書を変更したら行番号を更新する)
- 全単位が required_keys を持ち `issued` であること、要件・依存・前提条件・決定の参照が解決すること
- 全要件がいずれかの単位に属すること、全 Test Case が単位に属すること
- decisions が OQ-02〜OQ-19 と一致し、全決定が単位から参照されること
- 仕様書の Acceptance (AT-xx / INV-AT-xx) が Test Case に対応すること

Core 前提条件 (contract.json `prerequisites`):

| ID | 内容 | 状態 |
|---|---|---|
| CORE-B04 | build.application-dependency-declaration | 未着手 (roadmap 登録済み) |
| CORE-B05 | build.application-auth-extension-contract | 未着手 (roadmap 登録済み) |
| CORE-G2 | build.application-definition-registry-projection (Definition の Registry 投影の完全化) | Owner 判断待ちの提案 |
| CORE-G3 | Registry Validation 規則の SSOT 化 (design_change) | Owner 判断待ちの提案 |

前提条件が満たされるまで、`blocked` の単位は実装に着手しない。旧 `docs/verification/step6-reverification-51165eb/contract/` (未承認の検討資料) は本契約で置き換えた履歴資料であり、正本として使用しない。
