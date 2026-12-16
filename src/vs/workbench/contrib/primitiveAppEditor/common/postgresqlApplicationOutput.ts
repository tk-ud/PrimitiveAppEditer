/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - PostgreSQL Application Output pipeline (build.postgresql)
 *  Specification SSOT: docs/primitive-app-editor/App Editer.md (31. PostgreSQL Web Application Output)
 *--------------------------------------------------------------------------------------------*/

import { IApplicationOutput, projectApplicationOutput } from './applicationOutput.js';
import { IBuildAuthoringData } from './buildValidation.js';
import { IPostgresqlProjection, postgresqlApplicationOutputProjections } from './postgresqlProjection.js';

/**
 * `Authoring Data + Build Configuration -> Build Validation -> Build Target Filter -> Application Output -> PostgreSQL Projection`.
 *
 * Kept apart from `postgresqlProjection.ts` so the PostgreSQL Physical Schema / DDL (used by the Schema Release, which
 * Build Validation loads) does not depend on Build Validation itself.
 */
export function projectPostgresqlApplicationOutput(authoring: IBuildAuthoringData, input: unknown): { readonly output: IApplicationOutput; readonly result: IPostgresqlProjection } {
	return projectApplicationOutput(authoring, input, postgresqlApplicationOutputProjections);
}
