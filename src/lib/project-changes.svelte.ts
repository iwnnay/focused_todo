import { untrack } from 'svelte';
import { projectsApi } from './projects-api';
import type { ProjectChangeSummary } from './types';

export const appRootChangeKey = '';

const freshMilliseconds = 5_000;

export const createProjectChanges = (
	readChanges: () => Promise<ProjectChangeSummary> = projectsApi.changes,
	now: () => number = Date.now
) => {
	let marks = $state<Record<string, boolean>>({});
	let checkedAt = -Infinity;
	let pending: Promise<void> | null = null;

	const apply = (summary: ProjectChangeSummary) => {
		const next: Record<string, boolean> = { [appRootChangeKey]: summary.appRootChanged };
		for (const projectId of summary.changedProjectIds) {
			next[projectId] = true;
		}
		marks = next;
		checkedAt = now();
	};

	const load = async () => {
		try {
			apply(await readChanges());
		} catch (caught) {
			console.warn(
				`checking projects for uncommitted changes failed, so the change markers may be stale: ${
					caught instanceof Error ? caught.message : String(caught)
				}`
			);
		} finally {
			pending = null;
		}
	};

	return {
		has: (projectId: string): boolean => marks[projectId] === true,
		note: (projectId: string, changed: boolean) => {
			untrack(() => {
				if (marks[projectId] !== changed) {
					marks = { ...marks, [projectId]: changed };
				}
			});
		},
		refresh: (): Promise<void> => {
			if (pending) {
				return pending;
			}
			if (now() - checkedAt < freshMilliseconds) {
				return Promise.resolve();
			}
			pending = load();
			return pending;
		}
	};
};

export const projectChanges = createProjectChanges();
