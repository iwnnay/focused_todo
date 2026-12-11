<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { projectsManager } from '$lib/projects-manager.svelte';

	const pages = [
		{ href: '/', label: 'Dashboard' },
		{ href: '/bookmarks', label: 'Bookmarks' },
		{ href: '/ide', label: 'IDE' },
		{ href: '/diff', label: 'Diff' },
		{ href: '/full-review', label: 'Full Review' },
		{ href: '/compare', label: 'Compare' },
		{ href: '/docs', label: 'Docs' },
		{ href: '/ollama', label: 'Ollama' }
	] as const;

	let open = $state(false);
	let toggleButton = $state<HTMLButtonElement | null>(null);

	const isCurrent = (href: string): boolean =>
		href === '/'
			? page.url.pathname === '/'
			: page.url.pathname === href || page.url.pathname.startsWith(`${href}/`);

	const currentLabel = $derived(pages.find((entry) => isCurrent(entry.href))?.label ?? 'Workboard');

	const close = () => {
		open = false;
	};

	const closeOnEscape = (event: KeyboardEvent) => {
		if (event.key === 'Escape' && open) {
			close();
			toggleButton?.focus();
		}
	};

	const openProjects = () => {
		close();
		projectsManager.show();
	};
</script>

<svelte:window onkeydown={closeOnEscape} />

{#if open}
	<div class="menu-backdrop" role="presentation" onclick={close}></div>
{/if}

<div class="app-menu">
	<button
		bind:this={toggleButton}
		class="menu-toggle"
		class:open
		onclick={() => (open = !open)}
		aria-expanded={open}
		title="Switch page"
	>
		<span class="menu-label">{currentLabel}</span>
		<span class="menu-chevron" aria-hidden="true">▾</span>
	</button>

	{#if open}
		<nav class="menu-list" aria-label="Main navigation">
			{#each pages as entry (entry.href)}
				<a
					href={resolve(entry.href)}
					class="menu-item"
					class:active={isCurrent(entry.href)}
					aria-current={isCurrent(entry.href) ? 'page' : undefined}
					onclick={close}
				>
					{entry.label}
				</a>
			{/each}
			<div class="menu-divider"></div>
			<button class="menu-item menu-button" onclick={openProjects}>Projects…</button>
		</nav>
	{/if}
</div>

<style>
	.menu-backdrop {
		position: fixed;
		inset: 0;
		z-index: 99;
	}

	.app-menu {
		position: relative;
		z-index: 100;
		flex-shrink: 0;
	}

	.menu-toggle {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.2rem 0.45rem;
		margin-left: -0.45rem;
		border-radius: 5px;
		color: var(--text-muted);
		font-size: 0.8125rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		transition:
			background 0.1s,
			color 0.1s;
	}

	.menu-toggle:hover,
	.menu-toggle.open {
		background: var(--accent-bg);
		color: var(--accent);
	}

	.menu-chevron {
		font-size: 0.65rem;
		color: var(--text-ghost);
	}

	.menu-toggle:hover .menu-chevron,
	.menu-toggle.open .menu-chevron {
		color: var(--accent);
	}

	.menu-list {
		position: absolute;
		top: calc(100% + 4px);
		left: -0.45rem;
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 170px;
		padding: 0.375rem;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 8px;
		box-shadow: 0 8px 28px rgba(0, 0, 0, 0.6);
		text-transform: none;
		letter-spacing: normal;
	}

	.menu-item {
		display: block;
		padding: 0.45rem 0.8rem;
		border-radius: 5px;
		color: var(--text-muted);
		text-decoration: none;
		font-size: 0.85rem;
		font-weight: 400;
		transition:
			background 0.1s,
			color 0.1s;
	}

	.menu-item:hover {
		background: var(--accent-bg);
		color: var(--text-2);
	}

	.menu-item.active {
		background: var(--accent-bg);
		color: var(--accent);
	}

	.menu-button {
		width: 100%;
		text-align: left;
	}

	.menu-divider {
		height: 1px;
		margin: 0.25rem 0.375rem;
		background: var(--border);
	}
</style>
