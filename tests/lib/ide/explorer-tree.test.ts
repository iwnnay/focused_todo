import { describe, expect, it } from 'vitest';
import {
	ancestorsOf,
	buildChildren,
	changedDirectories,
	countFilesWithin,
	nameOf,
	parentOf,
	visibleRows,
	type ExplorerTreeInput
} from '$lib/ide/explorer-tree';

const tree: ExplorerTreeInput = {
	files: ['README.md', 'src/lib/util.ts', 'src/main.ts', 'src/App.svelte'],
	directories: ['src', 'src/lib', 'empty'],
	ignoredFiles: ['debug.log'],
	ignoredDirectories: ['node_modules'],
	missing: ['src/gone.ts']
};

describe('path helpers', () => {
	it('splits names, parents and ancestors', () => {
		expect(nameOf('src/lib/util.ts')).toBe('util.ts');
		expect(nameOf('README.md')).toBe('README.md');
		expect(parentOf('src/lib/util.ts')).toBe('src/lib');
		expect(parentOf('README.md')).toBe('');
		expect(ancestorsOf('src/lib/util.ts')).toEqual(['src', 'src/lib']);
	});
});

describe('buildChildren', () => {
	it('puts folders before files and sorts names without regard to case', () => {
		const children = buildChildren(tree, []);

		expect(children.get('')?.map((child) => child.name)).toEqual([
			'empty',
			'node_modules',
			'src',
			'debug.log',
			'README.md'
		]);
		expect(children.get('src')?.map((child) => child.name)).toEqual([
			'lib',
			'App.svelte',
			'gone.ts',
			'main.ts'
		]);
	});

	it('flags ignored and missing entries', () => {
		const children = buildChildren(tree, []);
		const root = children.get('') ?? [];
		const source = children.get('src') ?? [];

		expect(root.find((child) => child.name === 'node_modules')).toMatchObject({
			kind: 'directory',
			ignored: true
		});
		expect(root.find((child) => child.name === 'debug.log')).toMatchObject({ ignored: true });
		expect(source.find((child) => child.name === 'gone.ts')).toMatchObject({ missing: true });
	});

	it('adds the loaded contents of an ignored folder as ignored entries', () => {
		const children = buildChildren(tree, [
			{
				path: 'node_modules',
				files: ['node_modules/.yarn-integrity'],
				directories: ['node_modules/svelte'],
				truncated: false
			}
		]);

		expect(children.get('node_modules')).toEqual([
			{
				path: 'node_modules/svelte',
				name: 'svelte',
				kind: 'directory',
				ignored: true,
				missing: false
			},
			{
				path: 'node_modules/.yarn-integrity',
				name: '.yarn-integrity',
				kind: 'file',
				ignored: true,
				missing: false
			}
		]);
	});
});

describe('visibleRows', () => {
	it('shows only the top level when nothing is expanded', () => {
		const rows = visibleRows(buildChildren(tree, []), new Set());

		expect(rows.map((row) => row.path)).toEqual([
			'empty',
			'node_modules',
			'src',
			'debug.log',
			'README.md'
		]);
	});

	it('nests the contents of expanded folders with increasing depth', () => {
		const rows = visibleRows(buildChildren(tree, []), new Set(['src', 'src/lib']));

		expect(rows.map((row) => [row.path, row.depth])).toEqual([
			['empty', 0],
			['node_modules', 0],
			['src', 0],
			['src/lib', 1],
			['src/lib/util.ts', 2],
			['src/App.svelte', 1],
			['src/gone.ts', 1],
			['src/main.ts', 1],
			['debug.log', 0],
			['README.md', 0]
		]);
		expect(rows.find((row) => row.path === 'src')?.expanded).toBe(true);
	});
});

describe('changedDirectories', () => {
	it('marks every folder above a changed or missing file', () => {
		const changed = changedDirectories(
			{ 'src/lib/util.ts': { staged: null, unstaged: 'modified', originalPath: null } },
			['docs/old.md']
		);

		expect([...changed].sort()).toEqual(['docs', 'src', 'src/lib']);
	});
});

describe('countFilesWithin', () => {
	it('counts tracked, untracked and ignored files inside a folder', () => {
		expect(countFilesWithin(tree, 'src')).toBe(3);
		expect(countFilesWithin(tree, 'src/lib')).toBe(1);
		expect(countFilesWithin(tree, 'empty')).toBe(0);
	});
});
