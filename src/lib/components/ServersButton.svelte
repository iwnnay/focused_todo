<script lang="ts">
	import ServersModal from '$lib/components/ServersModal.svelte';

	let open = $state(false);
</script>

<button
	class="servers-button"
	class:open
	onclick={() => (open = true)}
	aria-label="Open servers"
	title="Servers"
>
	<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
		<rect x="3" y="4" width="18" height="12" rx="1.5" />
		<path d="M9 20h6M12 16v4" />
	</svg>
</button>

{#if open}
	<ServersModal onClose={() => (open = false)} />
{/if}

<style>
	.servers-button {
		flex-shrink: 0;
		margin-left: auto;
		width: 30px;
		height: 30px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 6px;
		color: var(--text-dim);
		transition:
			background 0.15s,
			border-color 0.15s,
			color 0.15s;
	}

	.servers-button svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.servers-button:hover,
	.servers-button.open {
		background: var(--accent-bg);
		border-color: var(--accent-muted);
		color: var(--accent);
	}
</style>
