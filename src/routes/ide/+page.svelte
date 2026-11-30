<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import CodeSearchModal from '$lib/components/CodeSearchModal.svelte';
	import ProjectPicker from '$lib/components/ProjectPicker.svelte';
	import SplitResizer from '$lib/components/SplitResizer.svelte';
	import FileExplorer from '$lib/ide/FileExplorer.svelte';
	import EditorPane from '$lib/ide/EditorPane.svelte';
	import QuickOpenModal from '$lib/ide/QuickOpenModal.svelte';
	import UsagesPopup from '$lib/ide/UsagesPopup.svelte';
	import { LanguageClient } from '$lib/ide/language-client.svelte';
	import { ExplorerStore } from '$lib/ide/explorer-store.svelte';
	import { IdeWorkspace, isPaneDirection, type PaneEdge } from '$lib/ide/ide-workspace.svelte';
	import { projectsManager } from '$lib/projects-manager.svelte';
	import {
		windowCommandKeys,
		type EditorReveal,
		type EditorWordRequest,
		type HoverContent,
		type WindowCommand
	} from '$lib/components/code-editor/code-editor-binding';
	import type { LanguageLocation } from '$lib/server/typescript-queries';
	import type { CodeSearchMatch } from '$lib/server/code-search';
	import type { PageData } from './$types';

	type UsageList = { title: string; locations: LanguageLocation[]; truncated: boolean };

	let { data }: { data: PageData } = $props();

	const projectStorageKey = 'ide_projectId';
	const explorerWidthKey = 'ide_explorer_width';
	const splitHeightKey = 'ide_split_height';
	const splitWidthKey = 'ide_split_width';
	const paneEdges: Partial<Record<WindowCommand, PaneEdge>> = {
		moveToTop: 'top',
		moveToBottom: 'bottom',
		moveToLeft: 'left',
		moveToRight: 'right'
	};
	const focusRefreshGapMilliseconds = 2000;
	const panePrefixTimeoutMilliseconds = 1500;
	const searchQueryLimit = 200;

	let explorerWidth = $state(280);
	let topPaneHeight = $state(360);
	let editorAreaHeight = $state(0);
	let leftPaneWidth = $state(560);
	let editorAreaWidth = $state(0);
	let resizingExplorer = $state(false);
	let resizingPanes = $state(false);
	let showHelp = $state(false);
	let quickOpenVisible = $state(false);
	let searchQuery = $state<string | null>(null);
	let usageList = $state<UsageList | null>(null);
	let panePrefixPending = $state(false);
	let panePrefixTimer: ReturnType<typeof setTimeout> | null = null;
	let lastFocusRefresh = 0;

	const projectId = $derived(
		data.projects.some((entry) => entry.id === data.requestedProjectId)
			? data.requestedProjectId
			: ''
	);
	const explorer = $derived(projectId ? new ExplorerStore(projectId) : null);
	const workspace = $derived(projectId ? new IdeWorkspace(projectId) : null);
	const languageClient = $derived(projectId ? new LanguageClient(projectId) : null);
	const activePath = $derived(workspace?.focusedPane.active ?? null);
	const recentPaths = $derived(
		workspace
			? [
					...new Set([
						...(activePath ? [activePath] : []),
						...workspace.panes.flatMap((pane) => pane.tabs)
					])
				]
			: []
	);

	const rememberProject = (id: string) => {
		try {
			localStorage.setItem(projectStorageKey, id);
		} catch {
			return;
		}
	};

	const savedProjectId = (): string | null => {
		try {
			return localStorage.getItem(projectStorageKey);
		} catch {
			return null;
		}
	};

	const selectProject = (id: string) => {
		if (
			workspace?.anyDirty &&
			!confirm('Discard unsaved changes in open files and switch project?')
		) {
			return;
		}
		rememberProject(id);
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(`${resolve('/ide')}?projectId=${encodeURIComponent(id)}`);
	};

	const startProject = async (nextExplorer: ExplorerStore, nextWorkspace: IdeWorkspace) => {
		const initialPath = untrack(() => data.initialPath);
		const initialLine = untrack(() => data.initialLine);
		nextWorkspace.onFileSaved = () => void nextExplorer.refresh();
		rememberProject(nextExplorer.projectId);
		await nextExplorer.refresh();
		if (untrack(() => explorer) !== nextExplorer) {
			return;
		}
		await nextWorkspace.restore((path) => nextExplorer.isOpenableFile(path));
		if (initialPath && nextExplorer.isOpenableFile(initialPath)) {
			await nextWorkspace.openFile(initialPath, {
				reveal: initialLine ? { line: initialLine } : undefined
			});
		}
	};

	const openSearch = (text: string) => {
		searchQuery = (text.split('\n')[0] ?? '').slice(0, searchQueryLimit);
	};

	const openAndFocus = async (path: string, reveal: EditorReveal | undefined) => {
		const current = workspace;
		if (!current) {
			return;
		}
		await current.openFile(path, { reveal });
		await tick();
		current.focusEditor(current.focusedPaneId);
	};

	const openSearchMatch = (match: CodeSearchMatch) => {
		searchQuery = null;
		void openAndFocus(match.path, { line: match.line, column: match.column });
	};

	const openQuickPick = (path: string, line: number | null) => {
		void openAndFocus(path, line ? { line } : undefined);
	};

	const openLocation = (path: string, symbol: string, location: LanguageLocation | undefined) => {
		if (!location) {
			return;
		}
		if (!location.insideRoot) {
			workspace?.setStatus(
				path,
				`${symbol || 'that'} is defined outside the project: ${location.path}:${location.line}`
			);
			return;
		}
		void openAndFocus(location.path, { line: location.line, column: location.column });
	};

	const searchForWord = (request: EditorWordRequest) => {
		if (request.word) {
			openSearch(request.word);
		}
	};

	const goToDefinition = async (path: string, request: EditorWordRequest) => {
		const current = workspace;
		const client = languageClient;
		const content = current?.textOf(path) ?? null;
		let answer: Awaited<ReturnType<LanguageClient['navigate']>>;
		if (!current || !client || content === null || client.isUnsupported(path)) {
			searchForWord(request);
			return;
		}
		try {
			answer = await client.navigate(path, content, request.offset);
		} catch (caught) {
			current.setStatus(
				path,
				`TypeScript lookup failed, searched instead: ${caught instanceof Error ? caught.message : String(caught)}`
			);
			searchForWord(request);
			return;
		}
		if (!answer.supported || answer.kind !== 'navigate' || answer.target === 'none') {
			searchForWord(request);
			return;
		}
		if (answer.target === 'definition') {
			openLocation(path, answer.symbol, answer.locations[0]);
			return;
		}
		if (answer.locations.length === 0) {
			current.setStatus(path, `no usages of ${answer.symbol} found`);
			return;
		}
		usageList = {
			title:
				answer.target === 'usages'
					? `Usages of ${answer.symbol} (${answer.locations.length}${answer.truncated ? '+' : ''})`
					: `Definitions of ${answer.symbol}`,
			locations: answer.locations,
			truncated: answer.truncated
		};
	};

	const hoverInfo = (path: string, request: EditorWordRequest): Promise<HoverContent | null> => {
		const content = workspace?.textOf(path) ?? null;
		return languageClient && content !== null
			? languageClient.hover(path, content, request.offset)
			: Promise.resolve(null);
	};

	const reportOnActiveFile = (message: string) => {
		const active = workspace?.focusedPane.active;
		if (workspace && active) {
			workspace.setStatus(active, message);
		}
	};

	const runWindowCommand = (command: WindowCommand, argument: string | null) => {
		const current = workspace;
		const edge = paneEdges[command];
		if (!current) {
			return;
		}
		if (command === 'split' || command === 'verticalSplit') {
			if (argument && !explorer?.isOpenableFile(argument)) {
				reportOnActiveFile(
					`:${command === 'split' ? 'split' : 'vsplit'} ${argument} — no file at that path in this project`
				);
				return;
			}
			void current
				.split(argument, command === 'split' ? 'rows' : 'columns')
				.then(() => current.focusEditor(current.focusedPaneId));
			return;
		}
		if (edge) {
			if (!current.movePane(current.focusedPaneId, edge)) {
				reportOnActiveFile('moving a pane needs a split — there is only one pane');
				return;
			}
			void tick().then(() => current.focusEditor(current.focusedPaneId));
			return;
		}
		if (command === 'close') {
			if (!current.isSplit) {
				reportOnActiveFile(':close — this is the only pane');
				return;
			}
			current.closePane(current.focusedPaneId);
			current.focusEditor(current.focusedPaneId);
			return;
		}
		if (command === 'only') {
			current.keepOnly(current.focusedPaneId);
			current.focusEditor(current.focusedPaneId);
			return;
		}
		const target = isPaneDirection(command) ? current.focusPane(command) : null;
		if (target) {
			current.focusEditor(target);
		}
	};

	const clearPanePrefix = () => {
		panePrefixPending = false;
		if (panePrefixTimer !== null) {
			clearTimeout(panePrefixTimer);
			panePrefixTimer = null;
		}
	};

	const claim = (event: KeyboardEvent) => {
		event.preventDefault();
		event.stopPropagation();
	};

	const onWindowKeydownCapture = (event: KeyboardEvent) => {
		const modifier = event.ctrlKey || event.metaKey;
		const key = event.key.toLowerCase();
		const prefixCommand = windowCommandKeys[event.key];
		const historyArrow = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
		if (!workspace || ['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) {
			return;
		}
		if (panePrefixPending) {
			clearPanePrefix();
			if (prefixCommand || event.key === 'Escape') {
				claim(event);
			}
			if (prefixCommand) {
				runWindowCommand(prefixCommand, null);
			}
			return;
		}
		if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'Space') {
			claim(event);
			panePrefixPending = true;
			panePrefixTimer = setTimeout(clearPanePrefix, panePrefixTimeoutMilliseconds);
		} else if (modifier && !event.altKey && !event.shiftKey && key === 'p') {
			claim(event);
			quickOpenVisible = true;
		} else if (modifier && event.shiftKey && !event.altKey && key === 'f') {
			claim(event);
			openSearch(workspace.selectedText());
		} else if (event.ctrlKey && event.altKey && !event.shiftKey && historyArrow) {
			claim(event);
			void workspace.navigate(event.key === 'ArrowLeft' ? 'back' : 'forward');
		}
	};

	const refreshOnFocus = () => {
		const now = Date.now();
		if (!explorer || now - lastFocusRefresh < focusRefreshGapMilliseconds) {
			return;
		}
		lastFocusRefresh = now;
		void explorer.refresh();
		void workspace?.checkDiskChanges();
	};

	onMount(() => {
		const saved = savedProjectId();
		const fallback =
			(saved && data.projects.some((entry) => entry.id === saved) ? saved : null) ??
			data.projects[0]?.id ??
			null;
		if (!projectId && fallback) {
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			void goto(`${resolve('/ide')}?projectId=${encodeURIComponent(fallback)}`, {
				replaceState: true
			});
		}
		return clearPanePrefix;
	});

	$effect(() => {
		const currentExplorer = explorer;
		const currentWorkspace = workspace;
		if (currentExplorer && currentWorkspace) {
			void untrack(() => startProject(currentExplorer, currentWorkspace));
		}
	});

	$effect(() => {
		const path = activePath;
		if (path && explorer) {
			untrack(() => explorer?.reveal(path));
		}
	});
