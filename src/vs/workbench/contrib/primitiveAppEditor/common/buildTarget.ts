/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Build target names (build.validation)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. Build Configuration)
 *--------------------------------------------------------------------------------------------*/

/**
 * `build_target` / `runtime_storage_target` names, in a module without dependencies so the Build target projections
 * can be evaluated while Build Validation (which re-exports them) is still loading (Schema Release Validate imports the
 * PostgreSQL projection).
 */
export const POSTGRESQL_WEB_APPLICATION_OUTPUT = 'PostgreSQL Web Application Output';
export const POSTGRESQL_WEB_APPLICATION_RUNTIME_STORAGE = 'ASP.NET Core API + Next.js UI / PostgreSQL';
