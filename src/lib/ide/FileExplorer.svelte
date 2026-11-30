<script lang="ts">
	import { tick } from 'svelte';
	import ContextMenu, { type ContextMenuItem } from '$lib/components/ContextMenu.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import type { EntryKind } from '$lib/server/ide-files';
	import { countFilesWithin, nameOf, parentOf, type ExplorerRow } from './explorer-tree';
	import type { ExplorerStore } from './explorer-store.svelte';
	import { displayStateOf } from './git-display';

	let {
		store,
		activePath,
		onOpen,
		onRenamed,
		onDeleted
	}: {
		store: ExplorerStore;
		activePath: string | null;
		onOpen: (path: string) => void;
		onRenamed: (oldPath: string, newPath: string) => void;
		onDeleted: (path: string) => void;
	} = $props();

	type Menu = { x: number; y: number; path: string | null };
	type Creating = { kind: EntryKind };
	type PendingDelete = { path: string; kind: EntryKind; fileCount: number };

	let treeElement: HTMLDivElement;
	let menu = $state<Menu | null>(null);
	let creating = $state<Creating | null>(null);
	let createDraft = $state('');
	let renamingPath = $state<string | null>(null);
	let renameDraft = $state('');
	let pendingDelete = $state<PendingDelete | null>(null);
	let busy = $state(false);
	let actionError = $state('');

	const statuses = $derived(store.tree?.statuses ?? {});

	const messageOf = (caught: unknown): string =>
		caught instanceof Error ? caught.message : String(caught);

	const joinPath = (parent: string, name: string): string =>
		parent ? `${parent}/${name.trim()}` : name.trim();

	const rowOf = (path: string | null): ExplorerRow | null =>
		path === null ? null : (store.rows.find((row) => row.path === path) ?? null);

	const separatorOfRoot = (): string => (store.tree?.root.includes('\\') ? '\\' : '/');

	const absolutePathOf = (path: string): string =>
		`${store.tree?.root ?? ''}${separatorOfRoot()}${path.split('/').join(separatorOfRoot())}`;

	const targetDirectoryOf = (path: string | null): string => {
		const row = rowOf(path);
		if (!row) {
			return '';
		}
		return row.kind === 'directory' ? row.path : parentOf(row.path);
	};

	const scrollSelectionIntoView = async () => {
		await tick();
		treeElement
			?.querySelector<HTMLElement>(`[data-path="${CSS.escape(store.selected ?? '')}"]`)
			?.scrollIntoView({ block: 'nearest' });
	};

	const select = (path: string) => {
		store.selected = path;
		void scrollSelectionIntoView();
	};

	const activateRow = (row: ExplorerRow) => {
		select(row.path);
		if (row.kind === 'directory') {
			void store.toggle(row.path);
			return;
		}
		if (!row.missing) {
			onOpen(row.path);
		}
	};

	const runAction = async (action: () => Promise<void>) => {
		busy = true;
		actionError = '';
		try {
			await action();
		} catch (caught) {
			actionError = messageOf(caught);
		} finally {
			busy = false;
		}
	};

	const startCreate = async (kind: EntryKind, path: string | null) => {
		const parent = targetDirectoryOf(path);
		const input = () =>
			treeElement?.parentElement?.querySelector<HTMLInputElement>('.create-input') ?? null;
		creating = { kind };
		createDraft = parent ? `${parent}/` : '';
		actionError = '';
		if (parent) {
			store.expanded.add(parent);
		}
		await tick();
		input()?.focus();
		input()?.setSelectionRange(createDraft.length, createDraft.length);
	};

	const confirmCreate = () => {
		const pending = creating;
		const typed = createDraft.trim().replace(/^\/+/, '');
		const target = typed.replace(/\/+$/, '');
		if (!pending || !target) {
			creating = null;
			return;
		}
		if (pending.kind === 'file' && typed.endsWith('/')) {
			actionError = `creating a file: "${typed}" ends in a folder — add a file name after the last /`;
			return;
		}
		void runAction(async () => {
			const created = await store.create(pending.kind, target);
			creating = null;
			if (created.kind === 'file') {
				onOpen(created.path);
			}
			treeElement?.focus();
		});
	};

	const startRename = async (path: string | null) => {
		const row = rowOf(path);
		if (!row || row.missing) {
			return;
		}
		renamingPath = row.path;
		renameDraft = row.name;
		actionError = '';
		await tick();
		const input = treeElement?.querySelector<HTMLInputElement>('.rename-input');
		input?.focus();
		input?.setSelectionRange(
			0,
			row.name.lastIndexOf('.') > 0 ? row.name.lastIndexOf('.') : row.name.length
		);
	};

	const confirmRename = () => {
		const path = renamingPath;
		const name = renameDraft.trim();
		if (!path || !name || name === nameOf(path)) {
			renamingPath = null;
			return;
		}
		void runAction(async () => {
			const renamed = await store.rename(path, joinPath(parentOf(path), name));
			renamingPath = null;
			onRenamed(renamed.path, renamed.newPath);
			treeElement?.focus();
		});
	};

	const requestDelete = (path: string | null) => {
		const row = rowOf(path);
		if (!row || row.missing || !store.tree) {
			return;
		}
		pendingDelete = {
			path: row.path,
			kind: row.kind,
			fileCount: row.kind === 'directory' ? countFilesWithin(store.tree, row.path) : 1
		};
	};

	const confirmDelete = () => {
		const pending = pendingDelete;
		if (!pending) {
			return;
		}
		void runAction(async () => {
			await store.remove(pending.path);
			pendingDelete = null;
			onDeleted(pending.path);
			treeElement?.focus();
		});
	};

	const copyText = (text: string) => {
		void navigator.clipboard.writeText(text).catch((caught: unknown) => {
			actionError = `copying "${text}" to the clipboard: ${messageOf(caught)}`;
		});
	};

	const menuItems = (path: string | null): (ContextMenuItem | 'divider')[] => {
		const row = rowOf(path);
		const editable = !!row && !row.missing;
		return [
			{ label: 'New file…', action: () => void startCreate('file', path) },
			{ label: 'New folder…', action: () => void startCreate('directory', path) },
			'divider',
			{
				label: 'Rename…',
				shortcut: 'F2',
				disabled: !editable,
				action: () => void startRename(path)
			},
			{
				label: 'Delete…',
				shortcut: 'Del',
				danger: true,
				disabled: !editable,
				action: () => requestDelete(path)
			},
			'divider',
			{
				label: 'Copy relative path',
				disabled: !row,
				action: () => (row ? copyText(row.path) : undefined)
			},
			{
				label: 'Copy absolute path',
				disabled: !row,
				action: () => (row ? copyText(absolutePathOf(row.path)) : undefined)
			}
		];
	};

	const openMenu = (event: MouseEvent, path: string | null) => {
		event.preventDefault();
		event.stopPropagation();
		if (path) {
			select(path);
		}
		menu = { x: event.clientX, y: event.clientY, path };
	};

	const moveSelection = (offset: number) => {
		const rows = store.rows;
		const position = rows.findIndex((row) => row.path === store.selected);
		const next = rows[Math.min(rows.length - 1, Math.max(0, position + offset))];
		if (next) {
			select(next.path);
		}
	};

	const onTreeKeydown = (event: KeyboardEvent) => {
		const row = rowOf(store.selected);
		const handled = [
			'ArrowDown',
			'ArrowUp',
			'ArrowRight',
			'ArrowLeft',
			'Enter',
			'Home',
			'End',
			'F2',
			'Delete'
		];
		if (renamingPath !== null || !handled.includes(event.key)) {
			return;
		}
		event.preventDefault();
		if (event.key === 'ArrowDown') {
			moveSelection(row ? 1 : 0);
		} else if (event.key === 'ArrowUp') {
			moveSelection(-1);
		} else if (event.key === 'Home') {
			moveSelection(-store.rows.length);
		} else if (event.key === 'End') {
			moveSelection(store.rows.length);
		} else if (event.key === 'ArrowRight' && row?.kind === 'directory') {
			if (row.expanded) {
				moveSelection(1);
			} else {
				void store.toggle(row.path);
			}
		} else if (event.key === 'ArrowLeft' && row) {
			if (row.kind === 'directory' && row.expanded) {
				void store.toggle(row.path);
			} else if (parentOf(row.path)) {
				select(parentOf(row.path));
			}
		} else if (event.key === 'Enter' && row) {
			activateRow(row);
		} else if (event.key === 'F2') {
			void startRename(store.selected);
		} else if (event.key === 'Delete') {
			requestDelete(store.selected);
		}
	};

	const onInputKeydown = (event: KeyboardEvent, confirm: () => void, cancel: () => void) => {
		event.stopPropagation();
		if (event.key === 'Enter') {
			event.preventDefault();
			confirm();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			cancel();
			treeElement?.focus();
		}
	};
