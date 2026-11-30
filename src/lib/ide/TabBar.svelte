<script module lang="ts">
	export type TabInfo = { path: string; dirty: boolean; deleted: boolean };
</script>

<script lang="ts">
	import { nameOf, parentOf } from './explorer-tree';

	let {
		tabs,
		active,
		onSelect,
		onClose,
		onMenu
	}: {
		tabs: TabInfo[];
		active: string | null;
		onSelect: (path: string) => void;
		onClose: (path: string) => void;
		onMenu: (path: string, x: number, y: number) => void;
	} = $props();

	const nameCounts = $derived(
		tabs.reduce<Record<string, number>>((counts, tab) => {
			const name = nameOf(tab.path);
			counts[name] = (counts[name] ?? 0) + 1;
			return counts;
		}, {})
	);

	const labelOf = (path: string): string => {
		const name = nameOf(path);
		const parent = nameOf(parentOf(path));
		return (nameCounts[name] ?? 0) > 1 && parent ? `${name} · ${parent}` : name;
	};

	const onTabKeydown = (event: KeyboardEvent, path: string) => {
		const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			onSelect(path);
		} else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
			event.preventDefault();
			onMenu(path, bounds.left, bounds.bottom);
		}
	};

	const onTabContextMenu = (event: MouseEvent, path: string) => {
		event.preventDefault();
		onMenu(path, event.clientX, event.clientY);
	};

	const onTabAuxClick = (event: MouseEvent, path: string) => {
		if (event.button === 1) {
			event.preventDefault();
			onClose(path);
		}
	};
</script>

<div class="tab-bar" role="tablist">
	{#each tabs as tab (tab.path)}
		<div
			class="tab"
			class:active={tab.path === active}
			role="tab"
			tabindex="0"
			aria-selected={tab.path === active}
			title={tab.deleted ? `${tab.path} (deleted on disk)` : tab.path}
			onclick={() => onSelect(tab.path)}
			onkeydown={(event) => onTabKeydown(event, tab.path)}
			onauxclick={(event) => onTabAuxClick(event, tab.path)}
			oncontextmenu={(event) => onTabContextMenu(event, tab.path)}
		>
			<span class="tab-name" class:deleted={tab.deleted}>{labelOf(tab.path)}</span>
			<button
				class="tab-close"
				class:dirty={tab.dirty}
				aria-label={`Close ${tab.path}`}
				onclick={(event) => {
					event.stopPropagation();
					onClose(tab.path);
				}}
			>
				<span class="dirty-mark">●</span>
				<span class="close-mark">×</span>
			</button>
		</div>
	{/each}
</div>

<style>
	.tab-bar {
		display: flex;
		overflow-x: auto;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		flex-shrink: 0;
		min-height: 32px;
		scrollbar-width: thin;
	}

	.tab {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0 0.375rem 0 0.75rem;
		border-right: 1px solid var(--border);
		border-top: 2px solid transparent;
		color: var(--text-muted);
		font-size: 0.78rem;
		white-space: nowrap;
		cursor: pointer;
		user-select: none;
	}

	.tab:hover {
		background: var(--accent-soft);
		color: var(--text-2);
	}

	.tab.active {
		background: var(--bg-2);
		border-top-color: var(--accent);
		color: var(--text);
	}

	.tab:focus-visible {
		outline: 1px solid var(--accent-muted);
		outline-offset: -1px;
	}

	.tab-name.deleted {
		text-decoration: line-through;
		color: var(--git-deleted);
	}

	.tab-close {
		position: relative;
		width: 18px;
		height: 18px;
		border-radius: 4px;
		color: var(--text-ghost);
		font-size: 0.85rem;
		line-height: 1;
	}

	.tab-close:hover {
		background: var(--accent-bg);
		color: var(--accent);
	}

	.dirty-mark,
	.close-mark {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.dirty-mark {
		visibility: hidden;
		color: var(--accent);
		font-size: 0.65rem;
	}

	.close-mark {
		visibility: hidden;
	}

	.tab:hover .close-mark,
	.tab.active .close-mark {
		visibility: visible;
	}

	.tab-close.dirty .dirty-mark {
		visibility: visible;
	}

	.tab-close.dirty .close-mark,
	.tab:hover .tab-close.dirty .dirty-mark {
		visibility: hidden;
	}

	.tab:hover .tab-close.dirty .close-mark {
		visibility: visible;
	}
</style>
