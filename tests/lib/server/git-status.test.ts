import { describe, expect, it } from 'vitest';
import { parsePorcelainStatus } from '$lib/server/git-status';

const porcelain = (...records: string[]) => records.join('\0') + '\0';

describe('parsePorcelainStatus', () => {
	it('splits staged and unstaged changes from the two status columns', () => {
		const statuses = parsePorcelainStatus(
			porcelain(' M src/unstaged.ts', 'M  src/staged.ts', 'MM src/both.ts', 'A  src/new.ts')
		);

		expect(statuses.get('src/unstaged.ts')).toEqual({
			staged: null,
			unstaged: 'modified',
			originalPath: null
		});
		expect(statuses.get('src/staged.ts')).toMatchObject({ staged: 'modified', unstaged: null });
		expect(statuses.get('src/both.ts')).toMatchObject({ staged: 'modified', unstaged: 'modified' });
		expect(statuses.get('src/new.ts')).toMatchObject({ staged: 'added', unstaged: null });
	});

	it('reads deletions on either side', () => {
		const statuses = parsePorcelainStatus(porcelain(' D gone.ts', 'D  removed.ts'));

		expect(statuses.get('gone.ts')).toMatchObject({ staged: null, unstaged: 'deleted' });
		expect(statuses.get('removed.ts')).toMatchObject({ staged: 'deleted', unstaged: null });
	});

	it('marks untracked files', () => {
		const statuses = parsePorcelainStatus(porcelain('?? notes/todo.md'));

		expect(statuses.get('notes/todo.md')).toEqual({
			staged: null,
			unstaged: 'untracked',
			originalPath: null
		});
	});

	it('consumes the extra original-path field of renames and copies', () => {
		const statuses = parsePorcelainStatus(
			porcelain('R  new-name.ts', 'old-name.ts', 'C  copy.ts', 'source.ts', ' M after.ts')
		);

		expect(statuses.get('new-name.ts')).toEqual({
			staged: 'renamed',
			unstaged: null,
			originalPath: 'old-name.ts'
		});
		expect(statuses.get('copy.ts')).toMatchObject({ staged: 'copied', originalPath: 'source.ts' });
		expect(statuses.get('after.ts')).toMatchObject({ unstaged: 'modified' });
		expect(statuses.has('old-name.ts')).toBe(false);
	});

	it('treats every unmerged code as a conflict on both sides', () => {
		const statuses = parsePorcelainStatus(
			porcelain('UU both-edited.ts', 'AA both-added.ts', 'DU deleted-by-us.ts')
		);

		for (const path of ['both-edited.ts', 'both-added.ts', 'deleted-by-us.ts']) {
			expect(statuses.get(path)).toMatchObject({ staged: 'conflicted', unstaged: 'conflicted' });
		}
	});

	it('keeps paths that contain spaces intact', () => {
		const statuses = parsePorcelainStatus(porcelain(' M docs/read me.md'));

		expect(statuses.has('docs/read me.md')).toBe(true);
	});

	it('returns nothing for a clean tree', () => {
		expect(parsePorcelainStatus('').size).toBe(0);
	});
});
