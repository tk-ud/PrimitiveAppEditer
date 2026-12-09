# Application 要求仕様の整理 (OQ-02〜OQ-19)

OQ-02〜OQ-19 はサンプル Application の要求仕様の不足・矛盾であり、Core の roadmap には入れない (roadmap.yaml `sample_application_verification`: Application 固有の要件は Core の実装要件にしない)。

> **位置付け (Step 7 design_change 時点):** 本書は未承認の検討資料である。OQ-02〜OQ-19 は Step 7 Core 修正 (PR #264 design_change) の対象外とし、Application 要求仕様の補完・JSON Contract の確定・Application の再制作は別工程で扱う。本書の判断案は採用されていない。

> **位置付け (Sample Application 設計仕様確定時点の追記):** Owner が OQ-02〜OQ-19 を決定した。決定の反映先は業務管理アプリ.md §0 の対応表と [business-app-contract/decisions.json](../../../primitive-app-editor/business-app-contract/decisions.json) である。本書の判断案は履歴として残し、確定仕様の根拠にしない。

各論点を次の3区分に分けた。

| 区分 | 意味 | 扱い |
|---|---|---|
| **A 既存資料から確定可** | サンプル仕様または指定 Stack の標準動作から一意に決まる | 確定値として示す。監査で誤りがあれば訂正する |
| **T 技術判断** | 業務の意味を変えず、実装方式の選択で解決できる | 判断案を示す。**採用は Owner の承認後**。承認前に JSON Contract へ入れない |
| **O Owner 判断** | 業務仕様・設計の判断が必要 | 論点・判断案・影響範囲を示す。決めない |

判断案は選択肢の例示であり、推奨を示す場合は「案 (推奨)」と記す。推奨も承認されるまでは採用しない。

## 1. 一覧

| OQ | 論点 | 区分 | 判断案 | 影響範囲 |
|---|---|---|---|---|
| OQ-02 | reg schema の作成手段 | T | 案 (推奨): EF Core migration を Application 起動時に適用する (Stack の EF Core を reg に使う定義 app L495 と整合)。B-04 が前提 | IU-01 |
| OQ-02 | trigger 関数の配置 | T | 案: EF Core migration に SQL として含める (reg schema の migration と同じ管理単位)。案: 起動時に Npgsql で適用する | IU-05 |
| OQ-02 | App Editor Registry に items / logs を定義するか | O | 案1: 定義しない。生成は Application の trigger のみ (仕様 app L372 に忠実)。App Editor は Code / Build / Deploy に使う。案2: 定義して Build の DDL で作り、trigger は追加分のみ作る (生成主体が二重になる) | Editor 機能の使用範囲、Runtime Preview で確認できる対象、IU-05 / IU-06 |
| OQ-02 | 初期登録 (bootstrap): admin がいない段階での reg 行と enum 行、最初の admin | O | 案1: Application の起動時 seed (固定の初期 reg / enum 行と、環境変数で与える初期 admin)。案2: 初回起動時の管理者作成画面。案3: Deploy 時の SQL script (include.scripts) | IU-01 / IU-06 / IU-08、Deploy 手順 |
| OQ-03 | kind の語彙 | O | 案: UI dispatch の 7 種 (text, int, bool, date, timestamp, enum, jsonb) に uuid と float を加えた 9 種とし、text[] は jsonb または text として扱う。表記揺れ (timestamptz / timestamp_tz) は timestamp に正規化する | IU-05〜07, 15, 16, 24, 26 |
| OQ-03 | kind → PostgreSQL 型 | T | 案: text→text, int→integer, float→double precision, bool→boolean, date→date, timestamp→timestamptz, uuid→uuid, enum→text, jsonb→jsonb (kind 語彙の確定が前提) | IU-05 |
| OQ-03 | enum 列と group の対応 | O | 案: columns 要素に `enum_group` (group_tags の値) を加える。**columns の構造変更になるため O** | IU-05, 06, 15, 24, 26 |
| OQ-03 | trigger が付ける標準列 | T | 案: uuid (`gen_random_uuid()` 既定)、created_at (`now()` 既定) を常に付ける。仕様の全テーブルが uuid / created_at を持つことと整合する (在庫テーブルの created_at は OQ-18) | IU-05 |
| OQ-03 | table_registry 行の UPDATE / DELETE 時の挙動 | O | 案1: 列の追加のみ ALTER し、削除・型変更は拒否。案2: 変更不可 (新しい table として登録) | IU-05, IU-21 |
| OQ-04 | 各列の not_null / writable / searchable | O | 案: 表を Owner が記入する (候補として、pass_hash は writable=false / searchable=false、role は admin のみ変更可、uuid / created_at は writable=false) | IU-06, 07, 13, 15, 16 |
| OQ-05 | enum の値 (action, mutation / auth / items status, current_status) と group_tags の文字列 | O | 案: action = sign_in, sign_up, insert, update, delete。status = success, failure (auth / mutation)、items status = active, deleted。group_tags は仕様の語 (`user role`, `action`, `mutation status`, `auth status`, `items status`, `employees`) | IU-06, 08, 09, 15〜17 |
| OQ-05 | enum 列の保存形式 | T | 案 (推奨): enum_registry.name を text で保存する (検索と表示が registry を引かずに済む) | IU-06, 15 |
| OQ-05 | 評決者 (verdicter) のロール | O | 案1: admin。案2: 新しい role `verdicter` | IU-35 |
| OQ-06 | sign-in の id と users の列 | O | 案: users.name を id とし unique にする | IU-08, 09 |
| OQ-06 | token の送り方 | A | JwtBearer の標準どおり `Authorization: Bearer <token>` (Stack 定義 app L3) | IU-19 ほか全 private |
| OQ-06 | JWT の claims / 有効期限 / 署名鍵 | T | 案: claims = sub (user uuid), role。HS256 で鍵は環境変数 (リポジトリと seed に入れない)。有効期限は Owner が値を決める | IU-08 |
| OQ-06 | sign-in 失敗の応答と logs.auth | O | 案: 401。logs.auth に status=failure で記録する (user が特定できない場合の user 列を null とするか、を含む) | IU-08 |
| OQ-06 | sign-up の検証 | O | 案: pass と pass_confirm の一致、id の重複不可、pass の最小長は Owner が決める | IU-09 |
| OQ-06 | UI での token 保持、sign-in 後の遷移、sign_out | O | 案: token をメモリと sessionStorage に保持し、sign-in 後は search へ遷移、sign_out は token を破棄して auth へ | IU-18, IU-20 |
| OQ-07 | private API の認証 | A | private の API は JwtBearer による認証が必須 (app L546 private) | IU-10〜17 |
| OQ-07 | ロール別の権限 | O | 案: CRUD は writable に従い、users の role / pass_hash は admin のみが変更できる。admin API は role=admin のみ | IU-15〜17, 21 |
| OQ-08 | table の search kind の出所 | O | 案1: table_registry に kind 列を追加する (**reg 構造の変更**)。案2: start / end 列と searchable 列から導出する (前回の暫定方式)。案3: UI で利用者が選ぶ | IU-13, 22 |
| OQ-08 | text の一致方法 | O | 案: searchable な text 列への部分一致 (ILIKE '%text%') の OR | IU-13 |
| OQ-08 | start / end 列の識別 | O | 案: 列名 `start_date` / `end_date` の規約、または columns に役割を持たせる | IU-13, 28, 29 |
| OQ-08 | 期間重なりの境界 | T | 案: 両端を含む (start <= end_date AND end >= start_date) | IU-13 |
| OQ-08 | limit / offset の既定値 | T | 案: limit 50、上限 500、offset 0 (値は Owner が変更できる) | IU-13 |
| OQ-08 | dto join の結果の形と列名の衝突 | T | 案: join 先を `<table name>` の key の下に入れ子にする。join 先の列は searchable / search_surface で絞る (pass_hash を返さない。N-17 の再発防止) | IU-13, 14, 27 |
| OQ-09 | 論理削除の表現 | O | 案1: items は items_status の最新 status=deleted で判定し、logs は削除不可。案2: items / logs に `deleted_at` 列を標準列として持つ (trigger の標準列に追加) | IU-13, 14, 17 |
| OQ-10 | 冪等応答の table_uuid | O | 案: logs.mutations に table / table_uuid を加える (**仕様の DB 定義の変更**)。案: items は items_status から引き、logs は再実行時に再計算できないため 409 とする | IU-15〜17 |
| OQ-10 | 失敗時の mutation 記録 | O | 案: 成功時のみ記録する (transaction rollback) / 失敗も status=failure で記録する | IU-15〜17 |
| OQ-11 | items_data の column_type の型 | O | 案: text (kind 名を入れる) | IU-15, 16 |
| OQ-11 | 記録単位と値の文字列化 | T | 案: 入力された列ごとに1行。column_value は JSON の文字列表現 | IU-15, 16 |
| OQ-12 | search_surface の型 | T | 案: text[] (列名の配列。仕様の `columns[column,...]` を配列と読む) | IU-03, 11 |
| OQ-12 | group_tags の絞り込み | T | 案: いずれかのタグを含む (`&&` overlap)。query は `group_tags=a&group_tags=b` | IU-12 |
| OQ-13 | admin の reg 更新 API | O | 案: `POST / PATCH / DELETE /api/registry/{tables\|dtos\|enums}` を admin 専用で追加する (**API 定義の追加**) | IU-21 |
| OQ-13 | 「Normal top」の path | O | 案: `/search` | IU-21 |
| OQ-14 | log start / end / status 列 | O | OQ-08 の start / end 列の規約と同じ決め方にする。status は todo 用の enum group (値は Owner) | IU-28, 29 |
| OQ-14 | 表示期間の既定 | T | 案: calendar は表示中の月、todo は今日から 7 日 | IU-28, 29 |
| OQ-15 | dashboard コメントの保存と編集 | O | 案: logs に dashboard 用テーブルを登録し、admin が markdown を投稿、最新1件を表示する | IU-30 |
| OQ-15 | server notify | O | 定義が無い。範囲から外すか、方式 (SSE / polling)・対象イベントを Owner が定義する | IU-31 |
| OQ-16 | aggregate の API / UI / 生成時期 / status | O | 定義が無い。範囲から外すか、定義を追加する | IU-32 |
| OQ-17 | 在庫業務の API / UI | O | 案1: 業務ごとの API を Application に追加する (**API 定義の追加**)。案2: 汎用 CRUD のみとし、状態規則は検証しない (**仕様の在庫規則を満たさない**) | IU-33〜36 |
| OQ-17 | 仕入れ / 販売 / 整備の業務ログ | O | テーブル定義が無い。追加するか、trade_unique_item のみで記録するか | IU-33, 34 |
| OQ-17 | 「上位から」の順序 | O | 案: buying_date の古い順 (FIFO) | IU-34, 35 |
| OQ-17 | 帳簿 (current) とユニーク品の関係、個体管理品の判定 | O | 案: stock_config に個体管理の flag を追加する。個体管理品の current は buyed + reserved の件数と一致させる | IU-33〜35 |
| OQ-17 | 非整数の差分 | O | 案: 個体管理品は整数のみとし、非整数は 400 | IU-35 |
| OQ-17 | await stock → lost の承認と verification.decision の関係 | O | 案: verification の approve が承認を兼ねる / 別の承認を設ける | IU-35 |
| OQ-17 | cleanup の期間 / databank / audit archive | O | 定義が無い。範囲から外すか、定義を追加する | IU-36 |
| OQ-18 | クエリ名 `table` と `table_id` | O | 案: UI 定義 (`table_id`) を正とし、クエリ例は誤記とする | IU-23, 27 |
| OQ-18 | details の route | O | 案: `/details` | IU-23, 27 |
| OQ-18 | 在庫テーブルの index / created_at | O | 案: trigger の標準列 (OQ-03) で created_at を付け、index は付けない | IU-07 |
| OQ-19 | エラー応答の status / body | T | 案: 400 (入力不正)、401 (未認証)、403 (権限なし)、404 (対象なし)、409 (一意制約・冪等 key の競合) を ProblemDetails で返す (生成 API の §31 Request Validation と同じ形式) | IU-08〜17 |

## 2. 区分ごとの件数

| 区分 | 件数 |
|---|---|
| A 既存資料から確定可 | 2 (OQ-06 の token の送り方、OQ-07 の認証必須) |
| T 技術判断 | 14 |
| O Owner 判断 | 36 |

A の2件も、JSON Contract への反映は本整理の監査後に行う。

## 3. 再制作を始めるための最小の判断

1. Core: B-04 (依存宣言) の実装完了。これが無いと Stack を満たせない (OQ-01)。
2. Application: OQ-02 (生成主体、bootstrap)、OQ-03 (kind の語彙、enum の対応)、OQ-04 (列の flag)、OQ-05 (enum 値)、OQ-06 (認証)。これらは DB と認証の基盤であり、ほかの全単位が依存する。
3. OQ-15 / OQ-16 / OQ-17 の一部 (server notify、aggregate、cleanup) は、範囲から外すことも Owner の選択肢である。外した場合は blocked ではなく「範囲外 (Owner 決定)」として記録する。
