import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasUncommittedChanges, summarizeProjectChanges } from '$lib/server/project-changes';

let folders: string[] = [];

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

const folder = (prefix: string): string => {
	const created = mkdtempSync(join(tmpdir(), prefix));
	folders.push(created);
	return created;
};

const cleanRepository = (): string => {
	const repository = folder('project-changes-');
	git(repository, 'init', '--quiet');
	writeFileSync(join(repository, '.gitignore'), '*.log\n');
	writeFileSync(join(repository, 'kept.txt'), 'kept\n');
	git(repository, 'add', '.');
	git(repository, 'commit', '--quiet', '-m', 'initial');
	return repository;
};

beforeEach(() => {
	folders = [];
});

afterEach(() => {
	for (const created of folders) {
		rmSync(created, { recursive: true, force: true });
	}
});

describe('hasUncommittedChanges', () => {
	it('is false for a clean repository and for ignored files', async () => {
		const repository = cleanRepository();
		writeFileSync(join(repository, 'debug.log'), 'ignored\n');

		expect(await hasUncommittedChanges(repository)).toEqual({ changed: false, failure: null });
	});

	it('is true for modified, staged and untracked files', async () => {
		const modified = cleanRepository();
		const staged = cleanRepository();
		const untracked = cleanRepository();
		writeFileSync(join(modified, 'kept.txt'), 'changed\n');
		writeFileSync(join(staged, 'added.txt'), 'added\n');
		git(staged, 'add', 'added.txt');
		writeFileSync(join(untracked, 'new.txt'), 'new\n');

		for (const repository of [modified, staged, untracked]) {
			expect((await hasUncommittedChanges(repository)).changed).toBe(true);
		}
	});

	it('quietly reports no changes for a folder that is not a repository', async () => {
		const plain = folder('project-changes-plain-');
		writeFileSync(join(plain, 'file.txt'), 'content\n');

		expect(await hasUncommittedChanges(plain)).toEqual({ changed: false, failure: null });
	});

	it('reports a failure for a folder that does not exist', async () => {
		const missing = join(folder('project-changes-gone-'), 'missing');

		const check = await hasUncommittedChanges(missing);

		expect(check.changed).toBe(false);
		expect(check.failure).toContain(missing);
	});
});

describe('summarizeProjectChanges', () => {
	it('lists the changed projects and whether the app root changed', async () => {
		const clean = cleanRepository();
		const changed = cleanRepository();
		const appRoot = cleanRepository();
		writeFileSync(join(changed, 'new.txt'), 'new\n');

		const summary = await summarizeProjectChanges(
			[
				{ id: 'clean', path: clean },
				{ id: 'changed', path: changed }
			],
			appRoot
		);

		expect(summary).toEqual({
			changedProjectIds: ['changed'],
			appRootChanged: false,
			failures: []
		});
	});
});