</script>

<svelte:window
	onkeydowncapture={onWindowKeydownCapture}
	onfocus={refreshOnFocus}
	onbeforeunload={(event) => {
		if (workspace?.anyDirty) {
			event.preventDefault();
		}
	}}
/>

<div class="ide-page">
	<header class="topbar">
		<span class="page-title">IDE</span>
		<ProjectPicker
			projects={data.projects}
			selectedId={projectId}
			onSelect={selectProject}
			showChanges
		/>
		{#if workspace}
			<div class="topbar-group">
				<button
					class="topbar-btn icon"
					title="Back (Ctrl+Alt+Left)"
					aria-label="Go back"
					disabled={!workspace.historyState.canGoBack}
					onclick={() => workspace?.navigate('back')}>←</button
				>
				<button
					class="topbar-btn icon"
					title="Forward (Ctrl+Alt+Right)"
					aria-label="Go forward"
					disabled={!workspace.historyState.canGoForward}
					onclick={() => workspace?.navigate('forward')}>→</button
				>
			</div>
			<button class="topbar-btn" title="Ctrl+P" onclick={() => (quickOpenVisible = true)}
				>Go to file</button
			>
			<button
				class="topbar-btn"
				title="Ctrl+Shift+F"
				onclick={() => openSearch(workspace?.selectedText() ?? '')}>Find in files</button
			>
			{#if workspace.isSplit}
				<button
					class="topbar-btn"
					title=":close or Ctrl+Space c"
					onclick={() => runWindowCommand('close', null)}>Unsplit</button
				>
			{:else}
				<button
					class="topbar-btn"
					title=":sp or Ctrl+Space s"
					onclick={() => runWindowCommand('split', null)}>Split down</button
				>
				<button
					class="topbar-btn"
					title=":vsp or Ctrl+Space v"
					onclick={() => runWindowCommand('verticalSplit', null)}>Split right</button
				>
			{/if}
		{/if}
		<span class="spacer"></span>
		{#if languageClient?.busyLabel}
			<span class="language-status">{languageClient.busyLabel}</span>
		{/if}
		{#if panePrefixPending}
			<span class="prefix-hint"
				>Ctrl+Space — h/j/k/l go, H/J/K/L move pane, s/v split, c close, o only</span
			>
		{/if}
		<div class="help-wrap">
			<button class="topbar-btn" aria-expanded={showHelp} onclick={() => (showHelp = !showHelp)}>
				Keys
			</button>
			{#if showHelp}
				<div class="help-popover" role="dialog" aria-label="Editor keys">
					<dl>
						<dt>Ctrl+S, :w</dt>
						<dd>Save</dd>
						<dt>Ctrl+P</dt>
						<dd>Go to file (name:line jumps to a line)</dd>
						<dt>Ctrl+Shift+F</dt>
						<dd>Find in files</dd>
						<dt>Ctrl+click</dt>
						<dd>Go to definition; on a definition, list its usages (TS, JS and Svelte files)</dd>
						<dt>Hover</dt>
						<dd>Type, docs and const value (TS, JS and Svelte files)</dd>
						<dt>Ctrl+Alt+← / →</dt>
						<dd>Back / forward through where you've been</dd>
						<dt>:sp [file], :vsp [file]</dt>
						<dd>Split into top/bottom or left/right panes</dd>
						<dt>Ctrl+Space h / j / k / l</dt>
						<dd>Go to the pane left / below / above / right (also :wincmd)</dd>
						<dt>Ctrl+Space H / J / K / L</dt>
						<dd>Move this pane to the far left / bottom / top / right</dd>
						<dt>Ctrl+Space s / v / c / o</dt>
						<dd>Split down, split right, close this pane, keep only this pane</dd>
						<dt>:close, :only</dt>
						<dd>Close this pane, keep only this pane</dd>
						<dt>Ctrl+C / X / V</dt>
						<dd>Copy, cut, paste (system clipboard)</dd>
						<dt>Ctrl+Q</dt>
						<dd>Vim visual block</dd>
						<dt>Ctrl+F</dt>
						<dd>Find in file</dd>
						<dt>:bn, :bp</dt>
						<dd>Next / previous tab</dd>
						<dt>:q, :q!</dt>
						<dd>Close tab / close and discard</dd>
						<dt>Middle-click tab</dt>
						<dd>Close tab</dd>
						<dt>F2, Del</dt>
						<dd>Rename, delete in the explorer</dd>
					</dl>
				</div>
			{/if}
		</div>
	</header>

	{#if data.projects.length === 0}
		<div class="page-note">
			<p>No projects yet.</p>
			<button class="topbar-btn" onclick={() => projectsManager.show()}>Add a project…</button>
		</div>
	{:else if explorer && workspace}
		<div class="body" class:resizing={resizingExplorer || resizingPanes}>
			<aside class="explorer-column" style:width="{explorerWidth}px">
				<FileExplorer
					store={explorer}
					{activePath}
					onOpen={(path) => workspace?.openFile(path)}
					onRenamed={(oldPath, newPath) => workspace?.pathRenamed(oldPath, newPath)}
					onDeleted={(path) => workspace?.pathDeleted(path)}
				/>
			</aside>
			<SplitResizer
				orientation="columns"
				bind:value={explorerWidth}
				bind:dragging={resizingExplorer}
				minimum={180}
				maximum={640}
				label="Resize file explorer"
				storageKey={explorerWidthKey}
			/>
			<main
				class="editor-area"
				class:columns={workspace.layout === 'columns'}
				bind:clientHeight={editorAreaHeight}
				bind:clientWidth={editorAreaWidth}
			>
				{#each workspace.panes as pane, paneIndex (pane.id)}
					{#if paneIndex > 0 && workspace.layout === 'columns'}
						<SplitResizer
							orientation="columns"
							bind:value={leftPaneWidth}
							bind:dragging={resizingPanes}
							minimum={200}
							maximum={Math.max(240, editorAreaWidth - 200)}
							label="Resize editor panes"
							storageKey={splitWidthKey}
						/>
					{:else if paneIndex > 0}
						<SplitResizer
							orientation="rows"
							bind:value={topPaneHeight}
							bind:dragging={resizingPanes}
							minimum={120}
							maximum={Math.max(160, editorAreaHeight - 120)}
							label="Resize editor panes"
							storageKey={splitHeightKey}
						/>
					{/if}
					<div
						class="pane-slot"
						style:flex={workspace.isSplit && paneIndex === 0
							? `0 0 ${workspace.layout === 'columns' ? leftPaneWidth : topPaneHeight}px`
							: '1 1 0'}
					>
						<EditorPane
							{workspace}
							paneId={pane.id}
							onWindowCommand={runWindowCommand}
							onDefinitionRequested={goToDefinition}
							onHoverRequested={hoverInfo}
						/>
					</div>
				{/each}
			</main>
		</div>
	{:else}
		<div class="page-note">Choose a project to start.</div>
	{/if}
</div>

{#if quickOpenVisible && explorer}
	<QuickOpenModal
		files={explorer.quickOpenFiles}
		ignoredPaths={explorer.ignoredFileSet}
		{recentPaths}
		onOpen={openQuickPick}
		onClose={() => (quickOpenVisible = false)}
	/>
{/if}

{#if usageList}
	<UsagesPopup
		title={usageList.title}
		locations={usageList.locations}
		truncated={usageList.truncated}
		onOpen={(location) => openLocation(location.path, '', location)}
		onClose={() => (usageList = null)}
	/>
{/if}

{#if searchQuery !== null && projectId}
	<CodeSearchModal
		{projectId}
		initialQuery={searchQuery}
		onOpenMatch={openSearchMatch}
		onClose={() => (searchQuery = null)}
	/>
{/if}

<style>
	.ide-page {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		overflow: hidden;
		background: var(--bg);
		color: var(--text);
	}

	.topbar {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem 1rem;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
		flex-shrink: 0;
		min-height: 46px;
	}

	.page-title {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-muted);
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}

	.spacer {
		flex: 1;
	}

	.topbar-btn {
		padding: 0.25rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 5px;
		background: var(--surface-2);
		color: var(--text-2);
		font-size: 0.78rem;
	}

	.topbar-btn:hover:not(:disabled),
	.topbar-btn[aria-expanded='true'] {
		border-color: var(--accent-muted);
		background: var(--accent-bg);
		color: var(--accent);
	}

	.help-wrap {
		position: relative;
	}

	.help-popover {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 50;
		width: 320px;
		padding: 0.75rem 0.875rem;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 8px;
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.5);
		font-size: 0.78rem;
	}

	.help-popover dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.3rem 0.875rem;
	}

	.help-popover dt {
		font-family: 'Courier New', monospace;
		color: var(--text);
		white-space: nowrap;
	}

	.help-popover dd {
		color: var(--text-muted);
	}

	.body {
		display: flex;
		flex: 1;
		min-height: 0;
		overflow: hidden;
	}

	.body.resizing {
		user-select: none;
	}

	.explorer-column {
		flex-shrink: 0;
		min-width: 0;
		overflow: hidden;
	}

	.editor-area {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.page-note {
		margin: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.75rem;
		color: var(--text-dim);
		font-size: 0.875rem;
	}

	.topbar-group {
		display: flex;
		gap: 0.25rem;
	}

	.topbar-btn.icon {
		padding: 0.2rem 0.5rem;
	}

	.topbar-btn:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.prefix-hint {
		padding: 0.15rem 0.5rem;
		border: 1px solid var(--accent-muted);
		border-radius: 4px;
		background: var(--accent-bg);
		color: var(--accent);
		font-family: 'Courier New', monospace;
		font-size: 0.72rem;
	}

	.language-status {
		color: var(--text-dim);
		font-size: 0.75rem;
	}

	.pane-slot {
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}

	.editor-area.columns {
		flex-direction: row;
	}
</style>
