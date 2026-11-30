import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangeSet } from '@codemirror/state';
import type { CodeEditorController } from '$lib/components/code-editor/code-editor-binding';

const diskContents: Record<string, string> = {};
const diskHashes: Record<string, string | null> = {};

vi.mock('$lib/file-api', () => ({
	fileApi: {
		read: vi.fn(async (_projectId: string, path: string) => ({
			path,
			content: diskContents[path] ?? `contents of ${path}`,
			eol: 'lf',
			byteSize: 10,
			baseHash: `hash-of-${path}`
		})),
		saveProjectFile: vi.fn(async () => ({ kind: 'saved', baseHash: 'saved-hash', byteSize: 1 }))
	}
}));

vi.mock('$lib/ide-api', () => ({
	ideApi: {
		fileHashes: vi.fn(async (_projectId: string, paths: string[]) => ({
			hashes: Object.fromEntries(
				paths.map((path) => [path, path in diskHashes ? diskHashes[path] : `hash-of-${path}`])
			)
		}))
	}
}));

const { IdeWorkspace, primaryPaneId, secondaryPaneId } =
	await import('$lib/ide/ide-workspace.svelte');

type FakeController = CodeEditorController & { texts: Record<string, string> };

const fakeController = (texts: Record<string, string> = {}): FakeController => ({
	texts,
	activeKey: () => null,
	textOf: (key) => texts[key] ?? null,
	isDirty: () => false,
	cursorOf: () => ({ line: 1, column: 1, offset: 0 }),
	selectedText: () => '',
	markSaved: vi.fn(),
	replaceDocument: vi.fn(),
	applyExternalChanges: vi.fn(),
	forget: vi.fn(),
	renameKey: vi.fn(),
	focus: vi.fn()
});

beforeEach(() => {
	localStorage.clear();
	for (const key of Object.keys(diskContents)) {
		delete diskContents[key];
	}
	for (const key of Object.keys(diskHashes)) {
		delete diskHashes[key];
	}
});

describe('splitting', () => {
	it('opens the current file in a second pane and focuses it', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');

		await workspace.split(null);

		expect(workspace.panes.map((pane) => pane.id)).toEqual([primaryPaneId, secondaryPaneId]);
		expect(workspace.paneById(secondaryPaneId)?.tabs).toEqual(['a.ts']);
		expect(workspace.focusedPaneId).toBe(secondaryPaneId);
	});

	it('moves the tabs of a closed pane into the remaining one', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.split('b.ts');

		workspace.closePane(secondaryPaneId);

		expect(workspace.panes).toHaveLength(1);
		expect(workspace.panes[0].tabs).toEqual(['a.ts', 'b.ts']);
		expect(workspace.focusedPaneId).toBe(primaryPaneId);
	});

	it('gives a new pane a free id after the top pane was closed', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.split(null);
		workspace.closePane(primaryPaneId);

		await workspace.split(null);

		expect(new Set(workspace.panes.map((pane) => pane.id)).size).toBe(2);
	});

	it('moves focus down and up between panes', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.split(null);

		expect(workspace.focusPane('up')).toBe(primaryPaneId);
		expect(workspace.focusPane('up')).toBeNull();
		expect(workspace.focusPane('down')).toBe(secondaryPaneId);
		expect(workspace.focusPane('next')).toBe(primaryPaneId);
	});

	it('closes a pane once its last tab is closed', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.split('b.ts');

		workspace.closeTab(secondaryPaneId, 'b.ts');

		expect(workspace.isSplit).toBe(false);
	});
});

describe('pane layout', () => {
	it('splits side by side and moves left and right only in that layout', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.split(null, 'columns');

		expect(workspace.layout).toBe('columns');
		expect(workspace.focusPane('up')).toBeNull();
		expect(workspace.focusPane('left')).toBe(primaryPaneId);
		expect(workspace.focusPane('right')).toBe(secondaryPaneId);
	});

	it('moves the focused pane to an edge and switches the layout to match', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.split('b.ts');

		workspace.movePane(secondaryPaneId, 'top');
		expect(workspace.layout).toBe('rows');
		expect(workspace.panes.map((pane) => pane.id)).toEqual([secondaryPaneId, primaryPaneId]);

		workspace.movePane(secondaryPaneId, 'right');
		expect(workspace.layout).toBe('columns');
		expect(workspace.panes.map((pane) => pane.id)).toEqual([primaryPaneId, secondaryPaneId]);
	});

	it('refuses to move the only pane', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');

		expect(workspace.movePane(primaryPaneId, 'left')).toBe(false);
	});

	it('restores the side-by-side layout', async () => {
		const first = new IdeWorkspace('project');
		await first.openFile('a.ts');
		await first.split('b.ts', 'columns');

		const second = new IdeWorkspace('project');
		await second.restore(() => true);

		expect(second.layout).toBe('columns');
	});
});

