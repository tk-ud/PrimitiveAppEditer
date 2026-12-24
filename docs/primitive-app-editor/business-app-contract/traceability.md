# Traceability — Sample Application JSON Contract

Generated from contract.json / testcases.json / decisions.json. Do not edit by hand.

## Owner decisions

| OQ | Applied in | Units |
|---|---|---|
| OQ-02 | app §2, app §2.3, app §2.5, app §2.6 | BA-02, BA-03, BA-04, BA-05 |
| OQ-03 | app §2.1, app §2.2, app §2.4 | BA-01, BA-03, BA-13 |
| OQ-04 | app §3.3, inv §1 | BA-06, BA-14, INV-01 |
| OQ-05 | app §4, inv §2 | BA-06, INV-01 |
| OQ-06 | app §5 | BA-07, BA-08, BA-09, BA-10, BA-19 |
| OQ-07 | app §6, inv §3 | BA-11, BA-15, BA-22, INV-05 |
| OQ-08 | app §10 | BA-18, BA-20 |
| OQ-09 | app §3.4 | BA-14, BA-18 |
| OQ-10 | app §8 | BA-16 |
| OQ-11 | app §9 | BA-17, BA-21 |
| OQ-12 | app §2.3, app §7.3, app §10.3, app §10.4 | BA-02, BA-12, BA-20, BA-22 |
| OQ-13 | app §7.4 | BA-13, BA-22 |
| OQ-14 | app §12 | BA-02, BA-23 |
| OQ-15 | app §13 | BA-24, BA-25, INV-05 |
| OQ-16 | app §14 | BA-26, BA-27 |
| OQ-17 | inv §4, inv §5, inv §6, inv §7 | INV-01, INV-02, INV-03, INV-04, INV-05, INV-06, INV-07, INV-08 |
| OQ-18 | app §1 | BA-00, BA-06, BA-21, BA-29 |
| OQ-19 | app §15, inv §9 | BA-20, BA-28, INV-08 |
| PR264-D1 | inv §5.4, inv §10 | INV-07, INV-08 |
| PR264-D2 | inv §6.2 | INV-05 |
| PR264-D3 | app §16, App Editer.md §6 Registry JSON Import | BA-06 |
| PR264-D4 | app §16, App Editer.md §31 Application Definition Registry Projection | BA-02 |
| PR264-D5 | app §16, App Editer.md §6 Registry Validate | BA-13 |
| ISSUE390-F01 | app §2.7 | BA-04 |
| ISSUE390-F02 | app §2.4, App Editer.md §31 PostgreSQL DDL | BA-03 |
| ISSUE390-F03 | app §2.4, app §2.5, app §7.4, app §16, App Editer.md §31 PostgreSQL Schema Migration | BA-03, BA-04 |
| ISSUE390-F04 | app §8.1, app §9.2 | BA-16, BA-17 |

## Units

