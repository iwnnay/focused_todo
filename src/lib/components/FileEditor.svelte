<script lang="ts">
	import { onMount } from 'svelte';
	import CodeEditor from './code-editor/CodeEditor.svelte';
	import SaveConflictBar from './SaveConflictBar.svelte';
	import { fileApi } from '$lib/file-api';
	import type {
		CodeEditorCallbacks,
		CodeEditorController,
		EditorDocument
	} from './code-editor/code-editor-binding';
	import type { Eol } from '$lib/server/text-files';

	let {
		projectId,
		filePath,
		range,
		onClose,
		dirty = $bindable(false)
	}: {
		projectId: string;
		filePath: string;
		range: string;
		/** Called when the editor should leave the page; didSave reports whether any write happened. */
		onClose: (didSave: boolean) => void;
		dirty?: boolean;
	} = $props();

	type Phase = 'loading' | 'error' | 'ready';
	let phase = $state<Phase>('loading');
	let loadError = $state('');
	let statusMessage = $state('');
	let conflictMessage = $state<string | null>(null);
	let saving = $state(false);
	let editorFile = $state<EditorDocument | null>(null);

	let controller: CodeEditorController | null = null;
	let baseHash = '';
	let eol: Eol = 'lf';
	let didSave = false;

	const save = async (options: { force?: boolean } = {}): Promise<boolean> => {
		const content = controller?.textOf(filePath) ?? null;
		if (saving || phase !== 'ready' || !controller || content === null) {
			return false;
		}
		saving = true;
		statusMessage = '';
		try {
			const outcome = await fileApi.saveDiffMember({
				projectId,
				path: filePath,
				range,
				content,
				eol,
				baseHash,
				force: options.force ?? false
			});
			if (outcome.kind === 'conflict') {
				conflictMessage = outcome.message;
				return false;
			}
			baseHash = outcome.baseHash;
			conflictMessage = null;
			didSave = true;
			controller.markSaved(filePath);
			statusMessage = `saved ${new Date().toLocaleTimeString()}`;
			return true;
		} catch (caught) {
			statusMessage = caught instanceof Error ? caught.message : `saving "${filePath}": ${caught}`;
			return false;
		} finally {
			saving = false;
		}
	};

	const requestClose = (options: { force: boolean }) => {
		if (dirty && !options.force) {
			statusMessage = `"${filePath}" has unsaved changes — :w to save, :q! to discard`;
			return;
		}
		onClose(didSave);
	};

	const handleCloseClick = () => {
		if (dirty && !confirm(`Discard unsaved changes to ${filePath}?`)) {
			return;
		}
		onClose(didSave);
	};

	const callbacks: CodeEditorCallbacks = {
		save: () => save(),
		requestClose: (_key, options) => requestClose(options),
		dirtyChanged: (_key, value) => (dirty = value)
	};

	onMount(() => {
		let cancelled = false;
		fileApi
			.read(projectId, filePath)
			.then((file) => {
				if (cancelled) {
					return;
				}
				baseHash = file.baseHash;
				eol = file.eol;
				editorFile = { key: filePath, filePath, doc: file.content, readOnly: false };
				phase = 'ready';
			})
			.catch((caught: unknown) => {
				if (cancelled) {
					return;
				}
				loadError =
					caught instanceof Error
						? caught.message
						: `reading file "${filePath}" for the editor: ${caught}`;
				phase = 'error';
			});
		return () => {
			cancelled = true;
		};
	});
</script>

<svelte:window
	onbeforeunload={(event) => {
		if (dirty) {
			event.preventDefault();
		}
	}}
/>

<div class="file-editor">
	<div class="editor-toolbar">
		<span class="dirty-dot" class:visible={dirty} title="Unsaved changes">●</span>
		<span class="editor-status">{statusMessage}</span>
		<button class="editor-btn" onclick={() => save()} disabled={saving || !dirty}>
			{saving ? 'Saving…' : 'Save'}
		</button>
		<button class="editor-btn" onclick={handleCloseClick}>Close</button>
	</div>

	{#if conflictMessage}
		<SaveConflictBar
			message={conflictMessage}
			onOverwrite={() => save({ force: true })}
			onKeepEditing={() => (conflictMessage = null)}
			onDiscard={() => onClose(didSave)}
		/>
	{/if}

	{#if phase === 'loading'}
		<div class="editor-note">Loading {filePath}…</div>
	{:else if phase === 'error'}
		<div class="editor-note error">{loadError}</div>
	{/if}

	<div class="editor-host">
		<CodeEditor file={editorFile} {callbacks} autofocus onReady={(ready) => (controller = ready)} />
	</div>
</div>

<style>
	.file-editor {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	.editor-toolbar {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 1rem;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
	}

	.dirty-dot {
		color: transparent;
		font-size: 0.75rem;
		transition: color 0.15s;
	}

	.dirty-dot.visible {
		color: var(--accent);
	}

	.editor-status {
		flex: 1;
		font-size: 0.75rem;
		color: var(--text-dim);
		font-family: 'Courier New', monospace;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.editor-btn {
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 4px;
		color: var(--text-2);
		font-size: 0.75rem;
		padding: 0.2rem 0.625rem;
		transition:
			background 0.15s,
			color 0.15s,
			border-color 0.15s;
	}

	.editor-btn:hover:not(:disabled) {
		background: var(--accent-bg);
		border-color: var(--accent-muted);
		color: var(--accent);
	}

	.editor-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.editor-note {
		padding: 1rem;
		font-size: 0.8125rem;
		color: var(--text-ghost);
	}

	.editor-note.error {
		color: var(--accent);
		font-family: 'Courier New', monospace;
		white-space: pre-wrap;
	}

	.editor-host {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
</style>
