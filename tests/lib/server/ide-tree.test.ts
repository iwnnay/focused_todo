import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildIdeTree, listDirectoryChildren } from '$lib/server/ide-tree';

let repository = '';

const git = (cwd: string, ...args: string[]) => {
	const result = spawnSync(
		'git',
		['-c', 'user.email=tests@example.invalid', '-c', 'user.name=Tests', ...args],
		{ cwd, encoding: 'utf8' }
	);
	if (result.status !== 0) {
		throw new Error(`git ${args.join(' ')} in ${cwd} failed: ${result.stderr}`);
	}
};

const write = (relativePath: string, content = 'content\n') => {
	const absolutePath = join(repository, relativePath);
	mkdirSync(join(absolutePath, '..'), { recursive: true });
	writeFileSync(absolutePath, content);
};

beforeEach(() => {
	repository = mkdtempSync(join(tmpdir(), 'ide-tree-'));
	git(repository, 'init', '--quiet');
	write('.gitignore', 'node_modules/\n*.log\n');
	for (const path of [
		'README.md',
		'src/kept.ts',
		'src/modified.ts',
		'src/staged.ts',
		'src/both.ts',
		'src/deleted.ts',
		'src/staged-deleted.ts',
		'old-name.ts',
		'packages/app/main.ts'
	]) {
		write(path);
	}
	git(repository, 'add', '.');
	git(repository, 'commit', '--quiet', '-m', 'initial');

	write('src/modified.ts', 'changed\n');
	write('src/staged.ts', 'changed\n');
	git(repository, 'add', 'src/staged.ts');
	write('src/both.ts', 'first change\n');
	git(repository, 'add', 'src/both.ts');
	write('src/both.ts', 'second change\n');
	unlinkSync(join(repository, 'src/deleted.ts'));
	git(repository, 'rm', '--quiet', 'src/staged-deleted.ts');
	git(repository, 'mv', 'old-name.ts', 'new-name.ts');
	write('notes/todo.md');
	write('node_modules/package/index.js');
	write('debug.log');
	mkdirSync(join(repository, 'empty'));
	write('packages/app/main.ts', 'changed\n');
	write('packages/app/extra.ts');
});

afterEach(() => {
	rmSync(repository, { recursive: true, force: true });
});

describe('buildIdeTree in a git repository', () => {
	it('lists tracked and untracked files but not deleted or ignored ones', async () => {
		const tree = await buildIdeTree(repository);

		expect(tree.isGitRepository).toBe(true);
		expect(tree.files).toEqual(
			expect.arrayContaining([
				'README.md',
				'src/kept.ts',
				'src/modified.ts',
				'new-name.ts',
				'notes/todo.md'
			])
		);
		expect(tree.files).not.toContain('src/deleted.ts');
		expect(tree.files).not.toContain('old-name.ts');
		expect(tree.files).not.toContain('debug.log');
		expect(tree.files).not.toContain('node_modules/package/index.js');
	});

	it('reports files deleted from disk, staged or not, as missing', async () => {
		const tree = await buildIdeTree(repository);

		expect(tree.missing).toEqual(['src/deleted.ts', 'src/staged-deleted.ts']);
	});

	it('records the staged and unstaged state of every changed file', async () => {
		const tree = await buildIdeTree(repository);

		expect(tree.statuses['src/modified.ts']).toMatchObject({ staged: null, unstaged: 'modified' });
		expect(tree.statuses['src/staged.ts']).toMatchObject({ staged: 'modified', unstaged: null });
		expect(tree.statuses['src/both.ts']).toMatchObject({
			staged: 'modified',
			unstaged: 'modified'
		});
		expect(tree.statuses['new-name.ts']).toMatchObject({
			staged: 'renamed',
			originalPath: 'old-name.ts'
		});
		expect(tree.statuses['notes/todo.md']).toMatchObject({ unstaged: 'untracked' });
		expect(tree.statuses['src/kept.ts']).toBeUndefined();
	});

	it('collapses ignored folders and lists ignored files', async () => {
		const tree = await buildIdeTree(repository);

		expect(tree.ignoredDirectories).toEqual(['node_modules']);
		expect(tree.ignoredFiles).toEqual(['debug.log']);
	});

	it('includes every parent folder and empty untracked folders', async () => {
		const tree = await buildIdeTree(repository);

		expect(tree.directories).toEqual(
			expect.arrayContaining(['src', 'notes', 'packages', 'packages/app', 'empty'])
		);
		expect(tree.directories).not.toContain('node_modules');
	});

	it('scopes paths and statuses to a project that lives in a subfolder of the repository', async () => {
		const tree = await buildIdeTree(join(repository, 'packages/app'));

		expect(tree.files).toEqual(['extra.ts', 'main.ts']);
		expect(Object.keys(tree.statuses).sort()).toEqual(['extra.ts', 'main.ts']);
		expect(tree.statuses['main.ts']).toMatchObject({ unstaged: 'modified' });
	});
});

describe('buildIdeTree outside git', () => {
	it('falls back to a folder walk and says why', async () => {
		const plain = mkdtempSync(join(tmpdir(), 'ide-tree-plain-'));
		try {
			mkdirSync(join(plain, 'lib'));
			writeFileSync(join(plain, 'lib/index.ts'), 'x\n');

			const tree = await buildIdeTree(plain);

			expect(tree.isGitRepository).toBe(false);
			expect(tree.files).toEqual(['lib/index.ts']);
			expect(tree.directories).toEqual(['lib']);
			expect(tree.sourceNote).toMatch(/not a git repository/i);
		} finally {
			rmSync(plain, { recursive: true, force: true });
		}
	});
});

describe('listDirectoryChildren', () => {
	it('lists one level of an ignored folder', () => {
		write('node_modules/package/package.json');

		const listing = listDirectoryChildren(repository, 'node_modules/package');

		expect(listing).toEqual({
			path: 'node_modules/package',
			files: ['node_modules/package/index.js', 'node_modules/package/package.json'],
			directories: [],
			truncated: false
		});
	});

	it('refuses folders outside the project', () => {
		expect(() => listDirectoryChildren(repository, '../elsewhere')).toThrow(
			/outside the project root/
		);
	});
});
