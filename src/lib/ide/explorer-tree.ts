import type { GitFileStatus } from '$lib/server/git-status';
import type { IdeDirectoryListing, IdeTree } from '$lib/server/ide-tree';

export type ExplorerNodeKind = 'file' | 'directory';

export type ExplorerChild = {
	path: string;
	name: string;
	kind: ExplorerNodeKind;
	ignored: boolean;
	missing: boolean;
};

export type ExplorerRow = ExplorerChild & { depth: number; expanded: boolean };

export type ExplorerTreeInput = Pick<
	IdeTree,
	'files' | 'directories' | 'ignoredFiles' | 'ignoredDirectories' | 'missing'
>;

export type ExplorerChildren = Map<string, ExplorerChild[]>;

export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export const parentOf = (path: string): string => {
	const separatorIndex = path.lastIndexOf('/');
	return separatorIndex === -1 ? '' : path.slice(0, separatorIndex);
};

export const ancestorsOf = (path: string): string[] => {
	const ancestors: string[] = [];
	let current = parentOf(path);
	while (current) {
		ancestors.unshift(current);
		current = parentOf(current);
	}
	return ancestors;
};

export const isWithinPath = (container: string, candidate: string): boolean =>
	candidate === container || candidate.startsWith(`${container}/`);

const compareChildren = (first: ExplorerChild, second: ExplorerChild): number => {
	if (first.kind !== second.kind) {
		return first.kind === 'directory' ? -1 : 1;
	}
	return first.name.localeCompare(second.name, undefined, { sensitivity: 'base' });
};

export const buildChildren = (
	tree: ExplorerTreeInput,
	loadedListings: Iterable<IdeDirectoryListing>
): ExplorerChildren => {
	const children: ExplorerChildren = new Map();
	const seen = new Set<string>();
	const add = (
		path: string,
		kind: ExplorerNodeKind,
		flags: { ignored: boolean; missing: boolean }
	) => {
		const parent = parentOf(path);
		const siblings = children.get(parent) ?? [];
		if (seen.has(path)) {
			return;
		}
		seen.add(path);
		siblings.push({ path, name: nameOf(path), kind, ...flags });
		children.set(parent, siblings);
	};
	for (const path of tree.directories) {
		add(path, 'directory', { ignored: false, missing: false });
	}
	for (const path of tree.files) {
		add(path, 'file', { ignored: false, missing: false });
	}
	for (const path of tree.missing) {
		add(path, 'file', { ignored: false, missing: true });
	}
	for (const path of tree.ignoredDirectories) {
		add(path, 'directory', { ignored: true, missing: false });
	}
	for (const path of tree.ignoredFiles) {
		add(path, 'file', { ignored: true, missing: false });
	}
	for (const listing of loadedListings) {
		for (const path of listing.directories) {
			add(path, 'directory', { ignored: true, missing: false });
		}
		for (const path of listing.files) {
			add(path, 'file', { ignored: true, missing: false });
		}
	}
	for (const siblings of children.values()) {
		siblings.sort(compareChildren);
	}
	return children;
};

export const visibleRows = (
	children: ExplorerChildren,
	expanded: ReadonlySet<string>
): ExplorerRow[] => {
	const rows: ExplorerRow[] = [];
	const visit = (parent: string, depth: number) => {
		for (const child of children.get(parent) ?? []) {
			const isExpanded = child.kind === 'directory' && expanded.has(child.path);
			rows.push({ ...child, depth, expanded: isExpanded });
			if (isExpanded) {
				visit(child.path, depth + 1);
			}
		}
	};
	visit('', 0);
	return rows;
};

export const changedDirectories = (
	statuses: Record<string, GitFileStatus>,
	missing: string[]
): Set<string> => {
	const directories = new Set<string>();
	for (const path of [...Object.keys(statuses), ...missing]) {
		for (const ancestor of ancestorsOf(path)) {
			directories.add(ancestor);
		}
	}
	return directories;
};

export const pathSetOf = (paths: readonly string[]): ReadonlySet<string> => new Set(paths);

export const countFilesWithin = (tree: ExplorerTreeInput, directory: string): number =>
	[...tree.files, ...tree.ignoredFiles].filter((path) => isWithinPath(directory, path)).length;
