import { existsSync, readdirSync, type Dirent } from 'node:fs';
import { posix } from 'node:path';
import { listCandidateFiles } from './code-search';
import { runGitAsync } from './git-async';
import { parsePorcelainStatus, type GitFileStatus } from './git-status';
import { ApiError } from './http';
import { resolveSafePath } from './paths';

export type IdeTree = {
	root: string;
	isGitRepository: boolean;
	files: string[];
	directories: string[];
	ignoredFiles: string[];
	ignoredDirectories: string[];
	missing: string[];
	statuses: Record<string, GitFileStatus>;
	sourceNote: string | null;
};

export type IdeDirectoryListing = {
	path: string;
	files: string[];
	directories: string[];
	truncated: boolean;
};

const treeTimeoutMilliseconds = 20_000;
const maximumListedChildren = 5000;
const treeOperation = 'building the IDE file tree';

const splitNullSeparated = (stdout: string): string[] => stdout.split('\0').filter(Boolean);

const byName = (first: string, second: string): number =>
	first.localeCompare(second, undefined, { sensitivity: 'base' });

const ancestorsOf = (path: string): string[] => {
	const parts = path.split('/');
	const ancestors: string[] = [];
	for (let depth = 1; depth < parts.length; depth += 1) {
		ancestors.push(parts.slice(0, depth).join('/'));
	}
	return ancestors;
};

const directoriesContaining = (paths: Iterable<string>): Set<string> => {
	const directories = new Set<string>();
	for (const path of paths) {
		for (const ancestor of ancestorsOf(path)) {
			directories.add(ancestor);
		}
	}
	return directories;
};

const withoutPrefix = (path: string | null, prefix: string): string | null =>
	path !== null && path.startsWith(prefix) ? path.slice(prefix.length) : path;

const scopeToProject = (
	statuses: Map<string, GitFileStatus>,
	prefix: string
): Map<string, GitFileStatus> => {
	const scoped = new Map<string, GitFileStatus>();
	if (!prefix) {
		return statuses;
	}
	for (const [path, status] of statuses) {
		if (path.startsWith(prefix)) {
			scoped.set(path.slice(prefix.length), {
				...status,
				originalPath: withoutPrefix(status.originalPath, prefix)
			});
		}
	}
	return scoped;
};

const pathsWhere = (
	statuses: Map<string, GitFileStatus>,
	predicate: (status: GitFileStatus) => boolean
): string[] => [...statuses].filter(([, status]) => predicate(status)).map(([path]) => path);

const directoryEntries = (stdout: string): string[] =>
	splitNullSeparated(stdout)
		.filter((entry) => entry.endsWith('/'))
		.map((entry) => entry.slice(0, -1));

const fallbackTree = (root: string, reason: string): IdeTree => {
	const candidates = listCandidateFiles(root);
	return {
		root,
		isGitRepository: false,
		files: [...candidates.paths].sort(byName),
		directories: [...directoriesContaining(candidates.paths)].sort(byName),
		ignoredFiles: [],
		ignoredDirectories: [],
		missing: [],
		statuses: {},
		sourceNote: candidates.sourceNote ?? reason
	};
};

export const buildIdeTree = async (root: string): Promise<IdeTree> => {
	const git = (args: string[]) => runGitAsync(args, root, treeOperation, treeTimeoutMilliseconds);
	const [prefixOutcome, trackedOutcome, statusOutcome, ignoredOutcome, untrackedOutcome] =
		await Promise.all([
			git(['rev-parse', '--show-prefix']),
			git(['ls-files', '--cached', '-z']),
			git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.']),
			git(['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z']),
			git(['ls-files', '--others', '--exclude-standard', '--directory', '-z'])
		]);
	const gitFailure =
		prefixOutcome.failure ?? trackedOutcome.failure ?? statusOutcome.failure ?? null;
	if (gitFailure !== null) {
		return fallbackTree(root, gitFailure);
	}
	const statuses = scopeToProject(
		parsePorcelainStatus(statusOutcome.stdout),
		prefixOutcome.stdout.trim()
	);
	const untracked = pathsWhere(statuses, (status) => status.unstaged === 'untracked');
	const missing = pathsWhere(
		statuses,
		(status) => status.staged === 'deleted' || status.unstaged === 'deleted'
	).filter((path) => !existsSync(resolveSafePath(root, path)));
	const missingSet = new Set(missing);
	const files = [...new Set([...splitNullSeparated(trackedOutcome.stdout), ...untracked])]
		.filter((path) => !missingSet.has(path))
		.sort(byName);
	const ignoredEntries =
		ignoredOutcome.failure === null ? splitNullSeparated(ignoredOutcome.stdout) : [];
	const ignoredDirectories = directoryEntries(ignoredOutcome.stdout).sort(byName);
	const ignoredFiles = ignoredEntries.filter((entry) => !entry.endsWith('/')).sort(byName);
	const directories = directoriesContaining([
		...files,
		...missing,
		...ignoredFiles,
		...ignoredDirectories
	]);
	const emptyDirectories =
		untrackedOutcome.failure === null
			? directoryEntries(untrackedOutcome.stdout).filter((directory) => !directories.has(directory))
			: [];
	for (const directory of emptyDirectories) {
		directories.add(directory);
		for (const ancestor of ancestorsOf(directory)) {
			directories.add(ancestor);
		}
	}
	return {
		root,
		isGitRepository: true,
		files,
		directories: [...directories].sort(byName),
		ignoredFiles,
		ignoredDirectories: ignoredOutcome.failure === null ? ignoredDirectories : [],
		missing: missing.sort(byName),
		statuses: Object.fromEntries(statuses),
		sourceNote: ignoredOutcome.failure
	};
};

export const listDirectoryChildren = (
	root: string,
	relativeDirectory: string
): IdeDirectoryListing => {
	const absoluteDirectory = resolveSafePath(root, relativeDirectory);
	const files: string[] = [];
	const directories: string[] = [];
	let entries: Dirent[];
	try {
		entries = readdirSync(absoluteDirectory, { withFileTypes: true });
	} catch (caught) {
		const error = new ApiError(
			`listing folder "${relativeDirectory}" in ${root}: ${caught instanceof Error ? caught.message : String(caught)}`,
			404
		);
		error.cause = caught;
		throw error;
	}
	for (const entry of entries.slice(0, maximumListedChildren)) {
		const childPath = posix.join(relativeDirectory, entry.name);
		if (entry.isDirectory()) {
			directories.push(childPath);
		} else {
			files.push(childPath);
		}
	}
	return {
		path: relativeDirectory,
		files: files.sort(byName),
		directories: directories.sort(byName),
		truncated: entries.length > maximumListedChildren
	};
};