describe('moving a tab between groups', () => {
	it('moves a tab into the other group and closes the group it left once empty', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.split('b.ts');

		workspace.moveTab(secondaryPaneId, 'b.ts');

		expect(workspace.panes.map((pane) => pane.tabs)).toEqual([['a.ts', 'b.ts']]);
		expect(workspace.focusedPane.active).toBe('b.ts');
	});

	it('splits off a new group when there is only one', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.openFile('b.ts');

		const target = workspace.moveTab(primaryPaneId, 'b.ts');

		expect(workspace.panes.map((pane) => pane.tabs)).toEqual([['a.ts'], ['b.ts']]);
		expect(target).toBe(secondaryPaneId);
	});

	it('keeps unsaved text when the tab moves', async () => {
		const workspace = new IdeWorkspace('project');
		workspace.registerController(primaryPaneId, fakeController({ 'b.ts': 'unsaved edit' }));
		await workspace.openFile('a.ts');
		await workspace.openFile('b.ts');
		workspace.setDirty('b.ts', true);

		workspace.moveTab(primaryPaneId, 'b.ts');

		expect(workspace.files.get('b.ts')?.buffer).toBe('unsaved edit');
	});

	it('will not move the only tab of the only group', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');

		expect(workspace.moveTab(primaryPaneId, 'a.ts')).toBeNull();
	});
});

describe('the same file in two panes', () => {
	it('mirrors edits to the other pane only', async () => {
		const workspace = new IdeWorkspace('project');
		const top = fakeController();
		const bottom = fakeController();
		const changes = ChangeSet.of([{ from: 0, insert: 'x' }], 10);
		workspace.registerController(primaryPaneId, top);
		workspace.registerController(secondaryPaneId, bottom);
		await workspace.openFile('a.ts');
		await workspace.split(null);

		workspace.mirrorChanges(primaryPaneId, 'a.ts', changes);

		expect(bottom.applyExternalChanges).toHaveBeenCalledWith('a.ts', changes);
		expect(top.applyExternalChanges).not.toHaveBeenCalled();
	});

	it('keeps unsaved text of a file that only the closed pane had open', async () => {
		const workspace = new IdeWorkspace('project');
		const bottom = fakeController({ 'b.ts': 'edited but not saved' });
		workspace.registerController(primaryPaneId, fakeController());
		await workspace.openFile('a.ts');
		await workspace.split('b.ts');
		workspace.registerController(secondaryPaneId, bottom);
		workspace.setDirty('b.ts', true);

		workspace.closePane(secondaryPaneId);

		expect(workspace.textOf('b.ts')).toBe('edited but not saved');
	});
});

describe('closing groups of tabs', () => {
	const openTwoGroups = async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('a.ts');
		await workspace.openFile('b.ts');
		await workspace.openFile('c.ts');
		await workspace.split('d.ts');
		await workspace.openFile('a.ts', { paneId: secondaryPaneId });
		return workspace;
	};

	it('closes the other tabs in this group only', async () => {
		const workspace = await openTwoGroups();

		workspace.closeTabs(
			primaryPaneId,
			'b.ts',
			workspace.tabsClosedBy(primaryPaneId, 'b.ts', 'othersInGroup')
		);

		expect(workspace.panes.map((pane) => pane.tabs)).toEqual([['b.ts'], ['d.ts', 'a.ts']]);
		expect(workspace.paneById(primaryPaneId)?.active).toBe('b.ts');
	});

	it('closes every other tab in both groups and drops the emptied group', async () => {
		const workspace = await openTwoGroups();

		workspace.closeTabs(
			primaryPaneId,
			'b.ts',
			workspace.tabsClosedBy(primaryPaneId, 'b.ts', 'allOthers')
		);

		expect(workspace.panes.map((pane) => pane.tabs)).toEqual([['b.ts']]);
		expect(workspace.focusedPane.active).toBe('b.ts');
	});

	it('closes the tabs to the right', async () => {
		const workspace = await openTwoGroups();

		workspace.closeTabs(
			primaryPaneId,
			'a.ts',
			workspace.tabsClosedBy(primaryPaneId, 'a.ts', 'toTheRight')
		);

		expect(workspace.paneById(primaryPaneId)?.tabs).toEqual(['a.ts']);
	});

	it('only counts unsaved files that would have no tab left', async () => {
		const workspace = await openTwoGroups();
		workspace.setDirty('a.ts', true);
		workspace.setDirty('c.ts', true);

		const inGroup = workspace.tabsClosedBy(primaryPaneId, 'b.ts', 'othersInGroup');
		const everywhere = workspace.tabsClosedBy(primaryPaneId, 'b.ts', 'allOthers');

		expect(workspace.unsavedLostBy(inGroup)).toEqual(['c.ts']);
		expect(workspace.unsavedLostBy(everywhere)).toEqual(['a.ts', 'c.ts']);
	});
});

