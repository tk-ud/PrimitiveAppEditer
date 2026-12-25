# GUI Verification Fixture Generator (tooling.gui-fixtures)

Generates the Working Directory fixtures and user-data-dir profiles of `docs/primitive-app-editor/GUI Debug Tool.md` §17 Verification Fixture.
It is a separate CLI from the GUI Debug Tool: the GUI Debug Tool never creates or changes a Working Directory / `project.sqlite` (§14).

```
npm ci --ignore-scripts
npm rebuild @vscode/sqlite3          # Node.js build of the native SQLite binding
node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts <fixture> <new-empty-dir> [--profile <user-data-dir>] [--profile-kind clean|invalid-template|timezone-tokyo|invalid-github-actions-template]
node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts --plan <fixture-plan.json> <new-empty-root>
```

## Fixture Plan (`--plan`, §17 Per-Checkpoint Workspace)

The GUI Debug Tool writes the Fixture Plan of its GUI Maps (`python -m gui_debugger --fixture-plan <file>`): one entry per Checkpoint and
fixture it uses (its `preconditions.workspace` and every `{{ fixtures.<name> }}`) and the profiles. `--plan` builds all of them into
`<new-empty-root>`, which must not exist:

```text
<root>/<checkpoint id>/<fixture>             the Checkpoint's own Working Directory (fixture.manifest.json `checkpoint: <checkpoint id>`)
<root>/<checkpoint id>/<fixture>+<profile>   ... with preconditions.profile
<root>/<fixture>+<profile>.user-data         the profile user-data-dir, generated once and shared by the run
```

Every path must be exactly that layout name (a plan cannot point outside the root or list a directory twice); a malformed plan is refused
with exit code 2 before anything is written, and a failed generation removes the root. Two Checkpoints using the same fixture get two
separate directories with the same content (only `checkpoint` differs in the manifest).

`generate.ts` compiles `fixtures.ts` together with the App Editor Services it imports from `src/` into `.build/gui-fixtures/` (repository TypeScript) and runs it there.
The repository TypeScript compiler is started as `<node> node_modules/typescript/lib/tsc.js` with the running Node.js, not through the OS shell shim `node_modules/.bin/tsc` (`tsc.cmd` on Windows cannot be spawned without a shell), so the same command line works on Windows / macOS / Linux.

## Rules

