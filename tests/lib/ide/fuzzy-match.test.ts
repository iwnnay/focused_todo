import { describe, expect, it } from 'vitest';
import { fuzzyMatch, parseQuickOpenQuery, rankPaths } from '$lib/ide/fuzzy-match';

const paths = [
	'src/lib/ide/EditorPane.svelte',
	'src/lib/ide/explorer-tree.ts',
	'src/lib/ide/ide-workspace.svelte.ts',
	'src/lib/components/code-editor/CodeEditor.svelte',
	'src/routes/diff/+page.svelte',
	'tests/lib/ide/explorer-tree.test.ts',
	'README.md'
];

describe('parseQuickOpenQuery', () => {
	it('splits a trailing line number off the query', () => {
		expect(parseQuickOpenQuery('pane.svelte:42')).toEqual({ text: 'pane.svelte', line: 42 });
	});

	it('leaves queries without a line number alone', () => {
		expect(parseQuickOpenQuery('  editor  ')).toEqual({ text: 'editor', line: null });
	});
});

describe('fuzzyMatch', () => {
	it('matches characters in order, not necessarily together', () => {
		expect(fuzzyMatch('edpn', 'src/lib/ide/EditorPane.svelte')).not.toBeNull();
		expect(fuzzyMatch('npde', 'src/lib/ide/EditorPane.svelte')).toBeNull();
	});

	it('ignores letter case', () => {
		expect(fuzzyMatch('readme', 'README.md')?.positions).toEqual([0, 1, 2, 3, 4, 5]);
	});

	it('reports positions inside the file name when the whole query fits there', () => {
		const match = fuzzyMatch('pane', 'src/lib/ide/EditorPane.svelte');

		expect(match?.positions).toEqual([18, 19, 20, 21]);
	});

	it('matches across folders when the query contains a slash', () => {
		expect(fuzzyMatch('ide/ws', 'src/lib/ide/ide-workspace.svelte.ts')).not.toBeNull();
	});
});

describe('rankPaths', () => {
	it('puts a file-name match above a match spread across the folders', () => {
		const ranked = rankPaths('editor', paths, 10).map((match) => match.path);

		expect(ranked.slice(0, 2)).toEqual([
			'src/lib/ide/EditorPane.svelte',
			'src/lib/components/code-editor/CodeEditor.svelte'
		]);
	});

	it('prefers the shorter path when two file names match equally', () => {
		const ranked = rankPaths('explorer-tree', paths, 10).map((match) => match.path);

		expect(ranked).toEqual(['src/lib/ide/explorer-tree.ts', 'tests/lib/ide/explorer-tree.test.ts']);
	});

	it('respects the result limit', () => {
		expect(rankPaths('s', paths, 3)).toHaveLength(3);
	});
});