describe('focusing an editor', () => {
	it('focuses a pane whose editor registers after the request', async () => {
		const workspace = new IdeWorkspace('project');
		const controller = fakeController();
		await workspace.openFile('a.ts');

		workspace.focusEditor(primaryPaneId);
		workspace.registerController(primaryPaneId, controller);

		expect(controller.focus).toHaveBeenCalledTimes(1);
	});

	it('focuses an already registered editor straight away and only once', () => {
		const workspace = new IdeWorkspace('project');
		const controller = fakeController();
		workspace.registerController(primaryPaneId, controller);

		workspace.focusEditor(primaryPaneId);
		workspace.registerController(primaryPaneId, controller);

		expect(controller.focus).toHaveBeenCalledTimes(1);
	});
});

describe('history', () => {
	it('goes back to the previous file after opening another', async () => {
		const workspace = new IdeWorkspace('project');
		workspace.registerController(primaryPaneId, fakeController());
		await workspace.openFile('a.ts');
		await workspace.openFile('b.ts');

		await workspace.navigate('back');

		expect(workspace.focusedPane.active).toBe('a.ts');
		expect(workspace.historyState.canGoForward).toBe(true);
	});
});

describe('changes on disk', () => {
	it('reloads a clean file and marks a dirty one as changed', async () => {
		const workspace = new IdeWorkspace('project');
		const controller = fakeController();
		workspace.registerController(primaryPaneId, controller);
		await workspace.openFile('clean.ts');
		await workspace.openFile('dirty.ts');
		workspace.setDirty('dirty.ts', true);
		diskHashes['clean.ts'] = 'new-clean-hash';
		diskHashes['dirty.ts'] = 'new-dirty-hash';
		diskContents['clean.ts'] = 'new clean contents';

		await workspace.checkDiskChanges();

		expect(controller.replaceDocument).toHaveBeenCalledWith('clean.ts', 'new clean contents', {
			markSaved: true
		});
		expect(workspace.files.get('dirty.ts')).toMatchObject({
			diskState: 'changed',
			diskHash: 'new-dirty-hash'
		});
	});

	it('marks a file that disappeared as deleted, and keep-mine adopts the new disk hash', async () => {
		const workspace = new IdeWorkspace('project');
		await workspace.openFile('gone.ts');
		await workspace.openFile('mine.ts');
		workspace.setDirty('mine.ts', true);
		diskHashes['gone.ts'] = null;
		diskHashes['mine.ts'] = 'their-hash';

		await workspace.checkDiskChanges();
		workspace.keepMine('mine.ts');

		expect(workspace.files.get('gone.ts')?.diskState).toBe('deleted');
		expect(workspace.files.get('mine.ts')).toMatchObject({
			diskState: 'same',
			baseHash: 'their-hash'
		});
	});
});

describe('persistence', () => {
	it('restores both panes and the focused one', async () => {
		const first = new IdeWorkspace('project');
		await first.openFile('a.ts');
		await first.split('b.ts');

		const second = new IdeWorkspace('project');
		await second.restore(() => true);

		expect(second.panes.map((pane) => pane.tabs)).toEqual([['a.ts'], ['b.ts']]);
		expect(second.focusedPaneId).toBe(secondaryPaneId);
	});

	it('drops tabs for files that no longer exist', async () => {
		const first = new IdeWorkspace('project');
		await first.openFile('a.ts');
		await first.openFile('removed.ts');

		const second = new IdeWorkspace('project');
		await second.restore((path) => path !== 'removed.ts');

		expect(second.panes[0].tabs).toEqual(['a.ts']);
	});
});