- Built only through the existing Services: `openProjectDirectory` (with the same Open steps as the Workbench `ProjectOpenSession`), `RegistryService` (table / enum / relation), `RawDataService`, the `function_registry` / `renderer_registry` statements of the Function / Renderer Primitive Catalog modules (`getFunctionRegistryInsert` rejects an executor not in Code), `FunctionBindingService`, `FunctionDependencyService`, `RendererBindingService`, and `DeployTemplateFileStore` + `DeployTemplateService` and the GitHub Actions Template file store + `GitHubActionsTemplateService` for a profile. No hand-written SQL touches `project.sqlite`.
- UUIDs and timestamps are fixed (`00000000-0000-4000-8000-…`, `2026-11-01T00:00:00.000Z`, Editor DDL `applied_at` included); a Service that tries to generate a UUID fails the run. The same input yields the same fixture.
- `<new-empty-dir>` and the `--profile` directory must not exist (an existing directory, even an empty one, a file or a symbolic link is refused with exit code 2 before anything is written). A failed generation removes what it created.
- Every Function Binding a fixture creates declares `execution.contexts` explicitly through `FunctionBindingService` (App Editer.md §19 Execution Context): a Build that includes a binding without contexts is rejected ("execution context undefined"). The seeded-project bindings B1 / B2 / B3 use `[backend]` (the generated C# API), so the function_output dependency B1 -> B2 keeps B2's contexts inside B1's.
- `<dir>/fixture.manifest.json` records the fixture name, the profile kind and every fixed UUID (tables / columns / rows, enums, relations, functions, bindings and their `function_binding_contexts`, dependencies, renderers, renderer bindings) and the written files: the source to transcribe GUI Map `inputs` from, and the Fixture identity a write Checkpoint checks (§17 Per-Checkpoint Workspace).

## Fixtures

| fixture | content |
| --- | --- |
| `empty-project`, `project-open` | Working Directory initialized by `openProjectDirectory` (Editor DDL only) |
| `registry-duplicate-name` | two tables displayed as `Enemy` (label; Registry names `enemy` / `enemy_2`, since a Registry name is a unique physical-name source) with different columns, one row each |
| `seeded-project` | `player` (text / int / double / bool / date / timestamp / json / enum `job` / uuid `team`, `serial` writable=false, 3 rows), `team` (text `name` + uuid `id` join column, 2 rows), enum `job` (warrior / mage), relation player -> team, Function `Linear`, B1 (state -> player.fatigue overwrite), B2 (function_output of B1, dependency saved), renderer `Gauge` + renderer_binding (value <- player.fatigue), files `assets/image/goblin.png`, `functions/linear.ts` (a TypeScript Program of executor `Linear`; the Build does not require it, App Editer.md §31 Primitive Library Integration), `functions/player.ts`, `scripts/setup.ts`, `config/app.json`. The Load / Build / Preview normal case: passes the existing Build Validation with the built-in Deploy Template |
| `seeded-project-pending-dependency` | `seeded-project` + B3 (function_output of B1 without function_dependency): Load / Build reject; only for `cp.function-graph.edge-edit` |
| `seeded-project-b` | one table `monster` (4 rows) |
| `declared-function-project` | `empty-project` + table `item` (text `name`, 1 row) + files `functions/linear.function.json` (Function Definition Declaration of executor `Linear`, App Editer.md §30; checked by the existing Declaration Parse / Executor Resolve) and `functions/notes.ts` (a Program that is not a Declaration). `function_registry` stays empty: the generator never registers it, the Function Scan does |
| `uuid-relation-project` | `account` (text `name` / text `code`, 2 rows), `member` (uuid `user`, 1 row = account Row 1), `verification` (uuid `target`, 1 row with `target` empty, no Relation), enum `role` (admin / normal), Relation `account_ref` (label `Account Ref`): main `member.user` = the Row Identity of `account` (`{ row_identity: true }`). `tables.account.rows` of the manifest are the account Row Identities |
| `dependency-declaration-project` | `empty-project` + table `item` (text `name`, 1 row) + file `config/application.dependencies.json` (Application Dependency Declaration, App Editer.md §31): NuGet `PrimitiveAppEditor.Fixture.Declared` `1.0.0` and npm `dependencies` `primitive-app-editor-fixture-declared` `1.0.0` — fixture-only names not assumed to exist in any registry, not generated dependencies, exact versions. Validated at generation by the Build declaration validator (`parseApplicationDependencyDeclaration` against the generated dependency set); no existence check, no restore |
| `registry-import-project` | `empty-project` + files `config/registry-import.json` (Registry JSON Import file, App Editer.md §6: format `primitive-app-editor.registry` version 1; enum `priority` (low / high), table `task` (items; `title` text / `priority` enum `priority` / `owner` uuid), table `owner` (items; `name` text), relation `task_owner` (main `task.owner` = the Row Identity of `owner`, inner); every referenced entry / column has a fixed uuid `00000000-0000-4000-8000-000000000f..`) and `config/registry-import-invalid.json` (a valid enum `severity` + table `issue` whose `table_registry[0].columns[1].name` is `Bad Name`). Both are checked at generation by the Import format validator (`readRegistryJsonImportFile`); nothing is imported, the Registry stays empty |
| `runtime-readonly-column-project` | `empty-project` + enum `ticket_status` (open / closed) + table `ticket` (items, label `Ticket`; `title` text, `status` enum `ticket_status`, `opened_on` date, all not_null; `status` / `opened_on` writable=false: read-only at Runtime, editable in Authoring, App Editer.md §8 Writable). No Raw Data Row: the Checkpoint adds it |
| `null-target-overwrite-project` | `empty-project` + table `employee` (items, label `Employee`; `name` text not_null, `kana` text, `score` double, `active` bool), 1 row with only `name` set (the others null) + Functions `Set Kana` (text) / `Set Score` (double) / `Set Active` (bool) of executor Set, each with a tick Function Binding that writes a constant to that row with `overwrite`: `kana` <- `Seed Employee`, `score` <- 2.5, `active` <- true (contexts `backend`). The Preview frame commits (App Editer.md §21 Null Base State) |
| `null-target-overlay-project` | The same table and row (same UUIDs) + Function `Set Score` and one tick Function Binding `score` <- 2.5 with `overlay`: the negative case, the Preview frame is rejected. Used for Preview only |
| `required-bool-project` | `empty-project` + table `task` (items, label `Task`; `title` text, `done` bool, both not_null). No Raw Data Row: the Checkpoint adds it |

The goblin image is written to `assets/image/` because that is the image category directory of the Working Directory layout (App Editer.md §3 Project Working Directory) that the Asset Scan discovers.

## Profiles (`--profile <user-data-dir>`)

| `--profile-kind` | content |
| --- | --- |
| `clean` (default) | an empty user-data-dir: the Editor-wide Template Registry has only the built-in Template |
| `invalid-template` | one schema-violating user Template (`fixture-invalid-template`: `ui.host_port` = `api.host_port`) written directly to the DeployTemplateFileStore location `User/globalStorage/primitive-app-editor/deploy-templates/` (§17 negative fixture exception; DeployTemplateService would never save it). DeployTemplateService lists it `Invalid` |
| `timezone-tokyo` | `clean` + `User/settings.json` with the display time zone `"primitiveAppEditor.timestamp.timeZone": "Asia/Tokyo"` (Editor UI.md §6 Date / Timestamp Input); recorded as `profile.settings` in the manifest. Add the Workbench launch settings of §17 (`files.simpleDialog.enable`, `window.dialogStyle`) to this same file when the run needs them |

| `invalid-github-actions-template` | `clean` + one schema-violating user GitHub Actions Template (`fixture-invalid-github-actions-template`: the built-in Directory Tree Projection Workflow without its top-level `permissions`) written directly to the GitHub Actions Template store `User/globalStorage/primitive-app-editor/github-actions-templates/` (GitHub Actions Template.md §4; §17 negative fixture exception, GitHubActionsTemplateService would never save it). GitHubActionsTemplateService lists it `Invalid` at `github_actions_template.workflow.permissions`; recorded as `profile.github_actions_template_store` / `profile.github_actions_templates` in the manifest. The Deploy Template Registry stays empty |

Start the Workbench with `--user-data-dir <user-data-dir>` to use a profile.

## Tests

```
node --experimental-strip-types --test tools/primitive-app-editor/gui-fixtures/test/generate.test.ts
```

Each fixture is generated, re-opened (Open mode) and read back through the same Services, and validated by the existing Build Validation (Build Export Surface model with the built-in Deploy Template selected; `seeded-project` is valid, and stays valid without `functions/linear.ts` because Core Primitives resolve from the Primitive Library); determinism, directory refusal, the shell-less TypeScript compiler start and the CLI process are covered. CI: `.github/workflows/gui-fixtures.yml` (ubuntu / windows / macos).
