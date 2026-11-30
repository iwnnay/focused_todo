import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import FileExplorer from '$lib/ide/FileExplorer.svelte';
import { ExplorerStore } from '$lib/ide/explorer-store.svelte';
import type { IdeTree } from '$lib/server/ide-tree';

const tree: IdeTree = {
	root: 'C:\\projects\\demo',
	isGitRepository: true,
	files: ['README.md', 'src/changed.ts', 'src/clean.ts', 'src/new.ts', 'src/staged.ts'],
	directories: ['src'],
	ignoredFiles: [],
	ignoredDirectories: ['node_modules'],
	missing: ['src/removed.ts'],
	statuses: {
		'src/changed.ts': { staged: null, unstaged: 'modified', originalPath: null },
		'src/staged.ts': { staged: 'modified', unstaged: null, originalPath: null },
		'src/new.ts': { staged: null, unstaged: 'untracked', originalPath: null },
		'src/removed.ts': { staged: null, unstaged: 'deleted', originalPath: null }
	},
	sourceNote: null
};

const setup = () => {
	const store = new ExplorerStore('demo');
	const onOpen = vi.fn();
	store.tree = tree;
	store.expanded.add('src');
	render(FileExplorer, {
		store,
		activePath: null,
		onOpen,
		onRenamed: vi.fn(),
		onDeleted: vi.fn()
	});
	return { store, onOpen };
};

const rowFor = (path: string): HTMLElement => {
	const row = document.querySelector<HTMLElement>(`[data-path="${path}"]`);
	if (!row) {
		throw new Error(`no explorer row was rendered for ${path}`);
	}
	return row;
};

const pressInTree = (key: string) =>
	document
		.querySelector<HTMLElement>('[role="tree"]')
		?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('FileExplorer git colours', () => {
	it('gives each row the tone of its git state', async () => {
		setup();
		await tick();

		expect(rowFor('src/changed.ts').classList).toContain('tone-modified');
		expect(rowFor('src/new.ts').classList).toContain('tone-untracked');
		expect(rowFor('src/removed.ts').classList).toContain('tone-deleted');
		expect(rowFor('src/clean.ts').classList).toContain('tone-clean');
		expect(rowFor('node_modules').classList).toContain('tone-ignored');
	});

	it('shows a filled badge only for staged changes', async () => {
		setup();
		await tick();

		expect(rowFor('src/staged.ts').querySelector('.badge.staged')?.textContent).toBe('M');
		expect(rowFor('src/changed.ts').querySelector('.badge.staged')).toBeNull();
		expect(rowFor('src/changed.ts').querySelector('.badge')?.textContent).toBe('M');
	});

	it('marks folders that contain changes', async () => {
		setup();
		await tick();

		expect(rowFor('src').classList).toContain('changed-directory');
	});
});

describe('FileExplorer interaction', () => {
	it('opens a file on click but never a file that is missing from disk', async () => {
		const { onOpen } = setup();
		await tick();

		rowFor('src/clean.ts').click();
		rowFor('src/removed.ts').click();

		expect(onOpen).toHaveBeenCalledTimes(1);
		expect(onOpen).toHaveBeenCalledWith('src/clean.ts');
	});

	it('moves the selection with the arrow keys and opens with Enter', async () => {
		const { store, onOpen } = setup();
		await tick();
		store.selected = 'src/changed.ts';

		pressInTree('ArrowDown');
		pressInTree('Enter');

		expect(store.selected).toBe('src/clean.ts');
		expect(onOpen).toHaveBeenCalledWith('src/clean.ts');
	});

	it('collapses a folder with ArrowLeft and steps to the parent from inside it', async () => {
		const { store } = setup();
		await tick();
		store.selected = 'src/clean.ts';

		pressInTree('ArrowLeft');
		pressInTree('ArrowLeft');
		await tick();

		expect(store.selected).toBe('src');
		expect(store.expanded.has('src')).toBe(false);
		expect(document.querySelector('[data-path="src/clean.ts"]')).toBeNull();
	});
});

const createInput = (): HTMLInputElement => {
	const input = document.querySelector<HTMLInputElement>('.create-input');
	if (!input) {
		throw new Error('the new-file input was not shown');
	}
	return input;
};

const typeInto = (input: HTMLInputElement, value: string) => {
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

const clickNewFile = () =>
	document.querySelector<HTMLButtonElement>('button[aria-label="New file"]')?.click();

describe('FileExplorer creating files', () => {
	it('starts the new-file path in the selected folder', async () => {
		const { store } = setup();
		await tick();
		store.selected = 'src/clean.ts';

		clickNewFile();
		await vi.waitFor(() => expect(createInput().value).toBe('src/'));
	});

	it('creates at the project root once the folder part is removed', async () => {
		const { store, onOpen } = setup();
		const create = vi.spyOn(store, 'create').mockResolvedValue({ path: 'top.ts', kind: 'file' });
		await tick();
		store.selected = 'src/clean.ts';

		clickNewFile();
		await vi.waitFor(() => expect(createInput().value).toBe('src/'));
		typeInto(createInput(), 'top.ts');

		await vi.waitFor(() => expect(create).toHaveBeenCalledWith('file', 'top.ts'));
		await vi.waitFor(() => expect(onOpen).toHaveBeenCalledWith('top.ts'));
	});

	it('refuses a file path that only names a folder', async () => {
		const { store } = setup();
		const create = vi.spyOn(store, 'create');
		await tick();
		store.selected = 'src/clean.ts';

		clickNewFile();
		await vi.waitFor(() => expect(createInput().value).toBe('src/'));
		typeInto(createInput(), 'src/');
		await tick();

		expect(create).not.toHaveBeenCalled();
		expect(document.querySelector('.explorer-error')?.textContent).toMatch(/add a file name/);
	});
});
