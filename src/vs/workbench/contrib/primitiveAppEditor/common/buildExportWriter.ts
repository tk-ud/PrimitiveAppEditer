/*---------------------------------------------------------------------------------------------
 *  Primitive App Editor - Build / Export writer (build.deploy)
 *  Specification SSOT: docs/primitive-app-editor/Deploy Configuration.md (4. UI flow step 7, 5. Scaffold rules)
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { IBuildExportPlanFile, isBuildExportApplicationCodeFile, isBuildExportAssetFile } from './buildExportConfiguration.js';
import { BUILD_OUTPUT_DIRECTORY, normalizeWorkingDirectoryPath } from './buildValidation.js';
import { BottomPanelSeverity } from './workbenchViews.js';

/**
 * The only file operations a Build / Export performs: an existence check, a write and a copy of Application
 * code from the Working Directory (the source is only read). The Editor never executes a generated file, so
 * no execution capability exists here. Paths are Working Directory relative.
 */
export interface IBuildExportFileSystem {
	exists(path: string): Promise<boolean>;
	write(path: string, content: string): Promise<void>;
	/** Writes `bytes` unmodified (an Asset Resource: the bytes the Asset Manifest hashed), replacing a previous Build's file. */
	writeBytes(path: string, bytes: Uint8Array): Promise<void>;
	/** Copies `source` (byte for byte, unmodified) to `target`, replacing a previous Build's copy. */
	copy(source: string, target: string): Promise<void>;
}

/** Build Log sink (Bottom Panel Build Log). */
export type BuildExportLog = (text: string, severity?: BottomPanelSeverity) => void;

/**
 * Writes the Build / Export plan. Every path must be under `build/`; every Scaffold file must not exist
 * yet (an existing file is never overwritten). Both are checked for the whole plan before the first write,
 * so a rejected plan writes nothing. Derived Application Output files are regenerated.
 */
export async function writeBuildExport(plan: readonly IBuildExportPlanFile[], fileSystem: IBuildExportFileSystem, log: BuildExportLog, notes: readonly string[] = []): Promise<void> {
	const targets = plan.map(file => ({ file, path: normalizeWorkingDirectoryPath(file.path) }));
	for (const { file, path } of targets) {
		if (path === undefined || !path.startsWith(`${BUILD_OUTPUT_DIRECTORY}/`)) {
			const message = localize('primitiveAppEditor.build.outsideBuild', "Refused to write outside the build directory: {0}", file.path);
			log(message, BottomPanelSeverity.Error);
			throw new Error(message);
		}
	}
	for (const { file } of targets) {
		if (!isBuildExportApplicationCodeFile(file)) {
			continue;
		}
		const source = normalizeWorkingDirectoryPath(file.source);
		if (source === undefined || source === BUILD_OUTPUT_DIRECTORY || source.startsWith(`${BUILD_OUTPUT_DIRECTORY}/`)) {
			const message = localize('primitiveAppEditor.build.invalidSource', "Application code must be copied from the Working Directory outside the build directory: {0}", file.source);
			log(message, BottomPanelSeverity.Error);
			throw new Error(message);
		}
	}
	for (const { file, path } of targets) {
		if (file.scaffold && await fileSystem.exists(path!)) {
			const message = localize('primitiveAppEditor.build.scaffoldExists', "Scaffold file already exists and is not overwritten: {0}", file.path);
			log(message, BottomPanelSeverity.Error);
			throw new Error(message);
		}
	}
	log(localize('primitiveAppEditor.build.start', "Build / Export: writing {0} files", plan.length));
	// Build notes of the Selection (31. Persistence Host: the Persistence Scope mode), reported with the written Output.
	for (const note of notes) {
		log(note, BottomPanelSeverity.Info);
	}
	for (const { file, path } of targets) {
		if (isBuildExportApplicationCodeFile(file)) {
			await fileSystem.copy(normalizeWorkingDirectoryPath(file.source)!, path!);
			log(localize('primitiveAppEditor.build.copied', "Application code: {0} -> {1}", file.source, file.path));
			continue;
		}
		if (isBuildExportAssetFile(file)) {
			await fileSystem.writeBytes(path!, file.bytes);
			log(localize('primitiveAppEditor.build.assetWritten', "Asset Resource: {0} ({1} bytes)", file.path, file.bytes.byteLength));
			continue;
		}
		await fileSystem.write(path!, file.content);
		log(file.scaffold ? localize('primitiveAppEditor.build.scaffolded', "Scaffold: {0}", file.path) : localize('primitiveAppEditor.build.wrote', "Output: {0}", file.path));
	}
	log(localize('primitiveAppEditor.build.done', "Build / Export finished. The Editor does not run the generated files."));
}
