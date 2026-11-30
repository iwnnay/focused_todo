<script lang="ts">
	import { page } from '$app/state';
	import { projectsManager } from '$lib/projects-manager.svelte';
	import ServersModal from '$lib/components/ServersModal.svelte';

	let open = $state(false);
	let serversOpen = $state(false);

	const navItems = [
		{ href: '/', label: 'Dashboard' },
		{ href: '/bookmarks', label: 'Bookmarks' },
		{ href: '/ide', label: 'IDE' },
		{ href: '/diff', label: 'Diff' },
		{ href: '/full-review', label: 'Full Review' },
		{ href: '/compare', label: 'Compare' },
		{ href: '/docs', label: 'Docs' },
		{ href: '/ollama', label: 'Ollama' }
	];

	function close() {
		open = false;
	}

	const openProjects = () => {
		close();
		projectsManager.show();
	};

	const openServers = () => {
		close();
		serversOpen = true;
	};
</script>

{#if open}
	<div
		class="backdrop"
		role="presentation"
		tabindex="-1"
		onclick={close}
		onkeydown={(e) => e.key === 'Escape' && close()}
	></div>
{/if}

<div class="nav-container">
	{#if open}
		<nav class="nav-menu" aria-label="Main navigation">
			{#each navItems as item (item.href)}
				<a
					href={item.href}
					class="nav-item"
					class:active={page.url.pathname === item.href}
					onclick={close}
				>
					{item.label}
				</a>
			{/each}
			<div class="nav-divider"></div>
			<button class="nav-item nav-button" onclick={openProjects}>Projects…</button>
		</nav>
	{/if}

	<div class="nav-buttons">
		<button
			class="nav-toggle"
			class:is-open={open}
			onclick={() => (open = !open)}
			aria-label="Toggle navigation"
			aria-expanded={open}
		>
			<span class="bar"></span>
			<span class="bar"></span>
			<span class="bar"></span>
		</button>
		<button
			class="servers-toggle"
			class:is-open={serversOpen}
			onclick={openServers}
			aria-label="Open servers"
			title="Servers"
		>
			<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
				<rect x="3" y="4" width="18" height="12" rx="1.5" />
				<path d="M9 20h6M12 16v4" />
			</svg>
		</button>
	</div>
</div>

{#if serversOpen}
	<ServersModal onClose={() => (serversOpen = false)} />
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 90;
	}

	.nav-container {
		position: fixed;
		bottom: 1.25rem;
		left: 1.25rem;
		z-index: 100;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.5rem;
	}

	.nav-menu {
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 8px;
		padding: 0.375rem;
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 150px;
		box-shadow: 0 4px 24px rgba(0, 0, 0, 0.6);
	}

	.nav-item {
		display: block;
		padding: 0.5rem 0.875rem;
		border-radius: 5px;
		color: var(--text-muted);
		text-decoration: none;
		font-size: 0.875rem;
		transition:
			background 0.1s,
			color 0.1s;
	}

	.nav-item:hover {
		background: var(--accent-bg);
		color: var(--text-2);
	}

	.nav-button {
		width: 100%;
		text-align: left;
	}

	.nav-divider {
		height: 1px;
		margin: 0.25rem 0.375rem;
		background: var(--border);
	}

	.nav-item.active {
		background: var(--accent-bg);
		color: var(--accent);
	}

	.nav-buttons {
		display: flex;
		gap: 0.375rem;
	}

	.servers-toggle {
		width: 34px;
		height: 34px;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 6px;
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-dim);
		transition:
			background 0.15s,
			border-color 0.15s,
			color 0.15s;
	}

	.servers-toggle svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.servers-toggle:hover,
	.servers-toggle.is-open {
		background: var(--accent-bg);
		border-color: var(--accent-muted);
		color: var(--accent);
	}

	.nav-toggle {
		width: 34px;
		height: 34px;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 6px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 7px 8px;
		transition:
			background 0.15s,
			border-color 0.15s;
	}

	.nav-toggle:hover,
	.nav-toggle.is-open {
		background: var(--accent-bg);
		border-color: var(--accent-muted);
	}

	.bar {
		display: block;
		width: 100%;
		height: 1.5px;
		background: var(--text-dim);
		border-radius: 2px;
		transition: background 0.15s;
	}

	.nav-toggle:hover .bar,
	.nav-toggle.is-open .bar {
		background: var(--accent);
	}
</style>
