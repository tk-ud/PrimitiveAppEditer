# GUI Verification Fixture Generator (tooling.gui-fixtures)

Generates the Working Directory fixtures and user-data-dir profiles of `docs/primitive-app-editor/GUI Debug Tool.md` §17 Verification Fixture.
It is a separate CLI from the GUI Debug Tool: the GUI Debug Tool never creates or changes a Working Directory / `project.sqlite` (§14).

```
npm ci --ignore-scripts
npm rebuild @vscode/sqlite3          # Node.js build of the native SQLite binding
node --experimental-strip-types tools/primitive-app-editor/gui-fixtures/generate.ts <fixture> <new-empty-dir> [--profile <user-data-dir>] [--profile-kind clean|invalid-template]
```

`generate.ts` compiles `fixtures.ts` together with the App Editor Services it imports from `src/` into `.build/gui-fixtures/` (repository TypeScript) and runs it there.

## Rules

- Built only through the existing Services: `openProjectDirectory` (with the same Open steps as the Workbench `ProjectOpenSession`), `RegistryService` (table / enum / relation), `RawDataService`, the `function_registry` / `renderer_registry` statements of the Function / Renderer Primitive Catalog modules (`getFunctionRegistryInsert` rejects an executor not in Code), `FunctionBindingService`, `FunctionDependencyService`, `RendererBindingService`, and `DeployTemplateFileStore` + `DeployTemplateService` for a profile. No hand-written SQL touches `project.sqlite`.
- UUIDs and timestamps are fixed (`00000000-0000-4000-8000-…`, `2026-11-01T00:00:00.000Z`, Editor DDL `applied_at` included); a Service that tries to generate a UUID fails the run. The same input yields the same fixture.
- `<new-empty-dir>` and the `--profile` directory must not exist (an existing directory, even an empty one, a file or a symbolic link is refused with exit code 2 before anything is written). A failed generation removes what it created.
- `<dir>/fixture.manifest.json` records the fixture name, the profile kind and every fixed UUID (tables / columns / rows, enums, relations, functions, bindings, dependencies, renderers, renderer bindings) and the written files: the source to transcribe GUI Map `inputs` from, and the Fixture identity a write Checkpoint checks (§17 Per-Checkpoint Workspace).

## Fixtures

| fixture | content |
| --- | --- |
| `empty-project`, `project-open` | Working Directory initialized by `openProjectDirectory` (Editor DDL only) |
| `registry-duplicate-name` | two tables displayed as `Enemy` (label; Registry names `enemy` / `enemy_2`, since a Registry name is a unique physical-name source) with different columns, one row each |
| `seeded-project` | `player` (text / int / double / bool / date / timestamp / json / enum `job` / uuid `team`, `serial` writable=false, 3 rows), `team` (text `name` + uuid `id` join column, 2 rows), enum `job` (warrior / mage), relation player -> team, Function `Linear`, B1 (state -> player.fatigue overwrite), B2 (function_output of B1, dependency saved), renderer `Gauge` + renderer_binding (value <- player.fatigue), files `assets/image/goblin.png`, `functions/player.ts`, `scripts/setup.ts`, `config/app.json` |
| `seeded-project-pending-dependency` | `seeded-project` + B3 (function_output of B1 without function_dependency): Load / Build reject; only for `cp.function-graph.edge-edit` |
| `seeded-project-b` | one table `monster` (4 rows) |

The goblin image is written to `assets/image/` because that is the image category directory of the Working Directory layout (App Editer.md §3 Project Working Directory) that the Asset Scan discovers.

## Profiles (`--profile <user-data-dir>`)

| `--profile-kind` | content |
| --- | --- |
| `clean` (default) | an empty user-data-dir: the Editor-wide Template Registry has only the built-in Template |
| `invalid-template` | one schema-violating user Template (`fixture-invalid-template`: `ui.host_port` = `api.host_port`) written directly to the DeployTemplateFileStore location `User/globalStorage/primitive-app-editor/deploy-templates/` (§17 negative fixture exception; DeployTemplateService would never save it). DeployTemplateService lists it `Invalid` |

Start the Workbench with `--user-data-dir <user-data-dir>` to use a profile.

## Tests

```
node --experimental-strip-types --test tools/primitive-app-editor/gui-fixtures/test/generate.test.ts
```

Each fixture is generated, re-opened (Open mode) and read back through the same Services; determinism, directory refusal and the CLI process are covered. CI: `.github/workflows/gui-fixtures.yml`.
