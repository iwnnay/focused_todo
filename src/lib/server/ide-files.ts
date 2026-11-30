import {
	existsSync,
	lstatSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
	type Stats
} from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { ApiError, badRequest, forbidden, notFound } from './http';
import { resolveSafePath } from './paths';
import { hashContent } from './text-files';

export type EntryKind = 'file' | 'directory';

export type EntryChange = { path: string; kind: EntryKind };

export type EntryRename = { path: string; newPath: string; kind: EntryKind };

const errorMessage = (caught: unknown): string =>
	caught instanceof Error ? caught.message : String(caught);

const wrapFilesystemError = (message: string, caught: unknown): ApiError => {
	const error = new ApiError(`${message}: ${errorMessage(caught)}`, 500);
	error.cause = caught;
	return error;
};

const nearestExistingPath = (absolutePath: string): string => {
	let current = absolutePath;
	while (!existsSync(current)) {
		const parent = dirname(current);
		if (parent === current) {
			return current;
		}
		current = parent;
	}
	return current;
};

const isWithin = (container: string, candidate: string): boolean =>
	candidate === container || candidate.startsWith(container + sep);

const statOrNull = (absolutePath: string): Stats | null => {
	try {
		return lstatSync(absolutePath);
	} catch {
		return null;
	}
};

export const resolveWritablePath = (
	root: string,
	relativePath: string,
	operation: string
): string => {
	const resolvedRoot = resolve(root);
	const trimmedPath = relativePath.trim();
	const absolutePath = trimmedPath ? resolveSafePath(resolvedRoot, trimmedPath) : resolvedRoot;
	const segments = relative(resolvedRoot, absolutePath).split(sep);
	const realRoot = realpathSync(resolvedRoot);
	const realTarget = realpathSync(nearestExistingPath(absolutePath));
	if (!trimmedPath || absolutePath === resolvedRoot) {
		throw badRequest(`${operation}: no path inside the project was given`);
	}
	if (segments.some((segment) => segment.toLowerCase() === '.git')) {
		throw forbidden(
			`${operation}: "${relativePath}" is inside the .git folder, which the IDE never changes`
		);
	}
	if (!isWithin(realRoot, realTarget)) {
		throw forbidden(
			`${operation}: "${relativePath}" resolves through a link to "${realTarget}", ` +
				`which is outside the project root "${realRoot}"`
		);
	}
	return absolutePath;
};

export const createEntry = (options: {
	root: string;
	path: string;
	kind: EntryKind;
}): EntryChange => {
	const operation = `creating ${options.kind} "${options.path}" in ${options.root}`;
	const absolutePath = resolveWritablePath(options.root, options.path, operation);
	if (existsSync(absolutePath)) {
		throw new ApiError(`${operation}: something already exists at that path`, 409);
	}
	try {
		mkdirSync(dirname(absolutePath), { recursive: true });
		if (options.kind === 'directory') {
			mkdirSync(absolutePath);
		} else {
			writeFileSync(absolutePath, '', { flag: 'wx' });
		}
	} catch (caught) {
		throw wrapFilesystemError(operation, caught);
	}
	return { path: options.path.trim(), kind: options.kind };
};

export const renameEntry = (options: {
	root: string;
	path: string;
	newPath: string;
}): EntryRename => {
	const operation = `renaming "${options.path}" to "${options.newPath}" in ${options.root}`;
	const source = resolveWritablePath(options.root, options.path, operation);
	const target = resolveWritablePath(options.root, options.newPath, operation);
	const sourceStats = statOrNull(source);
	const caseOnly = source !== target && source.toLowerCase() === target.toLowerCase();
	const kind: EntryKind = sourceStats?.isDirectory() ? 'directory' : 'file';
	if (!sourceStats) {
		throw notFound(`${operation}: "${options.path}" does not exist`);
	}
	if (source === target) {
		throw badRequest(`${operation}: the new path is the same as the old one`);
	}
	if (isWithin(source, target)) {
		throw badRequest(`${operation}: a folder cannot be moved inside itself`);
	}
	if (!caseOnly && existsSync(target)) {
		throw new ApiError(`${operation}: something already exists at the new path`, 409);
	}
	try {
		mkdirSync(dirname(target), { recursive: true });
		if (caseOnly) {
			const temporary = `${source}.renaming-${Date.now()}`;
			renameSync(source, temporary);
			renameSync(temporary, target);
		} else {
			renameSync(source, target);
		}
	} catch (caught) {
		throw wrapFilesystemError(operation, caught);
	}
	return { path: options.path.trim(), newPath: options.newPath.trim(), kind };
};

export const deleteEntry = (options: { root: string; path: string }): EntryChange => {
	const operation = `deleting "${options.path}" in ${options.root}`;
	const absolutePath = resolveWritablePath(options.root, options.path, operation);
	const stats = statOrNull(absolutePath);
	if (!stats) {
		throw notFound(`${operation}: "${options.path}" does not exist`);
	}
	try {
		rmSync(absolutePath, { recursive: stats.isDirectory(), force: false });
	} catch (caught) {
		throw wrapFilesystemError(operation, caught);
	}
	return { path: options.path.trim(), kind: stats.isDirectory() ? 'directory' : 'file' };
};

const maximumHashedPaths = 200;

export const hashOpenFiles = (options: {
	root: string;
	paths: string[];
}): Record<string, string | null> => {
	const operation = `checking open files for changes on disk in ${options.root}`;
	const hashes: Record<string, string | null> = {};
	if (options.paths.length > maximumHashedPaths) {
		throw badRequest(
			`${operation}: ${options.paths.length} paths were sent, but at most ${maximumHashedPaths} are checked at once`
		);
	}
	for (const path of options.paths) {
		const absolutePath = resolveSafePath(options.root, path);
		try {
			hashes[path] = hashContent(readFileSync(absolutePath, 'utf-8'));
		} catch {
			hashes[path] = null;
		}
	}
	return hashes;
};
