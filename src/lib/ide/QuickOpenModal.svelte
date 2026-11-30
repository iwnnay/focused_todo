<script lang="ts">
	import { onMount, tick } from 'svelte';
	import Modal from '$lib/components/Modal.svelte';
	import { nameOf, parentOf } from './explorer-tree';
	import { parseQuickOpenQuery, rankPaths, type FuzzyMatch } from './fuzzy-match';

	let {
		files,
		ignoredPaths,
		recentPaths,
		onOpen,
		onClose
	}: {
		files: readonly string[];
		ignoredPaths: ReadonlySet<string>;
		recentPaths: readonly string[];
		onOpen: (path: string, line: number | null) => void;
		onClose: () => void;
	} = $props();

	const resultLimit = 100;
	const ignoredPenalty = 10;

	let queryText = $state('');
	let selectedIndex = $state(0);
	let input: HTMLInputElement;
	let list: HTMLUListElement;

	const rankWithIgnoredLast = (text: string): FuzzyMatch[] =>
		rankPaths(text, files, files.length)
			.map((match) =>
				ignoredPaths.has(match.path) ? { ...match, score: match.score - ignoredPenalty } : match
			)
			.sort((first, second) => second.score - first.score)
			.slice(0, resultLimit);

	const parsed = $derived(parseQuickOpenQuery(queryText));
	const results = $derived<FuzzyMatch[]>(
		parsed.text
			? rankWithIgnoredLast(parsed.text)
			: [
					...recentPaths,
					...files.filter((path) => !ignoredPaths.has(path) && !recentPaths.includes(path))
				]
					.slice(0, resultLimit)
					.map((path) => ({ path, score: 0, positions: [] }))
	);

	const segmentsOf = (text: string, offset: number, positions: readonly number[]) => {
		const hits = new Set(positions);
		const segments: { text: string; hit: boolean }[] = [];
		for (let characterIndex = 0; characterIndex < text.length; characterIndex += 1) {
			const hit = hits.has(characterIndex + offset);
			const last = segments.at(-1);
			if (last && last.hit === hit) {
				last.text += text[characterIndex];
			} else {
				segments.push({ text: text[characterIndex], hit });
			}
		}
		return segments;
	};

	const choose = (match: FuzzyMatch | undefined) => {
		if (match) {
			onClose();
			onOpen(match.path, parsed.line);
		}
	};

	const scrollSelectedIntoView = async () => {
		await tick();
		list?.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`)?.scrollIntoView({
			block: 'nearest'
		});
	};

	const onInputKeydown = (event: KeyboardEvent) => {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			selectedIndex = Math.min(
				results.length - 1,
				Math.max(0, selectedIndex + (event.key === 'ArrowDown' ? 1 : -1))
			);
			void scrollSelectedIntoView();
		} else if (event.key === 'Enter') {
			event.preventDefault();
			choose(results[selectedIndex]);
		}
	};

	onMount(() => input.focus());
</script>

<Modal title="Go to file" label="Open a file by name" maxWidth="760px" {onClose}>
	<div class="quick-open">
		<input
			class="query"
			bind:this={input}
			bind:value={queryText}
			oninput={() => (selectedIndex = 0)}
			onkeydown={onInputKeydown}
			placeholder="File name, e.g. editorpane or ide/ws.ts:40"
			spellcheck="false"
			autocomplete="off"
		/>
		<ul class="results" role="listbox" aria-label="Matching files" bind:this={list}>
			{#each results as match, matchIndex (match.path)}
				{@const basenameStart = match.path.length - nameOf(match.path).length}
				<li
					class="result"
					class:selected={matchIndex === selectedIndex}
					class:ignored={ignoredPaths.has(match.path)}
					role="option"
					aria-selected={matchIndex === selectedIndex}
					data-index={matchIndex}
					onpointermove={() => (selectedIndex = matchIndex)}
					onclick={() => choose(match)}
					onkeydown={(event) => event.key === 'Enter' && choose(match)}
				>
					<span class="result-name"
						>{#each segmentsOf(nameOf(match.path), basenameStart, match.positions) as segment, segmentIndex (segmentIndex)}{#if segment.hit}<mark
									>{segment.text}</mark
								>{:else}{segment.text}{/if}{/each}</span
					>
					<span class="result-folder"
						>{#each segmentsOf(parentOf(match.path), 0, match.positions) as segment, segmentIndex (segmentIndex)}{#if segment.hit}<mark
									>{segment.text}</mark
								>{:else}{segment.text}{/if}{/each}</span
					>
				</li>
			{:else}
				<li class="empty">No file matches “{parsed.text}”.</li>
			{/each}
		</ul>
	</div>
</Modal>

<style>
	.quick-open {
		display: flex;
		flex-direction: column;
		max-height: 70vh;
		min-height: 0;
	}

	.query {
		margin: 0.75rem 1rem;
		padding: 0.45rem 0.625rem;
		background: var(--bg);
		border: 1px solid var(--accent-muted);
		border-radius: 5px;
		color: var(--text);
		font-family: 'Courier New', monospace;
		font-size: 0.875rem;
		outline: none;
	}

	.results {
		list-style: none;
		overflow-y: auto;
		min-height: 0;
		padding-bottom: 0.5rem;
	}

	.result {
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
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

	.result-name {
		color: var(--text);
		white-space: nowrap;
	}

	.result-folder {
		color: var(--text-dim);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}

	.result.ignored .result-name,
	.result.ignored .result-folder {
		opacity: 0.55;
	}

	mark {
		background: none;
		color: var(--accent);
		font-weight: 700;
	}

	.empty {
		padding: 0.75rem 1rem;
		color: var(--text-dim);
		font-size: 0.8rem;
	}
</style>
