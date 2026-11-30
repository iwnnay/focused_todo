import { describe, expect, it, vi } from 'vitest';
import { appRootChangeKey, createProjectChanges } from '$lib/project-changes.svelte';
import type { ProjectChangeSummary } from '$lib/types';

const summary = (overrides: Partial<ProjectChangeSummary> = {}): ProjectChangeSummary => ({
	changedProjectIds: [],
	appRootChanged: false,
	failures: [],
	...overrides
});

describe('createProjectChanges', () => {
	it('marks the changed projects and the app root after a refresh', async () => {
		const readChanges = vi.fn(async () =>
			summary({ changedProjectIds: ['alpha'], appRootChanged: true })
		);
		const changes = createProjectChanges(readChanges, () => 0);

		await changes.refresh();

		expect(changes.has('alpha')).toBe(true);
		expect(changes.has('beta')).toBe(false);
		expect(changes.has(appRootChangeKey)).toBe(true);
	});

	it('reuses a recent answer and checks again once it is stale', async () => {
		let clock = 0;
		const readChanges = vi.fn(async () => summary());
		const changes = createProjectChanges(readChanges, () => clock);

		await changes.refresh();
		clock = 4_000;
		await changes.refresh();
		clock = 6_000;
		await changes.refresh();

		expect(readChanges).toHaveBeenCalledTimes(2);
	});

	it('shares one request between overlapping refreshes', async () => {
		const readChanges = vi.fn(async () => summary());
		const changes = createProjectChanges(readChanges, () => 0);

		await Promise.all([changes.refresh(), changes.refresh()]);

		expect(readChanges).toHaveBeenCalledTimes(1);
	});

	it('keeps the previous markers when a check fails', async () => {
		let clock = 0;
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const readChanges = vi
			.fn<() => Promise<ProjectChangeSummary>>()
			.mockResolvedValueOnce(summary({ changedProjectIds: ['alpha'] }))
			.mockRejectedValueOnce(new Error('GET /api/projects/changes → 500'));
		const changes = createProjectChanges(readChanges, () => clock);

		await changes.refresh();
		clock = 10_000;
		await changes.refresh();

		expect(changes.has('alpha')).toBe(true);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('/api/projects/changes'));
		warn.mockRestore();
	});

	it('lets a page record what it already knows about one project', async () => {
		const changes = createProjectChanges(async () => summary({ changedProjectIds: ['alpha'] }));

		await changes.refresh();
		changes.note('beta', true);
		changes.note('alpha', false);

		expect(changes.has('alpha')).toBe(false);
		expect(changes.has('beta')).toBe(true);
	});
});
