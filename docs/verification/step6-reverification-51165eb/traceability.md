# Traceability (generated from contract/*.json by tests/contract_test.py --write-traceability)

## Requirement -> unit -> test case

| Requirement | Source | Unit | Unit status | Implementability | Test cases | Open questions |
|---|---|---|---|---|---|---|
| REQ-STK-01 | app L2-2 | IU-01 reg schema creation and bootstrap | pending_owner_decision | blocked (OQ-01) | - | OQ-01, OQ-02 |
| REQ-STK-02 | app L3-3 | IU-08 POST /api/auth/sign-in | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-06, OQ-19 |
| REQ-STK-03 | app L3-3 | IU-02 reg.table_registry EF Core entity | issued | blocked (OQ-01) | TC-02-01, TC-02-02, TC-02-03 | - |
| REQ-STK-03 | app L3-3 | IU-03 reg.dto_registry EF Core entity | pending_owner_decision | blocked (OQ-01) | - | OQ-12 |
| REQ-STK-03 | app L3-3 | IU-04 reg.enum_registry EF Core entity | issued | blocked (OQ-01) | TC-04-01, TC-04-02 | - |
| REQ-STK-03 | app L3-3 | IU-10 GET /api/registry/tables | issued | blocked (OQ-01) | TC-10-01, TC-10-02, TC-10-03, TC-10-04, TC-10-05 | - |
| REQ-STK-04 | app L3-3 | IU-08 POST /api/auth/sign-in | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-06, OQ-19 |
| REQ-STK-04 | app L3-3 | IU-09 POST /api/auth/sign-up | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-06, OQ-19 |
| REQ-STK-05 | app L3-3 | IU-08 POST /api/auth/sign-in | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-06, OQ-19 |
| REQ-STK-05 | app L3-3 | IU-10 GET /api/registry/tables | issued | blocked (OQ-01) | TC-10-01, TC-10-02, TC-10-03, TC-10-04, TC-10-05 | - |
| REQ-STK-06 | app L4-4 | IU-18 Public auth page (sign_in / sign_up / new_account toggle) | pending_owner_decision | blocked (OQ-01) | - | OQ-06 |
| REQ-STK-06 | app L4-4 | IU-19 Private on_mount registry load | issued | blocked (OQ-01) | TC-19-01, TC-19-02 | - |
| REQ-STK-07 | app L15-15 | IU-18 Public auth page (sign_in / sign_up / new_account toggle) | pending_owner_decision | blocked (OQ-01) | - | OQ-06 |
| REQ-STK-07 | app L15-15 | IU-25 Card delete with confirm dialog | issued | blocked (OQ-01) | TC-25-01, TC-25-02, TC-25-03, TC-25-04 | - |
| REQ-STK-08 | app L16-16 | IU-18 Public auth page (sign_in / sign_up / new_account toggle) | pending_owner_decision | blocked (OQ-01) | - | OQ-06 |
| REQ-STK-09 | app L495-496 | IU-01 reg schema creation and bootstrap | pending_owner_decision | blocked (OQ-01) | - | OQ-01, OQ-02 |
| REQ-STK-09 | app L495-496 | IU-02 reg.table_registry EF Core entity | issued | blocked (OQ-01) | TC-02-01, TC-02-02, TC-02-03 | - |
| REQ-STK-09 | app L495-496 | IU-03 reg.dto_registry EF Core entity | pending_owner_decision | blocked (OQ-01) | - | OQ-12 |
| REQ-STK-09 | app L495-496 | IU-04 reg.enum_registry EF Core entity | issued | blocked (OQ-01) | TC-04-01, TC-04-02 | - |
| REQ-STK-09 | app L495-496 | IU-10 GET /api/registry/tables | issued | blocked (OQ-01) | TC-10-01, TC-10-02, TC-10-03, TC-10-04, TC-10-05 | - |
| REQ-STK-09 | app L495-496 | IU-13 GET /api/crud/search | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-09, OQ-19 |
| REQ-FEA-01 | app L6-6 | IU-13 GET /api/crud/search | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-09, OQ-19 |
| REQ-FEA-01 | app L6-6 | IU-14 GET /api/crud/{id} | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-09, OQ-19 |
| REQ-FEA-01 | app L6-6 | IU-15 POST /api/crud | pending_owner_decision | blocked (OQ-01) | - | OQ-03, OQ-05, OQ-07, OQ-10, OQ-11, OQ-19 |
| REQ-FEA-01 | app L6-6 | IU-16 PATCH /api/crud/{id} | pending_owner_decision | blocked (OQ-01) | - | OQ-03, OQ-05, OQ-07, OQ-10, OQ-11, OQ-19 |
| REQ-FEA-01 | app L6-6 | IU-17 DELETE /api/crud/{id} | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-07, OQ-09, OQ-10, OQ-19 |
| REQ-FEA-01 | app L6-6 | IU-32 Aggregate | pending_owner_decision | blocked (OQ-01) | - | OQ-16 |
| REQ-FEA-02 | app L7-7 | IU-28 Calendar | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-14 |
| REQ-FEA-03 | app L8-8 | IU-29 Todo | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-14 |
| REQ-FEA-04 | app L9-9 | IU-31 Server notify | pending_owner_decision | blocked (OQ-01) | - | OQ-15 |
| REQ-FEA-05 | app L10-10 | IU-30 Dashboard admin message | pending_owner_decision | blocked (OQ-01) | - | OQ-15 |
| REQ-UI-00 | app L13-14 | IU-19 Private on_mount registry load | issued | blocked (OQ-01) | TC-19-01, TC-19-02 | - |
| REQ-UI-00 | app L13-14 | IU-22 Target toggle and search UI | pending_owner_decision | blocked (OQ-01) | - | OQ-08 |
| REQ-UI-00 | app L13-14 | IU-24 Data tree and inline edit | pending_owner_decision | blocked (OQ-01) | - | OQ-03 |
| REQ-UI-00 | app L13-14 | IU-26 Add modal | pending_owner_decision | blocked (OQ-01) | - | OQ-03 |
| REQ-UI-AUTH-01 | app L24-33 | IU-18 Public auth page (sign_in / sign_up / new_account toggle) | pending_owner_decision | blocked (OQ-01) | - | OQ-06 |
| REQ-UI-AUTH-02 | app L35-46 | IU-18 Public auth page (sign_in / sign_up / new_account toggle) | pending_owner_decision | blocked (OQ-01) | - | OQ-06 |
| REQ-UI-AUTH-03 | app L48-50 | IU-18 Public auth page (sign_in / sign_up / new_account toggle) | pending_owner_decision | blocked (OQ-01) | - | OQ-06 |
| REQ-UI-MNT-01 | app L54-62 | IU-19 Private on_mount registry load | issued | blocked (OQ-01) | TC-19-01, TC-19-02 | - |
| REQ-UI-ADM-01 | app L64-67 | IU-21 Admin reg CRUD + search | pending_owner_decision | blocked (OQ-01) | - | OQ-07, OQ-13 |
| REQ-UI-HDR-01 | app L68-74 | IU-20 Header navigation | pending_owner_decision | blocked (OQ-01) | - | OQ-06, OQ-18 |
| REQ-UI-DSH-01 | app L77-80 | IU-30 Dashboard admin message | pending_owner_decision | blocked (OQ-01) | - | OQ-15 |
| REQ-UI-CSA-01 | app L84-99 | IU-22 Target toggle and search UI | pending_owner_decision | blocked (OQ-01) | - | OQ-08 |
| REQ-UI-CSA-02 | app L104-119 | IU-22 Target toggle and search UI | pending_owner_decision | blocked (OQ-01) | - | OQ-08 |
| REQ-UI-CSA-03 | app L122-134 | IU-22 Target toggle and search UI | pending_owner_decision | blocked (OQ-01) | - | OQ-08 |
| REQ-UI-CSA-04 | app L137-155 | IU-22 Target toggle and search UI | pending_owner_decision | blocked (OQ-01) | - | OQ-08 |
| REQ-UI-CSA-05 | app L158-172 | IU-23 Card list and details link | pending_owner_decision | blocked (OQ-01) | - | OQ-18 |
| REQ-UI-CSA-06 | app L174-176 | IU-23 Card list and details link | pending_owner_decision | blocked (OQ-01) | - | OQ-18 |
| REQ-UI-CSA-07 | app L178-190 | IU-25 Card delete with confirm dialog | issued | blocked (OQ-01) | TC-25-01, TC-25-02, TC-25-03, TC-25-04 | - |
| REQ-UI-CSA-08 | app L193-223 | IU-24 Data tree and inline edit | pending_owner_decision | blocked (OQ-01) | - | OQ-03 |
| REQ-UI-CSA-09 | app L225-226 | IU-24 Data tree and inline edit | pending_owner_decision | blocked (OQ-01) | - | OQ-03 |
| REQ-UI-CSA-10 | app L229-268 | IU-26 Add modal | pending_owner_decision | blocked (OQ-01) | - | OQ-03 |
| REQ-UI-DET-01 | app L271-289 | IU-27 Details page | pending_owner_decision | blocked (OQ-01) | - | OQ-18 |
| REQ-UI-CAL-01 | app L292-321 | IU-28 Calendar | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-14 |
| REQ-UI-TODO-01 | app L324-366 | IU-29 Todo | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-14 |
| REQ-UI-QEX-01 | app L368-369 | IU-27 Details page | pending_owner_decision | blocked (OQ-01) | - | OQ-18 |
| REQ-DB-00 | app L372-374 | IU-01 reg schema creation and bootstrap | pending_owner_decision | blocked (OQ-01) | - | OQ-01, OQ-02 |
| REQ-DB-00 | app L372-374 | IU-05 items / logs generation by function trigger | pending_owner_decision | blocked (OQ-01) | - | OQ-02, OQ-03 |
| REQ-DB-REG-01 | app L380-397 | IU-02 reg.table_registry EF Core entity | issued | blocked (OQ-01) | TC-02-01, TC-02-02, TC-02-03 | - |
| REQ-DB-REG-02 | app L399-411 | IU-03 reg.dto_registry EF Core entity | pending_owner_decision | blocked (OQ-01) | - | OQ-12 |
| REQ-DB-REG-03 | app L413-418 | IU-04 reg.enum_registry EF Core entity | issued | blocked (OQ-01) | TC-04-01, TC-04-02 | - |
| REQ-DB-IT-01 | app L421-428 | IU-06 Registration of users, employees, mutations, auth, items_status, items_data, aggregated | pending_owner_decision | blocked (OQ-01) | - | OQ-02, OQ-03, OQ-04, OQ-05, OQ-11 |
| REQ-DB-IT-02 | app L430-438 | IU-06 Registration of users, employees, mutations, auth, items_status, items_data, aggregated | pending_owner_decision | blocked (OQ-01) | - | OQ-02, OQ-03, OQ-04, OQ-05, OQ-11 |
| REQ-DB-LG-01 | app L441-447 | IU-06 Registration of users, employees, mutations, auth, items_status, items_data, aggregated | pending_owner_decision | blocked (OQ-01) | - | OQ-02, OQ-03, OQ-04, OQ-05, OQ-11 |
| REQ-DB-LG-02 | app L449-454 | IU-06 Registration of users, employees, mutations, auth, items_status, items_data, aggregated | pending_owner_decision | blocked (OQ-01) | - | OQ-02, OQ-03, OQ-04, OQ-05, OQ-11 |
| REQ-DB-LG-03 | app L456-463 | IU-06 Registration of users, employees, mutations, auth, items_status, items_data, aggregated | pending_owner_decision | blocked (OQ-01) | - | OQ-02, OQ-03, OQ-04, OQ-05, OQ-11 |
| REQ-DB-LG-04 | app L465-473 | IU-06 Registration of users, employees, mutations, auth, items_status, items_data, aggregated | pending_owner_decision | blocked (OQ-01) | - | OQ-02, OQ-03, OQ-04, OQ-05, OQ-11 |
| REQ-DB-LG-05 | app L474-490 | IU-06 Registration of users, employees, mutations, auth, items_status, items_data, aggregated | pending_owner_decision | blocked (OQ-01) | - | OQ-02, OQ-03, OQ-04, OQ-05, OQ-11 |
| REQ-DB-LG-05 | app L474-490 | IU-32 Aggregate | pending_owner_decision | blocked (OQ-01) | - | OQ-16 |
| REQ-API-00 | app L499-499 | IU-08 POST /api/auth/sign-in | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-06, OQ-19 |
| REQ-API-00 | app L499-499 | IU-09 POST /api/auth/sign-up | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-06, OQ-19 |
| REQ-API-00 | app L499-499 | IU-10 GET /api/registry/tables | issued | blocked (OQ-01) | TC-10-01, TC-10-02, TC-10-03, TC-10-04, TC-10-05 | - |
| REQ-API-AUTH-01 | app L503-522 | IU-08 POST /api/auth/sign-in | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-06, OQ-19 |
| REQ-API-AUTH-02 | app L524-543 | IU-09 POST /api/auth/sign-up | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-06, OQ-19 |
| REQ-API-REG-01 | app L548-559 | IU-10 GET /api/registry/tables | issued | blocked (OQ-01) | TC-10-01, TC-10-02, TC-10-03, TC-10-04, TC-10-05 | - |
| REQ-API-REG-02 | app L562-574 | IU-11 GET /api/registry/dtos | pending_owner_decision | blocked (OQ-01) | - | OQ-12 |
| REQ-API-REG-03 | app L577-588 | IU-12 GET /api/registry/enums | pending_owner_decision | blocked (OQ-01) | - | OQ-12 |
| REQ-API-CRUD-01 | app L592-631 | IU-13 GET /api/crud/search | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-09, OQ-19 |
| REQ-API-CRUD-02 | app L634-660 | IU-14 GET /api/crud/{id} | pending_owner_decision | blocked (OQ-01) | - | OQ-08, OQ-09, OQ-19 |
| REQ-API-CRUD-03 | app L663-704 | IU-15 POST /api/crud | pending_owner_decision | blocked (OQ-01) | - | OQ-03, OQ-05, OQ-07, OQ-10, OQ-11, OQ-19 |
| REQ-API-CRUD-04 | app L707-747 | IU-16 PATCH /api/crud/{id} | pending_owner_decision | blocked (OQ-01) | - | OQ-03, OQ-05, OQ-07, OQ-10, OQ-11, OQ-19 |
| REQ-API-CRUD-05 | app L750-785 | IU-17 DELETE /api/crud/{id} | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-07, OQ-09, OQ-10, OQ-19 |
| REQ-OPS-01 | app L790-813 | IU-00 JSON contract and test process | issued | ready (-) | TC-00-01 | - |
| REQ-OPS-02 | app L815-855 | IU-00 JSON contract and test process | issued | ready (-) | TC-00-01 | - |
| REQ-INV-T-01 | inv L3-3 | IU-07 Registration of stock_config, stocks_verification, trade_unique_item | pending_owner_decision | blocked (OQ-01) | - | OQ-03, OQ-04, OQ-18 |
| REQ-INV-T-02 | inv L5-18 | IU-07 Registration of stock_config, stocks_verification, trade_unique_item | pending_owner_decision | blocked (OQ-01) | - | OQ-03, OQ-04, OQ-18 |
| REQ-INV-T-03 | inv L20-28 | IU-07 Registration of stock_config, stocks_verification, trade_unique_item | pending_owner_decision | blocked (OQ-01) | - | OQ-03, OQ-04, OQ-18 |
| REQ-INV-T-04 | inv L30-38 | IU-07 Registration of stock_config, stocks_verification, trade_unique_item | pending_owner_decision | blocked (OQ-01) | - | OQ-03, OQ-04, OQ-18 |
| REQ-INV-COM-01 | inv L42-47 | IU-33 Purchase and receipt | pending_owner_decision | blocked (OQ-01) | - | OQ-17 |
| REQ-INV-PUR-01 | inv L49-55 | IU-33 Purchase and receipt | pending_owner_decision | blocked (OQ-01) | - | OQ-17 |
| REQ-INV-SAL-01 | inv L57-63 | IU-34 Sale and maintenance use | pending_owner_decision | blocked (OQ-01) | - | OQ-17 |
| REQ-INV-USE-01 | inv L65-72 | IU-34 Sale and maintenance use | pending_owner_decision | blocked (OQ-01) | - | OQ-17 |
| REQ-INV-LOST-01 | inv L74-80 | IU-35 Stocktaking, approval, loss and increase | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-17 |
| REQ-INV-STK-01 | inv L84-88 | IU-35 Stocktaking, approval, loss and increase | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-17 |
| REQ-INV-STK-02 | inv L90-91 | IU-35 Stocktaking, approval, loss and increase | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-17 |
| REQ-INV-STK-03 | inv L93-99 | IU-35 Stocktaking, approval, loss and increase | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-17 |
| REQ-INV-STK-04 | inv L101-102 | IU-35 Stocktaking, approval, loss and increase | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-17 |
| REQ-INV-UNQ-01 | inv L106-109 | IU-35 Stocktaking, approval, loss and increase | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-17 |
| REQ-INV-UNQ-02 | inv L111-114 | IU-35 Stocktaking, approval, loss and increase | pending_owner_decision | blocked (OQ-01) | - | OQ-05, OQ-17 |
| REQ-INV-TUI-01 | inv L118-146 | IU-33 Purchase and receipt | pending_owner_decision | blocked (OQ-01) | - | OQ-17 |
| REQ-INV-BRG-01 | inv L150-154 | IU-34 Sale and maintenance use | pending_owner_decision | blocked (OQ-01) | - | OQ-17 |
| REQ-INV-CLN-01 | inv L158-168 | IU-36 Cleanup of terminal items | pending_owner_decision | blocked (OQ-01) | - | OQ-17 |

