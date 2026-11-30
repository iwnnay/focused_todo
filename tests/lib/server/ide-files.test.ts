import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError } from '$lib/server/http';
import {
	createEntry,
	deleteEntry,
	hashOpenFiles,
	renameEntry,
	resolveWritablePath
} from '$lib/server/ide-files';

let root = '';
let outside = '';

const statusOf = (action: () => unknown): number | null => {
	try {
		action();
		return null;
	} catch (caught) {
		return caught instanceof ApiError ? caught.status : -1;
	}
};

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'ide-files-'));
	outside = mkdtempSync(join(tmpdir(), 'ide-files-outside-'));
	mkdirSync(join(root, 'src'));
	writeFileSync(join(root, 'src/main.ts'), 'export {};\n');
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(outside, { recursive: true, force: true });
});

describe('createEntry', () => {
	it('creates an empty file and any missing parent folders', () => {
		const created = createEntry({ root, path: 'src/deep/new/file.ts', kind: 'file' });

		expect(created).toEqual({ path: 'src/deep/new/file.ts', kind: 'file' });
		expect(readFileSync(join(root, 'src/deep/new/file.ts'), 'utf8')).toBe('');
	});

	it('creates a folder', () => {
		createEntry({ root, path: 'assets', kind: 'directory' });

		expect(readdirSync(join(root, 'assets'))).toEqual([]);
	});

	it('answers 409 when something already exists at the path', () => {
		expect(statusOf(() => createEntry({ root, path: 'src/main.ts', kind: 'file' }))).toBe(409);
	});
});

describe('renameEntry', () => {
	it('moves a file into another folder, creating it', () => {
		const renamed = renameEntry({ root, path: 'src/main.ts', newPath: 'lib/entry.ts' });

		expect(renamed).toEqual({ path: 'src/main.ts', newPath: 'lib/entry.ts', kind: 'file' });
		expect(existsSync(join(root, 'src/main.ts'))).toBe(false);
		expect(readFileSync(join(root, 'lib/entry.ts'), 'utf8')).toBe('export {};\n');
	});

	it('renames a folder with its contents', () => {
		const renamed = renameEntry({ root, path: 'src', newPath: 'source' });

		expect(renamed.kind).toBe('directory');
		expect(existsSync(join(root, 'source/main.ts'))).toBe(true);
	});

	it('changes only the letter case of a name', () => {
		renameEntry({ root, path: 'src/main.ts', newPath: 'src/Main.ts' });

		expect(readdirSync(join(root, 'src'))).toEqual(['Main.ts']);
	});

	it('answers 409 instead of overwriting an existing target', () => {
		writeFileSync(join(root, 'src/other.ts'), 'x');

		expect(
			statusOf(() => renameEntry({ root, path: 'src/main.ts', newPath: 'src/other.ts' }))
		).toBe(409);
	});

	it('refuses to move a folder inside itself', () => {
		expect(statusOf(() => renameEntry({ root, path: 'src', newPath: 'src/inner' }))).toBe(400);
	});

	it('answers 404 for a source that does not exist', () => {
		expect(statusOf(() => renameEntry({ root, path: 'missing.ts', newPath: 'found.ts' }))).toBe(
			404
		);
	});
});

describe('deleteEntry', () => {
	it('deletes a file', () => {
		deleteEntry({ root, path: 'src/main.ts' });

		expect(existsSync(join(root, 'src/main.ts'))).toBe(false);
	});

	it('deletes a folder and everything in it', () => {
		const removed = deleteEntry({ root, path: 'src' });

		expect(removed).toEqual({ path: 'src', kind: 'directory' });
		expect(existsSync(join(root, 'src'))).toBe(false);
	});

	it('answers 404 for a path that does not exist', () => {
		expect(statusOf(() => deleteEntry({ root, path: 'nothing-here' }))).toBe(404);
	});
});

describe('resolveWritablePath', () => {
	it('refuses traversal out of the project', () => {
		expect(statusOf(() => resolveWritablePath(root, '../escape.ts', 'testing'))).toBe(403);
	});

	it('refuses the project root itself', () => {
		expect(statusOf(() => resolveWritablePath(root, '', 'testing'))).toBe(400);
		expect(statusOf(() => resolveWritablePath(root, '.', 'testing'))).toBe(400);
	});

	it('refuses anything inside .git', () => {
		expect(statusOf(() => resolveWritablePath(root, '.git/config', 'testing'))).toBe(403);
		expect(statusOf(() => resolveWritablePath(root, 'sub/.GIT/hooks', 'testing'))).toBe(403);
	});

	it('refuses a path that escapes through a linked folder', () => {
		let linked = true;
		try {
			symlinkSync(outside, join(root, 'linked'), 'junction');
		} catch {
			linked = false;
		}
		if (!linked) {
			expect(linked).toBe(false);
			return;
		}

		expect(statusOf(() => resolveWritablePath(root, 'linked/stolen.ts', 'testing'))).toBe(403);
		expect(statusOf(() => deleteEntry({ root, path: 'linked/anything' }))).toBe(403);
	});

	it('allows ordinary paths, including gitignored ones', () => {
		expect(resolveWritablePath(root, 'node_modules/pkg/index.js', 'testing')).toBe(
			join(root, 'node_modules/pkg/index.js')
		);
	});
});

describe('hashOpenFiles', () => {
	it('hashes files that exist and reports missing ones as null', () => {
		const hashes = hashOpenFiles({ root, paths: ['src/main.ts', 'src/missing.ts'] });

		expect(hashes['src/main.ts']).toMatch(/^[0-9a-f]{64}$/);
		expect(hashes['src/missing.ts']).toBeNull();
	});

	it('changes the hash when the file changes', () => {
		const before = hashOpenFiles({ root, paths: ['src/main.ts'] })['src/main.ts'];
		writeFileSync(join(root, 'src/main.ts'), 'export const changed = true;\n');

		expect(hashOpenFiles({ root, paths: ['src/main.ts'] })['src/main.ts']).not.toBe(before);
	});

	it('refuses paths outside the project', () => {
		expect(statusOf(() => hashOpenFiles({ root, paths: ['../elsewhere.ts'] }))).toBe(403);
	});
});
