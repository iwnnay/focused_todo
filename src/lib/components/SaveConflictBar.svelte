<script lang="ts">
	let {
		message,
		discardLabel = 'Close without saving',
		onOverwrite,
		onKeepEditing,
		onDiscard
	}: {
		message: string;
		discardLabel?: string;
		onOverwrite: () => void;
		onKeepEditing: () => void;
		onDiscard: () => void;
	} = $props();
</script>

<div class="conflict-bar" role="alert">
	<span class="conflict-message">{message}</span>
	<div class="conflict-actions">
		<button class="conflict-btn danger" onclick={onOverwrite}>Overwrite</button>
		<button class="conflict-btn" onclick={onKeepEditing}>Keep editing</button>
		<button class="conflict-btn" onclick={onDiscard}>{discardLabel}</button>
	</div>
</div>

<style>
	.conflict-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.5rem 1rem;
		background: var(--accent-bg);
		border-bottom: 1px solid var(--accent-muted);
		flex-shrink: 0;
	}

	.conflict-message {
		font-size: 0.75rem;
		color: var(--text-2);
		font-family: 'Courier New', monospace;
	}

	.conflict-actions {
		display: flex;
		gap: 0.375rem;
		flex-shrink: 0;
	}

	.conflict-btn {
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 4px;
		color: var(--text-2);
		font-size: 0.75rem;
		padding: 0.2rem 0.625rem;
	}

	.conflict-btn:hover {
		background: var(--accent-bg);
		border-color: var(--accent-muted);
		color: var(--accent);
	}

	.conflict-btn.danger {
		border-color: var(--accent-muted);
		color: var(--accent);
	}
</style>
