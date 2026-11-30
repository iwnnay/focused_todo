<script module lang="ts">
	export type ContextMenuItem = {
		label: string;
		shortcut?: string;
		danger?: boolean;
		disabled?: boolean;
		action: () => void;
	};
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	let {
		x,
		y,
		items,
		onClose
	}: {
		x: number;
		y: number;
		items: (ContextMenuItem | 'divider')[];
		onClose: () => void;
	} = $props();

	let menu: HTMLDivElement;
	let position = $state({ left: 0, top: 0 });

	const choose = (item: ContextMenuItem) => {
		if (item.disabled) {
			return;
		}
		onClose();
		item.action();
	};

	const onWindowKeydown = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	};

	onMount(() => {
		const bounds = menu.getBoundingClientRect();
		position = {
			left: Math.max(4, Math.min(x, window.innerWidth - bounds.width - 4)),
			top: Math.max(4, Math.min(y, window.innerHeight - bounds.height - 4))
		};
		menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
	});
</script>

<svelte:window onkeydown={onWindowKeydown} onblur={onClose} />

<div
	class="context-backdrop"
	role="presentation"
	onpointerdown={onClose}
	oncontextmenu={(event) => {
		event.preventDefault();
		onClose();
	}}
></div>
<div
	class="context-menu"
	role="menu"
	bind:this={menu}
	style:left="{position.left}px"
	style:top="{position.top}px"
>
	{#each items as item, itemIndex (itemIndex)}
		{#if item === 'divider'}
			<div class="divider" role="separator"></div>
		{:else}
			<button
				class="item"
				class:danger={item.danger}
				role="menuitem"
				disabled={item.disabled}
				onclick={() => choose(item)}
			>
				<span>{item.label}</span>
				{#if item.shortcut}
					<span class="shortcut">{item.shortcut}</span>
				{/if}
			</button>
		{/if}
	{/each}
</div>

<style>
	.context-backdrop {
		position: fixed;
		inset: 0;
		z-index: 300;
	}

	.context-menu {
		position: fixed;
		z-index: 301;
		min-width: 200px;
		padding: 0.3rem;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 7px;
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.5);
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.item {
		display: flex;
		justify-content: space-between;
		gap: 1.5rem;
		padding: 0.35rem 0.625rem;
		border-radius: 4px;
		color: var(--text-2);
		font-size: 0.8rem;
		text-align: left;
	}

	.item:hover:not(:disabled),
	.item:focus-visible {
		background: var(--accent-bg);
		color: var(--accent);
		outline: none;
	}

	.item:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.item.danger {
		color: var(--git-deleted);
	}

	.shortcut {
		color: var(--text-ghost);
		font-size: 0.72rem;
	}

	.divider {
		height: 1px;
		margin: 0.25rem 0.375rem;
		background: var(--border);
	}
</style>
