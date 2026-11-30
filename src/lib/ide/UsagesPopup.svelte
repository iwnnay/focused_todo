<script lang="ts">
	import { onMount, tick } from 'svelte';
	import Modal from '$lib/components/Modal.svelte';
	import type { LanguageLocation } from '$lib/server/typescript-queries';

	let {
		title,
		locations,
		truncated,
		onOpen,
		onClose
	}: {
		title: string;
		locations: readonly LanguageLocation[];
		truncated: boolean;
		onOpen: (location: LanguageLocation) => void;
		onClose: () => void;
	} = $props();

	let selectedIndex = $state(0);
	let list: HTMLUListElement;

	const piecesOf = (location: LanguageLocation) => {
		const sameLine = location.endLine === location.line;
		const start = location.column - 1;
		const end = sameLine ? location.endColumn - 1 : location.lineText.length;
		return {
			before: location.lineText.slice(0, start).trimStart(),
			symbol: location.lineText.slice(start, end),
			after: location.lineText.slice(end)
		};
	};

	const choose = (location: LanguageLocation | undefined) => {
		if (location?.insideRoot) {
			onClose();
			onOpen(location);
		}
	};

	const scrollSelectedIntoView = async () => {
		await tick();
		list?.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`)?.scrollIntoView({
			block: 'nearest'
		});
	};

	const onListKeydown = (event: KeyboardEvent) => {
		const step = { ArrowDown: 1, ArrowUp: -1, j: 1, k: -1 }[event.key];
		if (step !== undefined) {
			event.preventDefault();
			selectedIndex = Math.min(locations.length - 1, Math.max(0, selectedIndex + step));
			void scrollSelectedIntoView();
		} else if (event.key === 'Enter') {
			event.preventDefault();
			choose(locations[selectedIndex]);
		}
	};

	onMount(() => list.focus());
</script>

<Modal {title} label={title} maxWidth="860px" {onClose}>
	<div class="usages">
		<ul
			class="results"
			role="listbox"
			aria-label={title}
			tabindex="0"
			bind:this={list}
			onkeydown={onListKeydown}
		>
			{#each locations as location, locationIndex (`${location.path}:${location.line}:${location.column}`)}
				{@const pieces = piecesOf(location)}
				<li
					class="result"
					class:selected={locationIndex === selectedIndex}
					class:outside={!location.insideRoot}
					role="option"
					aria-selected={locationIndex === selectedIndex}
					data-index={locationIndex}
					title={location.insideRoot ? '' : 'Outside the project folder, so it cannot be opened'}
					onpointermove={() => (selectedIndex = locationIndex)}
					onclick={() => choose(location)}
					onkeydown={(event) => event.key === 'Enter' && choose(location)}
				>
					<span class="where">{location.path}:{location.line}</span>
					<span class="code">{pieces.before}<mark>{pieces.symbol}</mark>{pieces.after}</span>
				</li>
			{/each}
		</ul>
		{#if truncated}
			<p class="note">Showing the first {locations.length}.</p>
		{/if}
	</div>
</Modal>

<style>
	.usages {
		display: flex;
		flex-direction: column;
		max-height: 70vh;
		min-height: 0;
	}

	.results {
		list-style: none;
		overflow-y: auto;
		min-height: 0;
		padding: 0.25rem 0 0.5rem;
		outline: none;
	}

	.result {
		display: grid;
		grid-template-columns: minmax(12rem, auto) 1fr;
		gap: 1rem;
		align-items: baseline;
		padding: 0.3rem 1rem;
		font-family: 'Courier New', monospace;
		font-size: 0.8rem;
		cursor: pointer;
		border-left: 2px solid transparent;
	}

	.result.selected {
		background: var(--accent-bg);
		border-left-color: var(--accent);
	}

	.result.outside {
		cursor: default;
		opacity: 0.55;
	}

	.where {
		color: var(--text-dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.code {
		color: var(--text);
		white-space: pre;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}

	mark {
		background: none;
		color: var(--accent);
		font-weight: 700;
	}

	.note {
		padding: 0.5rem 1rem;
		color: var(--text-dim);
		font-size: 0.75rem;
	}
</style>
