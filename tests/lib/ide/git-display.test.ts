import { describe, expect, it } from 'vitest';
import { displayStateOf } from '$lib/ide/git-display';
import type { GitFileStatus } from '$lib/server/git-status';

const plain = { ignored: false, missing: false };

const status = (change: Partial<GitFileStatus>): GitFileStatus => ({
	staged: null,
	unstaged: null,
	originalPath: null,
	...change
});

describe('displayStateOf', () => {
	it('shows untouched files as clean with no letters', () => {
		expect(displayStateOf(undefined, plain)).toEqual({
			tone: 'clean',
			stagedLetter: null,
			unstagedLetter: null,
			title: ''
		});
	});

	it('separates the staged letter from the unstaged one', () => {
		const display = displayStateOf(status({ staged: 'modified', unstaged: 'modified' }), plain);

		expect(display).toMatchObject({ tone: 'modified', stagedLetter: 'M', unstagedLetter: 'M' });
		expect(display.title).toBe('Staged: modified · Not staged: modified');
	});

	it('colours a staged new file as added', () => {
		expect(displayStateOf(status({ staged: 'added' }), plain)).toMatchObject({
			tone: 'added',
			stagedLetter: 'A',
			unstagedLetter: null
		});
	});

	it('colours untracked files with their own tone', () => {
		expect(displayStateOf(status({ unstaged: 'untracked' }), plain)).toMatchObject({
			tone: 'untracked',
			unstagedLetter: 'U',
			title: 'Untracked'
		});
	});

	it('lets a deletion win over an earlier staged change', () => {
		expect(displayStateOf(status({ staged: 'added', unstaged: 'deleted' }), plain).tone).toBe(
			'deleted'
		);
	});

	it('mentions where a renamed file came from', () => {
		const display = displayStateOf(
			status({ staged: 'renamed', originalPath: 'old-name.ts' }),
			plain
		);

		expect(display).toMatchObject({ tone: 'renamed', stagedLetter: 'R' });
		expect(display.title).toContain('from old-name.ts');
	});

	it('marks merge conflicts without a staged letter', () => {
		expect(
			displayStateOf(status({ staged: 'conflicted', unstaged: 'conflicted' }), plain)
		).toMatchObject({ tone: 'conflicted', stagedLetter: null, unstagedLetter: '!' });
	});

	it('dims ignored entries whatever their status', () => {
		expect(displayStateOf(undefined, { ignored: true, missing: false }).tone).toBe('ignored');
	});

	it('shows files missing from disk as deleted', () => {
		expect(displayStateOf(undefined, { ignored: false, missing: true })).toMatchObject({
			tone: 'deleted',
			unstagedLetter: 'D'
		});
	});
});