</script>

<div class="explorer">
	<header class="explorer-head">
		<span class="explorer-title">Files</span>
		<button
			class="head-btn"
			title="New file"
			aria-label="New file"
			onclick={() => startCreate('file', store.selected)}>+</button
		>
		<button
			class="head-btn"
			title="New folder"
			aria-label="New folder"
			onclick={() => startCreate('directory', store.selected)}
		>
			<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
				<path d="M1.5 4.5v8h13v-7h-6l-1.5-1.5h-5.5z M8 7v4 M6 9h4" />
			</svg>
		</button>
		<button
			class="head-btn"
			title="Refresh"
			aria-label="Refresh files"
			disabled={store.loading}
			onclick={() => store.refresh()}
		>
			<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
				<path d="M13 8a5 5 0 1 1-1.5-3.5 M13 2.5v3h-3" />
			</svg>
		</button>
		<button
			class="head-btn"
			title="Collapse all"
			aria-label="Collapse all folders"
			onclick={() => store.collapseAll()}
		>
			<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
				<path d="M4 6l4-3 4 3 M4 13l4-3 4 3" />
			</svg>
		</button>
	</header>

	{#if creating}
		<div class="create-bar">
			<span class="create-label"
				>New {creating.kind === 'file' ? 'file' : 'folder'}, path from the project root</span
			>
			<input
				class="create-input"
				bind:value={createDraft}
				placeholder={creating.kind === 'file' ? 'name.ts or folder/name.ts' : 'folder/name'}
				spellcheck="false"
				disabled={busy}
				onkeydown={(event) => onInputKeydown(event, confirmCreate, () => (creating = null))}
				onblur={() => {
					if (!busy && !createDraft.trim()) {
						creating = null;
					}
				}}
			/>
		</div>
	{/if}

	{#if store.error || actionError}
		<div class="explorer-error">{actionError || store.error}</div>
	{/if}
	{#if store.tree?.sourceNote}
		<div class="explorer-note" title={store.tree.sourceNote}>{store.tree.sourceNote}</div>
	{/if}

	<div
		class="tree"
		role="tree"
		aria-label="Project files"
		tabindex="0"
		bind:this={treeElement}
		onkeydown={onTreeKeydown}
		oncontextmenu={(event) => openMenu(event, null)}
	>
		{#if !store.tree && store.loading}
			<div class="tree-note">Loading files…</div>
		{/if}
		{#each store.rows as row (row.path)}
			{@const display = displayStateOf(statuses[row.path], row)}
			<div
				class="row tone-{display.tone}"
				class:directory={row.kind === 'directory'}
				class:selected={store.selected === row.path}
				class:active={activePath === row.path}
				class:missing={row.missing}
				class:changed-directory={row.kind === 'directory' && store.changed.has(row.path)}
				role="treeitem"
				tabindex="-1"
				aria-selected={store.selected === row.path}
				aria-expanded={row.kind === 'directory' ? row.expanded : undefined}
				title={display.title || row.path}
				data-path={row.path}
				style:padding-left="{0.5 + row.depth * 0.875}rem"
				onclick={() => activateRow(row)}
				onkeydown={(event) => {
					if (event.key === 'Enter') {
						event.stopPropagation();
						activateRow(row);
					}
				}}
				oncontextmenu={(event) => openMenu(event, row.path)}
			>
				<span class="chevron">{row.kind === 'directory' ? (row.expanded ? '▾' : '▸') : ''}</span>
				{#if renamingPath === row.path}
					<input
						class="rename-input"
						bind:value={renameDraft}
						spellcheck="false"
						disabled={busy}
						onclick={(event) => event.stopPropagation()}
						onkeydown={(event) => onInputKeydown(event, confirmRename, () => (renamingPath = null))}
						onblur={() => {
							if (!busy) {
								renamingPath = null;
							}
						}}
					/>
				{:else}
					<span class="name">{row.name}</span>
				{/if}
				{#if display.stagedLetter}
					<span class="badge staged" title="Staged">{display.stagedLetter}</span>
				{/if}
				{#if display.unstagedLetter}
					<span class="badge" title="Not staged">{display.unstagedLetter}</span>
				{/if}
			</div>
		{/each}
	</div>
</div>

{#if menu}
	<ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.path)} onClose={() => (menu = null)} />
{/if}

{#if pendingDelete}
	<Modal
		title="Delete"
		label="Confirm delete"
		maxWidth="460px"
		locked={busy}
		onClose={() => (pendingDelete = null)}
	>
		<div class="delete-body">
			<p>
				Permanently delete <code>{pendingDelete.path}</code>{pendingDelete.kind === 'directory'
					? ` and the ${pendingDelete.fileCount} file${pendingDelete.fileCount === 1 ? '' : 's'} inside it`
					: ''}?
			</p>
			<p class="delete-hint">
				This does not use the Recycle Bin. Tracked files can be restored with git.
			</p>
			{#if actionError}
				<p class="explorer-error">{actionError}</p>
			{/if}
		</div>
		{#snippet footer()}
			<button class="dialog-btn" disabled={busy} onclick={() => (pendingDelete = null)}
				>Cancel</button
			>
			<button class="dialog-btn danger" disabled={busy} onclick={confirmDelete}>
				{busy ? 'Deleting…' : 'Delete'}
			</button>
		{/snippet}
	</Modal>
{/if}

<style>
	.explorer {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--surface);
	}

	.explorer-head {
		display: flex;
		align-items: center;
		gap: 0.125rem;
		padding: 0.375rem 0.5rem 0.375rem 0.75rem;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.explorer-title {
		margin-right: auto;
		font-size: 0.72rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.head-btn {
		width: 24px;
		height: 24px;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 4px;
		color: var(--text-dim);
		font-size: 1rem;
	}

	.head-btn svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.head-btn:hover:not(:disabled) {
		background: var(--accent-bg);
		color: var(--accent);
	}

	.head-btn:disabled {
		opacity: 0.4;
	}

	.create-bar {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.create-label {
		font-size: 0.7rem;
		color: var(--text-dim);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.create-input,
	.rename-input {
		width: 100%;
		min-width: 0;
		background: var(--bg);
		border: 1px solid var(--accent-muted);
		border-radius: 3px;
		color: var(--text);
		font-family: 'Courier New', monospace;
		font-size: 0.78rem;
		padding: 0.1rem 0.375rem;
		outline: none;
	}

	.explorer-error {
		padding: 0.375rem 0.75rem;
		color: var(--accent);
		font-size: 0.72rem;
		font-family: 'Courier New', monospace;
		white-space: pre-wrap;
		word-break: break-word;
	}

	.explorer-note {
		padding: 0.25rem 0.75rem;
		color: var(--text-ghost);
		font-size: 0.7rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		border-bottom: 1px solid var(--border-2);
	}

	.tree {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 0.25rem 0;
		outline: none;
	}

	.tree-note {
		padding: 0.75rem;
		color: var(--text-ghost);
		font-size: 0.78rem;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		padding-right: 0.5rem;
		height: 22px;
		font-size: 0.8rem;
		color: var(--text);
		cursor: pointer;
		white-space: nowrap;
		user-select: none;
	}

	.row:hover {
		background: var(--accent-soft);
	}

	.row.active {
		background: var(--accent-soft);
	}

	.row.selected {
		background: var(--accent-bg);
	}

	.tree:focus-visible .row.selected {
		outline: 1px solid var(--accent-muted);
		outline-offset: -1px;
	}

	.chevron {
		width: 0.75rem;
		flex-shrink: 0;
		color: var(--text-ghost);
		font-size: 0.7rem;
		text-align: center;
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
		flex: 1;
	}

	.row.directory .name {
		color: var(--text-2);
	}

	.row.changed-directory .name {
		color: var(--git-modified);
		opacity: 0.85;
	}

	.row.tone-added {
		--tone-color: var(--git-added);
	}

	.row.tone-modified,
	.row.tone-renamed {
		--tone-color: var(--git-modified);
	}

	.row.tone-deleted {
		--tone-color: var(--git-deleted);
	}

	.row.tone-untracked {
		--tone-color: var(--git-untracked);
	}

	.row.tone-conflicted {
		--tone-color: var(--git-conflicted);
	}

	.row.tone-ignored {
		--tone-color: var(--git-ignored);
	}

	.row:not(.tone-clean) .name,
	.row.tone-ignored .chevron {
		color: var(--tone-color);
	}

	.row.tone-conflicted .name {
		font-weight: 600;
	}

	.row.missing .name {
		text-decoration: line-through;
		cursor: default;
	}

	.badge {
		flex-shrink: 0;
		min-width: 1rem;
		padding: 0 0.2rem;
		border-radius: 3px;
		font-family: 'Courier New', monospace;
		font-size: 0.68rem;
		font-weight: 700;
		text-align: center;
		color: var(--tone-color, var(--text-dim));
	}

	.badge.staged {
		background: var(--tone-color, var(--text-dim));
		color: var(--surface);
	}

	.delete-body {
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		font-size: 0.85rem;
		color: var(--text-2);
	}

	.delete-body code {
		font-family: 'Courier New', monospace;
		color: var(--text);
	}

	.delete-hint {
		color: var(--text-dim);
		font-size: 0.78rem;
	}

	.dialog-btn {
		margin-left: auto;
		padding: 0.3rem 0.875rem;
		border: 1px solid var(--border);
		border-radius: 5px;
		background: var(--surface-2);
		color: var(--text-2);
		font-size: 0.8rem;
	}

	.dialog-btn + .dialog-btn {
		margin-left: 0;
	}

	.dialog-btn.danger {
		border-color: var(--git-deleted);
		color: var(--git-deleted);
	}

	.dialog-btn:disabled {
		opacity: 0.5;
	}
</style>
