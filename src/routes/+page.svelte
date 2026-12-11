<script lang="ts">
	import AppMenu from '$lib/components/AppMenu.svelte';
	import ServersButton from '$lib/components/ServersButton.svelte';
	import Clock from '$lib/components/Clock.svelte';
	import ReminderModal from '$lib/components/ReminderModal.svelte';
	import TodoList from '$lib/components/TodoList.svelte';
	import NotesPanel from '$lib/components/NotesPanel.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	let reminderOpen = $state(false);
</script>

<div class="dashboard">
	<aside class="left-col">
		<AppMenu />
		<Clock />
		<button class="reminder-btn" onclick={() => (reminderOpen = true)}>Reminder</button>
		<TodoList initialTodos={data.todos} />
	</aside>

	<main class="right-col">
		<NotesPanel initialNotes={data.notes}>
			{#snippet headerEnd()}
				<ServersButton />
			{/snippet}
		</NotesPanel>
	</main>
</div>

<ReminderModal bind:open={reminderOpen} initialContent={data.reminderContent} />

<style>
	.dashboard {
		display: grid;
		grid-template-columns: 300px 1fr;
		height: 100dvh;
		overflow: hidden;
	}

	.left-col {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 1.25rem;
		background: var(--surface);
		border-right: 1px solid var(--border);
		overflow-y: auto;
	}

	.right-col {
		overflow: hidden;
		background: var(--bg-2);
	}

	.reminder-btn {
		width: 100%;
		padding: 0.5rem 0.75rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 6px;
		color: var(--text-muted);
		text-align: left;
		transition:
			background 0.15s,
			color 0.15s;
	}

	.reminder-btn:hover {
		background: var(--surface-2);
		color: var(--text-2);
	}
</style>