## Test case -> expected value

| Test case | Unit | Stage | Expected |
|---|---|---|---|
| TC-00-01 | IU-00 | json_contract | exit code 0; every check passed |
| TC-02-01 | IU-02 | build_static | An entity maps to schema 'reg', table 'table_registry', with properties for uuid, index, schema, name, columns, created_at and no other mapped column |
| TC-02-02 | IU-02 | runtime | uuid: uuid; index: integer; schema: text; name: text; columns: jsonb; created_at: timestamp with time zone; no other row |
| TC-02-03 | IU-02 | implementation_consistency | None |
| TC-04-01 | IU-04 | build_static | An entity maps to schema 'reg', table 'enum_registry', with properties for uuid, index, name, group_tags, created_at and no other mapped column |
| TC-04-02 | IU-04 | runtime | uuid: uuid; index: integer; name: text; group_tags: ARRAY (udt_name _text); created_at: timestamp with time zone; no other row |
| TC-10-01 | IU-10 | runtime | HTTP 401 from JwtBearer; the body contains no registry row |
| TC-10-02 | IU-10 | runtime | HTTP 200; data has one object per row; for each row the values of uuid, index, schema, name, columns, created_at are equal |
| TC-10-03 | IU-10 | runtime | HTTP 200; data has exactly one object whose uuid is the requested uuid |
| TC-10-04 | IU-10 | runtime | HTTP 200; data is [] |
| TC-10-05 | IU-10 | implementation_consistency | Route GET /api/registry/tables, query name table_id, requires authorization, reads through the EF Core DbContext, no SQL text for reg, no use of application.definition.json |
| TC-19-01 | IU-19 | runtime | Exactly one GET /api/registry/tables and one GET /api/registry/enums, each with Authorization: Bearer <token> |
| TC-19-02 | IU-19 | implementation_consistency | No hard-coded table or enum name; lists come from the registry responses |
| TC-25-01 | IU-25 | runtime | A confirm dialog is visible; no DELETE request |
| TC-25-02 | IU-25 | runtime | Dialog closes; no DELETE request |
| TC-25-03 | IU-25 | runtime | Exactly one DELETE /api/crud/<card uuid>; JSON body table_id equals the selected table_id and idempotency_key is a UUID |
| TC-25-04 | IU-25 | runtime | The two idempotency_key values differ |
