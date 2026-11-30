<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import type { TransactionSpec } from '@codemirror/state';
	import type {
		CodeEditorCallbacks,
		CodeEditorController,
		EditorDocument,
		KeyedEditorReveal
	} from './code-editor-binding';
	import type { CodeEditorHandle, EditorSnapshot } from './code-editor-core';

	type CoreModule = typeof import('./code-editor-core');

	let {
		file,
		callbacks = {},
		reveal = null,
		highlightTerm = null,
		autofocus = false,
		onReady
	}: {
		file: EditorDocument | null;
		callbacks?: CodeEditorCallbacks;
		reveal?: KeyedEditorReveal | null;
		highlightTerm?: string | null;
		autofocus?: boolean;
		onReady?: (controller: CodeEditorController) => void;
	} = $props();

	const snapshots = new SvelteMap<string, EditorSnapshot>();
	const callbackHolder = { current: untrack(() => callbacks) };
	const currentCallbacks = () => callbackHolder.current;

	let host: HTMLDivElement;
	let core: CoreModule | null = null;
	let handle: CodeEditorHandle | null = null;
	let activeKey: string | null = null;
	let lastRevealNonce: number | null = null;
	let ready = $state(false);
	let loadError = $state('');

	const stateOf = (key: string) =>
		key === activeKey && handle ? handle.view.state : (snapshots.get(key)?.state ?? null);

	const applySpec = (key: string, spec: TransactionSpec) => {
		const snapshot = snapshots.get(key);
		const wasDirty = snapshot && core ? core.isStateDirty(snapshot.state) : false;
		const nextState = snapshot ? snapshot.state.update(spec).state : null;
		if (key === activeKey && handle) {
			handle.view.dispatch(spec);
			return;
		}
		if (!snapshot || !nextState || !core) {
			return;
		}
		snapshots.set(key, { state: nextState, scroll: snapshot.scroll });
		if (wasDirty !== core.isStateDirty(nextState)) {
			currentCallbacks().dirtyChanged?.(key, !wasDirty);
		}
	};

	const syncActiveSettings = (next: EditorDocument, swapped: boolean) => {
		if (!handle || !core) {
			return;
		}
		if (handle.view.state.readOnly !== next.readOnly) {
			handle.view.dispatch(core.readOnlySpec(next.readOnly));
		}
		if (swapped) {
			handle.view.dispatch(core.highlightTermSpec(untrack(() => highlightTerm)));
		}
	};

	const snapshotFor = (module: CoreModule, next: EditorDocument): EditorSnapshot =>
		snapshots.get(next.key) ?? {
			state: module.createEditorState({
				file: next,
				callbacks: currentCallbacks,
				highlightTerm: untrack(() => highlightTerm)
			}),
			scroll: null
		};

	const showFile = (next: EditorDocument) => {
		const alreadyShown = handle !== null && activeKey === next.key;
		if (!core) {
			return;
		}
		if (alreadyShown) {
			syncActiveSettings(next, false);
			return;
		}
		if (!handle) {
			handle = core.createCodeEditor({ parent: host, state: snapshotFor(core, next).state });
			activeKey = next.key;
			snapshots.delete(next.key);
			if (autofocus) {
				handle.focus();
			}
			return;
		}
		const previous = handle.swapState(snapshotFor(core, next));
		if (activeKey !== null) {
			snapshots.set(activeKey, previous);
		}
		snapshots.delete(next.key);
		activeKey = next.key;
		syncActiveSettings(next, true);
	};

	const controller: CodeEditorController = {
		activeKey: () => activeKey,
		textOf: (key) => stateOf(key)?.doc.toString() ?? null,
		isDirty: (key) => {
			const state = stateOf(key);
			return state && core ? core.isStateDirty(state) : false;
		},
		selectedText: (key) => {
			const state = stateOf(key);
			return state && core ? core.selectedText(state) : '';
		},
		cursorOf: (key) => {
			const state = stateOf(key);
			return state && core ? core.cursorLocation(state) : null;
		},
		markSaved: (key) => {
			if (core) {
				applySpec(key, core.markSavedSpec());
			}
		},
		replaceDocument: (key, text, options) => {
			const state = stateOf(key);
			if (state && core) {
				applySpec(key, core.replaceDocumentSpec(state, text, options));
			}
		},
		applyExternalChanges: (key, changes) => {
			if (core) {
				applySpec(key, core.externalChangesSpec(changes));
			}
		},
		forget: (key) => {
			snapshots.delete(key);
			if (key === activeKey) {
				activeKey = null;
			}
		},
		renameKey: (oldKey, newKey, newPath) => {
			const snapshot = snapshots.get(oldKey);
			const spec = core
				? core.rebindSpec({ key: newKey, filePath: newPath, callbacks: currentCallbacks })
				: null;
			if (!spec) {
				return;
			}
			if (oldKey === activeKey && handle) {
				handle.view.dispatch(spec);
				activeKey = newKey;
				return;
			}
			if (snapshot) {
				snapshots.delete(oldKey);
				snapshots.set(newKey, {
					state: snapshot.state.update(spec).state,
					scroll: snapshot.scroll
				});
			}
		},
		focus: () => handle?.focus()
	};

	onMount(() => {
		let cancelled = false;
		import('./code-editor-core')
			.then((module) => {
				if (cancelled) {
					return;
				}
				core = module;
				ready = true;
				onReady?.(controller);
			})
			.catch((caught: unknown) => {
				loadError = `loading the code editor: ${caught instanceof Error ? caught.message : String(caught)}`;
			});
		return () => {
			cancelled = true;
			handle?.destroy();
			handle = null;
			snapshots.clear();
		};
	});

	$effect.pre(() => {
		callbackHolder.current = callbacks;
	});

	$effect(() => {
		const next = file;
		if (ready && next) {
			untrack(() => showFile(next));
		}
	});

	$effect(() => {
		const term = highlightTerm;
		if (ready && handle && core) {
			handle.view.dispatch(core.highlightTermSpec(term));
		}
	});

	$effect(() => {
		const target = reveal;
		const shownKey = file?.key ?? null;
		const fresh = target !== null && target.nonce !== lastRevealNonce;
		if (ready && handle && target && fresh && target.key === shownKey && target.key === activeKey) {
			lastRevealNonce = target.nonce;
			handle.reveal(target);
		}
	});
</script>

<div class="code-editor" class:hidden={!file} bind:this={host}></div>
{#if loadError}
	<div class="code-editor-error">{loadError}</div>
{/if}

<style>
	.code-editor {
		flex: 1;
		min-height: 0;
		height: 100%;
	}

	.code-editor.hidden {
		display: none;
	}

	.code-editor :global(.cm-editor) {
		height: 100%;
	}

	.code-editor-error {
		padding: 1rem;
		color: var(--accent);
		font-family: 'Courier New', monospace;
		font-size: 0.8rem;
		white-space: pre-wrap;
	}
</style>