| Unit | Title | Requirements | Test cases | Blocked by |
|---|---|---|---|---|
| BA-00 | JSON contract and test process | R-001, R-082, R-088, R-089 | 3 | - |
| BA-01 | reg schema (EF Core) | R-004, R-005, R-003 | 2 | - |
| BA-02 | Application Registry Metadata and Definition registry input | R-006, R-007, R-081, R-090, R-091, R-092, R-093, R-094 | 6 | - |
| BA-03 | Physical schema trigger | R-008, R-009, R-010, R-002, R-139, R-140, R-141 | 7 | - |
| BA-04 | Deploy (first / redeploy) | R-011, R-012, R-013, R-014, R-015, R-016, R-095, R-142, R-143, R-144, R-145, R-146 | 14 | CORE-F03 |
| BA-05 | Initial admin bootstrap | R-017, R-018 | 4 | - |
| BA-06 | Editor Registry definition of the Application tables | R-019, R-020, R-023, R-024, R-025, R-075, R-074 | 3 | - |
| BA-07 | Sign in / sign up / me | R-026, R-027, R-033, R-083 | 5 | - |
| BA-08 | JWT and signing key | R-028, R-035 | 3 | - |
| BA-09 | Refresh token, rotation, session restore, sign out | R-029, R-031, R-032, R-034 | 4 | - |
| BA-10 | Cookie, CSRF and CORS | R-030, R-036 | 4 | - |
| BA-11 | Authorization policies | R-037, R-038, R-039, R-047 | 4 | - |
| BA-12 | Registry read API | R-040, R-041 | 3 | - |
| BA-13 | Registry admin API | R-042, R-043, R-044 | 5 | - |
| BA-14 | Generic CRUD (details / insert / update / delete) | R-045, R-046, R-021 | 5 | - |
| BA-15 | User management API | R-038, R-047 | 3 | - |
| BA-16 | Mutation and idempotency | R-048, R-049, R-050, R-051, R-052, R-084, R-085, R-086, R-087, R-147 | 10 | - |
| BA-17 | History, state reconstruction and restore | R-053, R-054, R-055, R-148 | 5 | - |
| BA-18 | Search API | R-056, R-057, R-058, R-059, R-060, R-022 | 5 | - |
| BA-19 | UI: auth and session | R-030, R-034, R-078 | 2 | - |
| BA-20 | UI: search, card list, add, edit, delete | R-062, R-079, R-080, R-061 | 3 | - |
| BA-21 | UI: details, history and restore | R-076, R-055 | 1 | - |
| BA-22 | UI: admin | R-042, R-038 | 2 | - |
| BA-23 | Calendar / Todo | R-063 | 2 | - |
| BA-24 | Dashboard | R-064 | 2 | - |
| BA-25 | Server Notify | R-065, R-066 | 2 | - |
| BA-26 | Aggregate engine and API | R-067, R-068, R-069 | 3 | - |
| BA-27 | Aggregate status transitions | R-070 | 3 | - |
| BA-28 | Error responses | R-071, R-072, R-073 | 2 | - |
| BA-29 | Dependency declaration of the stack | R-077 | 1 | - |
| INV-01 | Inventory Registry tables and enums | R-121, R-124, R-104 | 3 | - |
| INV-02 | Products and tracking mode | R-108, R-109, R-110 | 2 | - |
| INV-03 | Purchase and receipt | R-101, R-102, R-103, R-122, R-123 | 3 | - |
| INV-04 | Sale and maintenance use | R-105, R-106, R-107 | 3 | - |
| INV-05 | Stocktaking request and decision | R-111, R-112, R-113, R-114, R-115, R-116, R-125, R-131, R-132, R-133, R-134, R-135, R-136 | 8 | - |
| INV-06 | Cleanup | R-117, R-118, R-119, R-120, R-126 | 2 | - |
| INV-07 | Reserve / release | R-127, R-128, R-129, R-130, R-138 | 6 | - |
| INV-08 | Inventory UI | R-137 | 3 | - |

## Prerequisites (Core)

| ID | Kind | Ref | State | Reason |
|---|---|---|---|---|
| CORE-B04 | core_bundle | build.application-dependency-declaration | implemented | NuGet / npm dependencies of the stack (EF Core, bcrypt, JwtBearer, MUI, tailwind) |
| CORE-B05 | core_bundle | build.application-auth-extension-contract | implemented | authentication / authorization extension, FallbackPolicy on generated endpoints, CORS -> auth order |
| CORE-G2 | core_bundle | build.application-definition-registry-projection | implemented | application.definition.json registry key (App Editer.md §31 Application Definition Registry Projection) needed to project reg |
| CORE-F03 | core_bundle | build.application-migration-check | not started | Application Migration Check (App Editer.md §31) needed to detect runtime conflicts before the Migration Runner changes the database |

## Test cases by stage

| Stage | Count |
|---|---|
| acceptance | 46 |
| build_static | 3 |
| implementation_consistency | 5 |
| json_contract | 5 |
| runtime | 89 |
