<script lang="ts">
	import { onDestroy } from 'svelte';
	import CodeEditor from '$lib/components/code-editor/CodeEditor.svelte';
	import SaveConflictBar from '$lib/components/SaveConflictBar.svelte';
	import ContextMenu, { type ContextMenuItem } from '$lib/components/ContextMenu.svelte';
	import TabBar, { type TabInfo } from './TabBar.svelte';
	import type { IdeWorkspace, TabCloseScope } from './ide-workspace.svelte';
	import type {
		CodeEditorCallbacks,
		CodeEditorController,
		EditorDocument,
		EditorWordRequest,
		HoverContent,
		WindowCommand
	} from '$lib/components/code-editor/code-editor-binding';

	let {
		workspace,
		paneId,
		onWindowCommand,
		onDefinitionRequested,
		onHoverRequested
	}: {
		workspace: IdeWorkspace;
		paneId: string;
		onWindowCommand: (command: WindowCommand, argument: string | null) => void;
		onDefinitionRequested: (path: string, request: EditorWordRequest) => void;
		onHoverRequested: (path: string, request: EditorWordRequest) => Promise<HoverContent | null>;
	} = $props();

	type TabMenu = { path: string; x: number; y: number };

	const unsavedListLimit = 10;

	let tabMenu = $state<TabMenu | null>(null);

	const pane = $derived(workspace.paneById(paneId));
	const activeFile = $derived(pane?.active ? (workspace.files.get(pane.active) ?? null) : null);
	const editorFile = $derived<EditorDocument | null>(
		activeFile && activeFile.content !== null && !activeFile.loadError
			? {
					key: activeFile.path,
					filePath: activeFile.path,
					doc: workspace.textOf(activeFile.path) ?? activeFile.content,
					savedDoc: activeFile.content,
					readOnly: false
				}
			: null
	);
	const tabs = $derived<TabInfo[]>(
		(pane?.tabs ?? []).map((path) => {
			const file = workspace.files.get(path);
			return { path, dirty: file?.dirty ?? false, deleted: file?.diskState === 'deleted' };
		})
	);

	const closeTab = (path: string, force: boolean) => {
		const file = workspace.files.get(path);
		const losesEdits = !!file?.dirty && !workspace.isOpenElsewhere(paneId, path);
		if (losesEdits && !force && !confirm(`Discard unsaved changes to ${path}?`)) {
			return;
		}
		workspace.closeTab(paneId, path);
	};

	const closeTabsAround = (path: string, scope: TabCloseScope) => {
		const closing = workspace.tabsClosedBy(paneId, path, scope);
		const unsaved = workspace.unsavedLostBy(closing);
		const listed = unsaved.slice(0, unsavedListLimit).join('\n');
		const more =
			unsaved.length > unsavedListLimit ? `\n…and ${unsaved.length - unsavedListLimit} more` : '';
		const plural = unsaved.length === 1 ? '' : 's';
		if (
			unsaved.length > 0 &&
			!confirm(`Discard unsaved changes in ${unsaved.length} file${plural}?\n\n${listed}${more}`)
		) {
			return;
		}
		workspace.closeTabs(paneId, path, closing);
		workspace.focusEditor(workspace.focusedPaneId);
	};

	const moveTab = (path: string) => {
		const target = workspace.moveTab(paneId, path);
		if (target) {
			workspace.focusEditor(target);
		}
	};

	const tabMenuItems = (path: string): (ContextMenuItem | 'divider')[] => {
		const position = pane?.tabs.indexOf(path) ?? -1;
		const groupCount = pane?.tabs.length ?? 0;
		const allCount = workspace.panes.reduce((total, candidate) => total + candidate.tabs.length, 0);
		const items: (ContextMenuItem | 'divider')[] = [
			{ label: 'Close', shortcut: 'Middle-click', action: () => closeTab(path, false) },
			{
				label: workspace.isSplit ? 'Close other tabs in this group' : 'Close other tabs',
				disabled: groupCount < 2,
				action: () => closeTabsAround(path, 'othersInGroup')
			}
		];
		if (workspace.isSplit) {
			items.push({
				label: 'Close all other tabs',
				disabled: allCount < 2,
				action: () => closeTabsAround(path, 'allOthers')
			});
		}
		items.push({
			label: 'Close tabs to the right',
			disabled: position === -1 || position >= groupCount - 1,
			action: () => closeTabsAround(path, 'toTheRight')
		});
		items.push('divider', {
			label: workspace.isSplit ? 'Move to the other group' : 'Move into a new group below',
			disabled: !workspace.canMoveTab(paneId),
			action: () => moveTab(path)
		});
		return items;
	};

	const requestCloseFromVim = (path: string, force: boolean) => {
		const file = workspace.files.get(path);
		if (file?.dirty && !force && !workspace.isOpenElsewhere(paneId, path)) {
			workspace.setStatus(path, 'unsaved changes — :w to save, :q! to discard');
			return;
		}
		workspace.closeTab(paneId, path);
	};

	const callbacks: CodeEditorCallbacks = {
		save: (key) => workspace.saveFile(key),
		dirtyChanged: (key, dirty) => workspace.setDirty(key, dirty),
		requestClose: (key, options) => requestCloseFromVim(key, options.force),
		cycleTab: (direction) => workspace.cycleTab(paneId, direction),
		cursorMoved: (key, location) => workspace.noteCursor(paneId, key, location),
		documentChanged: (key, changes) => workspace.mirrorChanges(paneId, key, changes),
		navigate: (direction) => void workspace.navigate(direction),
		windowCommand: (command, argument) => onWindowCommand(command, argument),
		definitionRequested: (key, request) => onDefinitionRequested(key, request),
		hoverRequested: (key, request) => onHoverRequested(key, request)
	};

	const registerController = (controller: CodeEditorController) =>
		workspace.registerController(paneId, controller);

	onDestroy(() => workspace.unregisterController(paneId));
