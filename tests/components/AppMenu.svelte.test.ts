import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import AppMenu from '$lib/components/AppMenu.svelte';

const show = vi.fn();

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/diff') } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/projects-manager.svelte', () => ({ projectsManager: { show: () => show() } }));

describe('AppMenu', () => {
	it('shows the current page and opens the page list from it', async () => {
		render(AppMenu);
		const toggle = browserPage.getByRole('button', { name: 'Diff' });

		await expect.element(toggle).toHaveAttribute('aria-expanded', 'false');
		await toggle.click();

		await expect.element(toggle).toHaveAttribute('aria-expanded', 'true');
		await expect
			.element(browserPage.getByRole('link', { name: 'IDE' }))
			.toHaveAttribute('href', '/ide');
		await expect
			.element(browserPage.getByRole('link', { name: 'Diff' }))
			.toHaveAttribute('aria-current', 'page');
	});

	it('opens the projects manager and closes the list', async () => {
		render(AppMenu);
		const toggle = browserPage.getByRole('button', { name: 'Diff' });

		await toggle.click();
		await browserPage.getByRole('button', { name: 'Projects…' }).click();

		expect(show).toHaveBeenCalledOnce();
		await expect.element(toggle).toHaveAttribute('aria-expanded', 'false');
	});
});