</script>

<section
	class="editor-pane"
	class:focused={workspace.isSplit && workspace.focusedPaneId === paneId}
	aria-label="Editor"
	onfocusin={() => (workspace.focusedPaneId = paneId)}
	onpointerdown={() => (workspace.focusedPaneId = paneId)}
>
	<TabBar
		{tabs}
		active={pane?.active ?? null}
		onSelect={(path) => workspace.activate(paneId, path)}
		onClose={(path) => closeTab(path, false)}
		onMenu={(path, x, y) => (tabMenu = { path, x, y })}
	/>

	{#if activeFile}
		<div class="file-bar">
			<span class="file-path">{activeFile.path}</span>
			{#if activeFile.diskState === 'deleted'}
				<span class="file-flag deleted">deleted on disk</span>
			{/if}
			<span class="file-status">{activeFile.saving ? 'saving…' : activeFile.status}</span>
		</div>
		{#if activeFile.diskState === 'changed'}
			<div class="disk-bar" role="alert">
				<span>This file changed on disk while you had unsaved edits.</span>
				<button class="disk-btn" onclick={() => workspace.reloadFromDisk(activeFile.path)}
					>Reload from disk</button
				>
				<button class="disk-btn" onclick={() => workspace.keepMine(activeFile.path)}
					>Keep mine</button
				>
			</div>
		{/if}
		{#if activeFile.conflict}
			<SaveConflictBar
				message={activeFile.conflict}
				discardLabel="Close tab"
				onOverwrite={() => workspace.saveFile(activeFile.path, { force: true })}
				onKeepEditing={() => workspace.dismissConflict(activeFile.path)}
				onDiscard={() => closeTab(activeFile.path, true)}
			/>
		{/if}
	{/if}

	{#if !activeFile}
		<div class="pane-note">
			<p>No file open.</p>
			<p class="pane-hint">Pick a file in the explorer to open it here.</p>
		</div>
	{:else if activeFile.loadError}
		<div class="pane-note error">{activeFile.loadError}</div>
	{:else if activeFile.content === null}
		<div class="pane-note">Loading {activeFile.path}…</div>
	{/if}

	<div class="editor-host" class:hidden={!editorFile}>
		<CodeEditor
			file={editorFile}
			reveal={pane?.reveal ?? null}
			{callbacks}
			onReady={registerController}
		/>
	</div>
</section>

{#if tabMenu}
	<ContextMenu
		x={tabMenu.x}
		y={tabMenu.y}
		items={tabMenuItems(tabMenu.path)}
		onClose={() => (tabMenu = null)}
	/>
{/if}

<style>
	.editor-pane {
		flex: 1;
		min-height: 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		background: var(--bg-2);
	}

	.editor-pane.focused {
		box-shadow: inset 0 2px 0 var(--accent);
	}

	.disk-bar {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.75rem;
		background: var(--warning-bg);
		border-bottom: 1px solid var(--warning-border);
		color: var(--warning);
		font-size: 0.75rem;
		flex-shrink: 0;
	}

	.disk-bar span {
		margin-right: auto;
	}

	.disk-btn {
		padding: 0.15rem 0.625rem;
		border: 1px solid var(--warning-border);
		border-radius: 4px;
		color: var(--warning);
		font-size: 0.72rem;
	}

	.disk-btn:hover {
		background: var(--surface-2);
	}

	.file-bar {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		padding: 0.25rem 0.75rem;
		border-bottom: 1px solid var(--border-2);
		background: var(--bg-2);
		font-family: 'Courier New', monospace;
		font-size: 0.72rem;
		color: var(--text-dim);
		flex-shrink: 0;
	}

	.file-path {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.file-flag.deleted {
		color: var(--git-deleted);
	}

	.file-status {
		margin-left: auto;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.pane-note {
		margin: auto;
		padding: 1rem;
		text-align: center;
		color: var(--text-dim);
		font-size: 0.85rem;
	}

	.pane-note.error {
		color: var(--accent);
		font-family: 'Courier New', monospace;
		white-space: pre-wrap;
	}

	.pane-hint {
		margin-top: 0.25rem;
		color: var(--text-ghost);
		font-size: 0.8rem;
	}

	.editor-host {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	.editor-host.hidden {
		display: none;
	}
</style>
